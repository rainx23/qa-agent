'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {interact}=require('./controls.cjs');
function fixture(){
 const nodes=[], children=[];
 let clicks=0,fills=0,commits=0,valid=true;
 const make=(selector,attrs={})=>{const node={selector,visible:true,enabled:true,editable:true,children:[],...attrs};node.classList={contains:k=>!!node.selected&&(k==='selected'||k==='is-selected')};node.getAttribute=k=>k==='aria-selected'&&node.selected?'true':null;node.closest=()=>node.disabled?node:null;node.querySelector=()=>null;return node;};
 const pageMark=make('#page',{text:'Module'}), root=make('#form',{children}), input=make('#date',{value:'2026-01-01'}), trigger=make('#select',{events:[]}), multiOption=make('.multi-option',{text:'Land',selected:false}), query=make('#query',{text:'Search'}), busy=make('#busy',{visible:false}), result=make('#result',{text:'Complete'}), option=make('.option',{text:'Choice'}), popup=make('#popup',{visible:false,children:[option,multiOption]}), dlg=make('#dialog',{text:'Preview',visible:true}), dismiss=make('.dismiss',{text:'Close'});
 const title=make('.title',{text:'Preview'});dlg.text='Preview Other body content';dlg.children.push(title,dismiss);children.push(input,trigger,query);
 nodes.push(pageMark,root,input,trigger,query,busy,result,popup,option,dlg,dismiss);
 const loc=ns=>({locator:s=>loc(ns.flatMap(x=>x.children).filter(x=>x.selector===s)),filter:o=>loc(ns.filter(x=>(!o.visible||x.visible)&&(!o.hasText||o.hasText.test(x.text||'')))),count:async()=>ns.length,inputValue:async()=>ns[0].value,isEditable:async()=>ns[0].editable,isEnabled:async()=>ns[0].enabled,evaluate:async fn=>fn(ns[0]),boundingBox:async()=>({x:0,y:0,width:100,height:20}),dispatchEvent:async(type,init)=>{clicks++;ns[0].events?.push({type,init});if(type==='click')ns[0].click?.()},click:async()=>{clicks++;ns[0].click?.()},fill:async v=>{fills++;ns[0].value=v},blur:async()=>{commits++;ns[0].commit?.()},press:async()=>{commits++;ns[0].commit?.()}});
 const page={isClosed:()=>false,locator:s=>loc(nodes.filter(x=>x.selector===s))};
 const common={pageMarkers:[{selector:'#page',text:'Module'}],scope:'#form',timeoutMs:250};
 const run=p=>interact(page,{...common,...p},async()=>valid);
 trigger.click=()=>popup.visible=true;option.click=()=>{input.value='Choice';popup.visible=false};multiOption.click=()=>{multiOption.selected=!multiOption.selected};dismiss.click=()=>dlg.visible=false;
 return {run,nodes,children,input,trigger,popup,option,multiOption,query,busy,result,dlg,dismiss,stat:()=>({clicks,fills,commits}),invalidate:()=>valid=false};
}
const fill={kind:'fill',target:{selector:'#date'},value:'New',commit:'blur'};
const date={kind:'date',target:{selector:'#date'},value:'2026-02-28',commit:'Enter'};
const open={kind:'open',target:{selector:'#select'},popup:{selector:'#popup'}};
const select={...open,kind:'select',option:{selector:'.option',text:'Choice'},expected:[{selector:'#date',value:'Choice'}]};
const query={kind:'query',target:{selector:'#query',text:'Search'},busy:{selector:'#busy'},before:[{selector:'#date',value:'2026-01-01'}],expected:[{selector:'#result',text:'Complete'}]};
const close={kind:'close',scope:'#dialog',target:{selector:'.dismiss',text:'Close'},popup:{selector:'#dialog'},popupTitle:{selector:'.title',text:'Preview'}};
test('editable fill commits and reads back',async()=>{const f=fixture();assert.equal((await f.run(fill)).reason,'STATE_CONFIRMED');assert.deepEqual(f.stat(),{clicks:0,fills:1,commits:1})});
test('equal value reuses without editing',async()=>{const f=fixture();assert.equal((await f.run({...fill,value:f.input.value})).reason,'ALREADY_SET');assert.equal(f.stat().fills,0)});
test('date validates real calendar and reads committed value',async()=>{const f=fixture();assert.equal((await f.run({...date,value:'2026-02-30'})).reason,'INVALID_DATE');assert.equal(f.stat().fills,0);assert.equal((await f.run(date)).reason,'STATE_CONFIRMED')});
test('read-only date blocks without synthetic mutation',async()=>{const f=fixture();f.input.editable=false;assert.equal((await f.run(date)).reason,'CONTROL_NOT_EDITABLE');assert.equal(f.stat().fills,0)});
test('commit reverts input, not falsely ready',async()=>{const f=fixture();f.input.commit=()=>f.input.value='old';assert.equal((await f.run(fill)).status,'BLOCKED')});
test('open explicit popup',async()=>{const f=fixture();assert.equal((await f.run(open)).reason,'STATE_CONFIRMED');assert.equal(f.stat().clicks,1)});
test('already-open popup needs owner proof',async()=>{const f=fixture();f.popup.visible=true;assert.equal((await f.run(select)).reason,'POPUP_OWNER_UNCONFIRMED');assert.equal(f.stat().clicks,0)});
test('select exact option and read chosen value',async()=>{const f=fixture();assert.equal((await f.run(select)).reason,'STATE_CONFIRMED');assert.equal(f.stat().clicks,2);assert.equal((await f.run(select)).reason,'ALREADY_SET')});
test('disabled option not clicked',async()=>{const f=fixture();f.option.disabled=true;assert.equal((await f.run(select)).reason,'CONTROL_DISABLED');assert.equal(f.stat().clicks,1)});
test('duplicate exact option blocks',async()=>{const f=fixture();f.popup.children.push({...f.option});assert.equal((await f.run(select)).reason,'AMBIGUOUS_CONTROL');assert.equal(f.stat().clicks,1)});
test('query requires start and completion transition',async()=>{const f=fixture();f.query.click=()=>{f.busy.visible=true;setTimeout(()=>f.busy.visible=false,100)};assert.equal((await f.run(query)).reason,'STATE_CONFIRMED');assert.equal(f.stat().clicks,1)});
test('stale result cannot prove query',async()=>{const f=fixture();assert.equal((await f.run(query)).status,'BLOCKED');assert.equal(f.stat().clicks,1)});
test('query before mismatch blocks',async()=>{const f=fixture();f.input.value='other';assert.equal((await f.run(query)).reason,'QUERY_PRECONDITION_MISMATCH');assert.equal(f.stat().clicks,0)});
test('close named dialog only',async()=>{const f=fixture();assert.equal((await f.run(close)).reason,'STATE_CONFIRMED');assert.equal(f.stat().clicks,1);assert.equal((await f.run(close)).reason,'ALREADY_CLOSED')});
test('ambiguous target scope blocks',async()=>{const f=fixture();f.nodes.push({...f.nodes[1]});assert.equal((await f.run(fill)).reason,'AMBIGUOUS_CONTROL');assert.equal(f.stat().fills,0)});
test('binding changes stop actions',async()=>{const f=fixture();f.trigger.click=()=>{f.popup.visible=true;f.invalidate()};assert.equal((await f.run(select)).reason,'BINDING_CHANGED');assert.equal(f.stat().clicks,1)});
test('bad page markers stop action',async()=>{const f=fixture();assert.equal((await f.run({...fill,pageMarkers:[{selector:'#page',text:'Other'}]})).reason,'PAGE_CHANGED');assert.equal(f.stat().fills,0)});
test('raw error suppressed',async()=>{const f=fixture();f.trigger.click=()=>{throw Error('PRIVATE_CANARY')};const r=await f.run(open);assert.equal(r.status,'BLOCKED');assert.ok(!JSON.stringify(r).includes('PRIVATE_CANARY'))});

test('dialog title mismatch does not close another dialog',async()=>{const f=fixture();const r=await f.run({...close,popupTitle:{selector:'.title',text:'Other'}});assert.equal(r.reason,'POPUP_TITLE_MISMATCH');assert.equal(f.stat().clicks,0);assert.equal(f.dlg.visible,true)});
test('close requires separate title evidence',async()=>{const f=fixture();assert.equal((await f.run({...close,popupTitle:undefined})).reason,'INVALID_CLOSE');assert.equal(f.stat().clicks,0)});

test('Element UI readonly multi-select uses bounded mouse sequence',async()=>{
 const f=fixture();f.trigger.events=[];
 const r=await f.run({...open,triggerMode:'element-ui-select'});
 assert.equal(r.reason,'STATE_CONFIRMED');
 assert.deepEqual(f.trigger.events.map(e=>e.type),['mousedown','mouseup','click']);
 assert.equal(f.stat().clicks,3);
});
test('Element UI mouse sequence is restricted to open/select',async()=>{
 const f=fixture();const r=await f.run({...fill,triggerMode:'element-ui-select'});
 assert.equal(r.reason,'INVALID_TRIGGER_MODE');assert.equal(f.stat().clicks+f.stat().fills,0);
});

test('multi-select toggle selects and restores an option',async()=>{
 const f=fixture();const base={kind:'toggle',target:{selector:'#select'},popup:{selector:'#popup'},popupOwner:[{selector:'#select'}],option:{selector:'.multi-option',text:'Land'},multiple:true};
 const a=await f.run({...base,selected:true});assert.equal(a.reason,'STATE_CONFIRMED');assert.equal(f.multiOption.selected,true);
 const b=await f.run({...base,selected:false});assert.equal(b.reason,'STATE_CONFIRMED');assert.equal(f.multiOption.selected,false);
});
test('multi-select toggle refuses unknown single-select mode',async()=>{
 const f=fixture();const r=await f.run({kind:'toggle',target:{selector:'#select'},popup:{selector:'#popup'},option:{selector:'.multi-option',text:'Land'},selected:true});
 assert.equal(r.reason,'INVALID_TOGGLE');assert.equal(f.stat().clicks,0);
});


test('return uses unique structural target and confirms departure plus destination',async()=>{const f=fixture();f.result.text='Detail';f.dismiss.click=()=>{f.dlg.visible=false;f.result.text='List'};const p={kind:'return',scope:'#dialog',departure:{selector:'#dialog'},target:{selector:'.dismiss'},expected:[{selector:'#result',text:'List'}]};assert.equal((await f.run(p)).reason,'STATE_CONFIRMED');assert.equal((await f.run(p)).reason,'RETURN_SOURCE_MISSING');assert.equal(f.stat().clicks,1);});
test('return does not treat departure alone as destination',async()=>{const f=fixture();const p={kind:'return',scope:'#dialog',departure:{selector:'#dialog'},target:{selector:'.dismiss'},expected:[{selector:'#result',text:'List'}]};assert.equal((await f.run(p)).reason,'RETURN_NOT_CONFIRMED');assert.equal(f.stat().clicks,1);});
test('activation verifies independent tab state',async()=>{
 const f=fixture();f.result.text='Old';f.query.click=()=>{f.result.text='Selected'};
 const plan={kind:'activate',target:{selector:'#query',text:'Search'},expected:[{selector:'#result',text:'Selected'}]};
 assert.equal((await f.run(plan)).reason,'STATE_CONFIRMED');
 assert.equal((await f.run(plan)).reason,'ALREADY_SET');
 assert.equal(f.stat().clicks,1);
});
test('activation without independent result fails after one click',async()=>{
 const f=fixture();
 const r=await f.run({kind:'activate',target:{selector:'#query',text:'Search'},expected:[{selector:'#result',text:'Other'}]});
 assert.equal(r.reason,'ACTIVATION_NOT_CONFIRMED');assert.equal(f.stat().clicks,1);
});
test('activation refuses disabled control',async()=>{
 const f=fixture();f.query.enabled=false;
 const r=await f.run({kind:'activate',target:{selector:'#query',text:'Search'},expected:[{selector:'#result',text:'Other'}]});
 assert.equal(r.reason,'CONTROL_DISABLED');assert.equal(f.stat().clicks,0);
});
