'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs'),crypto=require('node:crypto');
const {resolveChromium}=require('../tools/session-cli.cjs');
const {createSession}=require('../tools/session.cjs');
const {navigate}=require('./navigation.cjs');
test('isolated Chromium: controls, query, dialog, Canvas, hierarchical navigation and same-session module refresh', {timeout:30000},async()=>{
 const chromium=resolveChromium();
 const browser=await chromium.launch({channel:'chrome',headless:true});
 let session;
 try{
  const context=await browser.newContext();
  const page=await context.newPage();
  const origin='https://qa-controls.invalid';
  await context.route(origin+'/**',r=>r.fulfill({contentType:'text/html',body:
   '<!doctype html><meta charset="utf-8"><div id="env">Test</div><div id="identity">Tester</div><h1 id="page">Module</h1>'+
   '<header id="workspace"><a class="tag" id="workspaceTab" hidden>Module <i class="el-icon-close" id="workspaceClose" style="display:inline-block;width:16px;height:16px"></i></a></header>'+
   '<aside id="moduleSearch"><button id="searchOpen">Open search</button><div id="searchPopover" hidden><div id="searchInput"><input id="moduleInput"></div><div id="searchResults"><button id="moduleResult">Module</button></div></div></aside>'+
   '<section id="moduleRoot" hidden><h2 id="moduleReady">Module Ready</h2><section id="businessPage">'+
   '<nav id="businessTabs"><button id="businessTab">Business</button><span id="businessActive" hidden>Business active</span></nav>'+
   '<div id="detailTabs"><button id="detailTab">Detail</button><span id="detailActive" hidden>Detail active</span></div>'+
   '</section></section><section id="wrongRoot"></section>'+
   '<section id="form"><div id="dateWrap"><input id="start" readonly value="2026-01-01"><input id="end" readonly value="2026-01-01"></div>'+
   '<div id="filter"><button id="operator">Operator</button><button id="value" aria-expanded="false">Value</button><input id="chosen" readonly></div>'+
   '<button id="query">Search</button><button id="openDialog">Open</button></section>'+
   '<div id="dates" hidden><button class="shortcut">Yesterday</button></div>'+
   '<div id="dropdown" hidden><button class="option">Choice</button><button class="option is-disabled">Disabled</button></div>'+
   '<div id="busy" hidden>Loading</div><div id="result">Old</div>'+
   '<div id="dialog" hidden><h2 class="title">Preview</h2><div>Other body content</div><button class="dismiss">Cancel</button></div>'+
   '<div id="table"><canvas width="100" height="60" style="width:100px;height:60px"></canvas><div id="scroll" style="width:100px;height:20px;overflow-x:auto;overflow-y:hidden"><div id="scrollContent" style="width:100px;height:1px"></div></div></div>'+
   '<script>const $=s=>document.querySelector(s);$("#searchOpen").onclick=()=>$("#searchPopover").hidden=false;$("#moduleResult").onclick=()=>{$("#searchPopover").hidden=true;location.hash="#/module";$("#moduleRoot").hidden=false;$("#workspaceTab").hidden=false};'+
   '$("#workspaceClose").onclick=()=>{$("#workspaceTab").hidden=true;$("#moduleRoot").hidden=true;$("#businessActive").hidden=true;$("#detailActive").hidden=true;location.hash="#/start"};'+
   '$("#businessTab").onclick=()=>{$("#businessActive").hidden=false};$("#detailTab").onclick=()=>{$("#detailActive").hidden=false};'+
   '$("#start").onclick=()=>{$("#dates").hidden=false;$("#dateWrap").classList.add("active")};'+
   '$(".shortcut").onclick=()=>{$("#start").value=$("#end").value="2026-11-25";$("#dates").hidden=true;$("#dateWrap").classList.remove("active")};'+
   '$("#value").onclick=()=>{$("#dropdown").hidden=false;$("#value").setAttribute("aria-expanded","true")};'+
   '$(".option").onclick=()=>{$("#chosen").value="Choice";$("#dropdown").hidden=true;$("#value").setAttribute("aria-expanded","false")};'+
   '$("#query").onclick=()=>{$("#busy").hidden=false;setTimeout(()=>{$("#busy").hidden=true;$("#result").textContent="Complete"},200)};'+
   '$("#openDialog").onclick=()=>$("#dialog").hidden=false;$(".dismiss").onclick=()=>$("#dialog").hidden=true;'+
   'const c=$("canvas"),ctx=c.getContext("2d");ctx.fillStyle="#fff";ctx.fillRect(0,0,100,60);ctx.fillStyle="#888";'+
   '[0,30,70,99].forEach(x=>ctx.fillRect(x,0,1,60));[0,20,40,59].forEach(y=>ctx.fillRect(0,y,100,1));'+
   '$("#table").__vue__={$options:{propsData:{columns:[{label:"A",width:30},{label:"B",width:40},{label:"C",width:30}],rows:[{secret:"PRIVATE_CANARY"}]}}};</script>'
  }));
  await page.goto(origin+'/');
  session=createSession({connect:async()=>browser});
  assert.equal((await session.start()).reason,'CONNECTED');
  assert.equal((await session.command({action:'bind',binding:{origin,environment:{selector:'#env',text:'Test'},identity:{selector:'#identity',text:'Tester'}}})).reason,'TARGET_BOUND');
  const common={scope:'#form',pageMarkers:[{selector:'#page',text:'Module'}],timeoutMs:3000};
  const act=async(plan,reason='STATE_CONFIRMED')=>{
   const r=await session.command({action:'interact',plan:{...common,...plan}});assert.equal(r.reason,reason);assert.equal(r.connect_attempts,1);return r;
  };
  const sha=crypto.createHash('sha256').update(fs.readFileSync(require.resolve('./controls.cjs'))).digest('hex');
  assert.equal((await session.command({action:'reload-capability',name:'controls',sha256:'0'.repeat(64)})).reason,'CAPABILITY_REVISION_MISMATCH');
  const rr=await session.command({action:'reload-capability',name:'controls',sha256:sha});
  assert.equal(rr.reason,'CAPABILITY_RELOADED');assert.equal(rr.connect_attempts,1);
  const date={scope:'#dateWrap',target:{selector:'#start'},popup:{selector:'#dates'},popupOwner:[{selector:'#dateWrap.active'}]};
  await act({...date,kind:'open'});
  await act({...date,kind:'select',option:{selector:'.shortcut',text:'Yesterday'},expected:[{selector:'#start',value:'2026-11-25'},{selector:'#end',value:'2026-11-25'}]});
  const drop={scope:'#filter',target:{selector:'#value'},popup:{selector:'#dropdown'},popupOwner:[{selector:'#value[aria-expanded="true"]'}]};
  await act({...drop,kind:'select',option:{selector:'.option',text:'Disabled'},expected:[{selector:'#chosen',value:'Disabled'}]},'CONTROL_DISABLED');
  await act({...drop,kind:'select',option:{selector:'.option',text:'Choice'},expected:[{selector:'#chosen',value:'Choice'}]});
  await act({kind:'query',target:{selector:'#query',text:'Search'},busy:{selector:'#busy'},before:[{selector:'#start',value:'2026-11-25'}],expected:[{selector:'#result',text:'Complete'}]});
  // A short async DOM loading pulse can fall between locator polling samples.
  await page.locator('#query').evaluate(button=>{
   const busy=document.querySelector('#busy'),result=document.querySelector('#result');
   result.textContent='Old';
   button.onclick=()=>{busy.hidden=false;setTimeout(()=>{busy.hidden=true;result.textContent='Fast complete'},10)};
  });
  const fastQuery={kind:'query',target:{selector:'#query',text:'Search'},busy:{selector:'#busy'},
   before:[{selector:'#start',value:'2026-11-25'}],expected:[{selector:'#result',text:'Fast complete'}]};
  await act(fastQuery);
  await page.locator('#query').evaluate(button=>{button.onclick=()=>{};});
  const stale=await act({...fastQuery,timeoutMs:600},'QUERY_START_NOT_OBSERVED');
  assert.equal(stale.interaction.actions,1);
  // Observing a start is insufficient when the expected result never arrives.
  await page.locator('#query').evaluate(button=>{
   const busy=document.querySelector('#busy');
   button.onclick=()=>{busy.hidden=false;setTimeout(()=>busy.hidden=true,10)};
  });
  const incomplete=await act({...fastQuery,timeoutMs:1000,expected:[{selector:'#result',text:'New result required'}]},'QUERY_COMPLETION_NOT_CONFIRMED');
  assert.equal(incomplete.interaction.actions,1);
  // Simultaneous visible markers must not be accepted as a unique loading state.
  await page.locator('#query').evaluate(button=>{
   const busy=document.querySelector('#busy'),duplicate=document.createElement('div');
   busy.className=duplicate.className='qa-busy';duplicate.textContent='Loading';duplicate.hidden=true;
   document.body.append(duplicate);
   button.onclick=()=>{busy.hidden=duplicate.hidden=false;};
  });
  const ambiguous=await act({...fastQuery,busy:{selector:'.qa-busy'}},'AMBIGUOUS_CONTROL');
  assert.equal(ambiguous.interaction.actions,1);
  await page.locator('.qa-busy').evaluateAll(es=>{es[0].hidden=true;es[0].className='';es[1].remove();});


  await act({kind:'open',target:{selector:'#openDialog',text:'Open'},popup:{selector:'#dialog'}});
  await act({kind:'close',scope:'#dialog',popup:{selector:'#dialog'},popupTitle:{selector:'.title',text:'Wrong'},target:{selector:'.dismiss',text:'Cancel'}},'POPUP_TITLE_MISMATCH');
  await act({kind:'close',scope:'#dialog',popup:{selector:'#dialog'},popupTitle:{selector:'.title',text:'Preview'},target:{selector:'.dismiss',text:'Cancel'}});
  const scan=await session.command({action:'canvas-probe',plan:{scope:'#table',canvas:'canvas',pageMarkers:common.pageMarkers,labels:['B','Missing'],scan:true}});
  assert.equal(scan.reason,'GRID_CANDIDATES_MEASURED');
  assert.equal(scan.canvas.grid.verticalCount,4);
  assert.equal(scan.canvas.grid.horizontalCount,4);
  assert.deepEqual(scan.canvas.columns.matches,[{count:1,width:40},{count:0,width:null}]);
  assert.ok(!JSON.stringify(scan).includes('PRIVATE_CANARY'));
  assert.equal(scan.connect_attempts,1);
  const cp={scope:'#table',canvas:'canvas',pageMarkers:common.pageMarkers,labels:['B'],scan:true,op:'column',column:'B',scroll:{selector:'#scroll'}};
  const box=await session.command({action:'canvas-probe',plan:cp});
  assert.equal(box.reason,'COLUMN_GEOMETRY_CONFIRMED');assert.deepEqual(box.canvas.columnBox,{left:30,right:70,width:40});
  // Isolated test fixture only: simulate a horizontally overflowing viewport.
  await page.locator('#scrollContent').evaluate(e=>e.style.width='240px');
  const scrollPlan={scope:'#table',canvas:'canvas',pageMarkers:common.pageMarkers,labels:[],scan:false,op:'scroll',scroll:{selector:'#scroll',axis:'x',delta:60}};
  const moved=await session.command({action:'canvas-probe',plan:scrollPlan});
  assert.equal(moved.reason,'SCROLL_CONFIRMED');assert.equal(moved.canvas.delta,60);
  assert.equal(await page.locator('#scroll').evaluate(e=>e.scrollLeft),60);
  const invalidGeometry=await session.command({action:'canvas-probe',plan:cp});
  assert.equal(invalidGeometry.reason,'SCROLL_GEOMETRY_MISMATCH');
  const reset=await session.command({action:'canvas-probe',plan:{...scrollPlan,scroll:{...scrollPlan.scroll,delta:-60}}});
  assert.equal(reset.reason,'SCROLL_CONFIRMED');
  const edge=await session.command({action:'canvas-probe',plan:{...scrollPlan,scroll:{...scrollPlan.scroll,delta:-60}}});
  assert.equal(edge.reason,'SCROLL_AT_EDGE');assert.equal(edge.canvas.actions,0);
  assert.equal(edge.connect_attempts,1);

  // Real Playwright locator integration for hierarchical navigation. This uses
  // only this test's synthetic DOM and never attaches to the user's Chrome.
  const navigationPlan={origin,identity:{selector:'#identity',text:'Tester'},timeoutMs:3000,
   workspaceReset:{tabSelector:'a.tag',closeSelector:'.el-icon-close'},
   search:{level:'module-search',scope:'#searchResults',inputScope:'#searchInput',input:'#moduleInput',keyword:'Module',
    open:{scope:'#moduleSearch',target:{selector:'#searchOpen'},popup:{selector:'#searchPopover'}},
     target:{selector:'#moduleResult',text:'Module'},ready:{hashPath:'#/module',markers:[{selector:'#moduleReady',text:'Module Ready'}]}},
   steps:[
    {level:'business-tab',parentReady:{scope:'#moduleRoot',markers:[{selector:'#moduleReady',text:'Module Ready'}]},
     scope:'#businessTabs',target:{selector:'#businessTab',text:'Business'},
     ready:{hashPath:'#/module',markers:[{selector:'#moduleReady',text:'Module Ready'},{selector:'#businessActive',text:'Business active'}]}},
    {level:'detail-tab',parentReady:{scope:'#businessPage',markers:[{selector:'#businessActive',text:'Business active'}]},
     scope:'#detailTabs',target:{selector:'#detailTab',text:'Detail'},
     ready:{hashPath:'#/module',markers:[{selector:'#businessActive',text:'Business active'},{selector:'#detailActive',text:'Detail active'}]}}
   ]};
  const nav=await navigate(page,navigationPlan,async()=>await page.locator('#env').textContent()==='Test');
  assert.equal(nav.status,'READY');assert.deepEqual(nav.trace.map(x=>[x.level,x.state]),[['workspace-tab','ABSENT'],['module-search','READY'],['business-tab','READY'],['detail-tab','READY']]);
  assert.equal(nav.actions,5);assert.equal(await page.locator('#detailActive').isVisible(),true);
  const navAgain=await navigate(page,navigationPlan,async()=>await page.locator('#env').textContent()==='Test');
  assert.equal(navAgain.status,'READY');assert.deepEqual(navAgain.trace.map(x=>[x.level,x.state]),[['workspace-tab','CLOSED'],['module-search','READY'],['business-tab','READY'],['detail-tab','READY']]);
  assert.equal(navAgain.actions,5);assert.equal(await page.locator('#workspaceTab').isVisible(),true);assert.equal(await page.locator('#detailActive').isVisible(),true);
  const badPage=await context.newPage();await badPage.goto(origin+'/');
  const badPlan={...navigationPlan,timeoutMs:150,steps:navigationPlan.steps.map((step,i)=>i===0?{...step,parentReady:{...step.parentReady,scope:'#wrongRoot'}}:step)};
  const badNav=await navigate(badPage,badPlan);
  assert.equal(badNav.status,'BLOCKED');assert.equal(badNav.reason,'PARENT_NOT_READY');
  assert.equal(await badPage.locator('#businessActive').isHidden(),true);
  assert.equal(await badPage.locator('#detailActive').isHidden(),true);
  const modalPage=await context.newPage();await modalPage.goto(origin+'/');
  await modalPage.locator('#dialog').evaluate(e=>{e.hidden=false;e.style.cssText='display:block;position:fixed;inset:0;z-index:9999;background:rgba(0,0,0,.2)'});
  const modalNav=await navigate(modalPage,{...navigationPlan,timeoutMs:250});
  assert.equal(modalNav.status,'BLOCKED');assert.equal(await modalPage.locator('#dialog').isVisible(),true);
  assert.equal(await modalPage.locator('#workspaceTab').isHidden(),true);assert.equal(await modalPage.locator('#searchPopover').isHidden(),true);

  assert.equal((await session.stop()).reason,'STOPPED');session=null;
 }finally{if(session)await session.stop();if(browser.isConnected())await browser.close();}
});


test('rendered Canvas owner and column geometry', {timeout:25000},async()=>{
 const chromium=resolveChromium(),browser=await chromium.launch({channel:'chrome',headless:true});
 let session;
 try{
  const context=await browser.newContext(),page=await context.newPage(),origin='https://qa-rendered-canvas.invalid';
  await context.route(origin+'/**',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><div id="env">Test</div><div id="identity">Tester</div><h1 id="page">Module</h1><div id="table"><canvas width="100" height="60"></canvas></div><script>const c=document.querySelector("canvas"),ctx=c.getContext("2d");ctx.fillStyle="#fff";ctx.fillRect(0,0,100,60);ctx.fillStyle="#888";[0,30,70,99].forEach(x=>ctx.fillRect(x,0,1,60));[0,20,40,59].forEach(y=>ctx.fillRect(0,y,100,1));const vm={$refs:{canvas:c},wrapperWidth:100,contentWidth:100,scrollX:0,scrollY:0,maxScrollWidth:null,maxScrollHeight:null,fixedLeftWidth:0,fixedRightWidth:0,headerHeight:20,rowHeight:20,bodyHeight:40,bodyColumns:[{label:"A",width:30,_left:0},{label:"B",width:40,_left:30},{label:"C",width:30,_left:70}]};Object.defineProperty(vm,"data",{configurable:true,get(){throw Error("PRIVATE_ROW_READ_FORBIDDEN")}});document.querySelector("#table").__vue__=vm;</script>'}));
  await page.goto(origin+'/');
  session=createSession({connect:async()=>browser});
  assert.equal((await session.start()).reason,'CONNECTED');
  assert.equal((await session.command({action:'bind',binding:{origin,environment:{selector:'#env',text:'Test'},identity:{selector:'#identity',text:'Tester'}}})).reason,'TARGET_BOUND');
  const plan={scope:'#table',canvas:'canvas',pageMarkers:[{selector:'#page',text:'Module'}],labels:['B'],op:'rendered',column:'B',scan:true};
  const result=await session.command({action:'canvas-probe',plan});
  assert.equal(result.reason,'COLUMN_GEOMETRY_CONFIRMED');
  assert.deepEqual(result.canvas.columnBox,{left:30,right:70,width:40});
  assert.equal(result.canvas.rendered.rowHeight,20);
  assert.equal(result.canvas.rendered.maxX,0);
  assert.equal(result.connect_attempts,1);
  assert.ok(!JSON.stringify(result).includes('PRIVATE_ROW_READ_FORBIDDEN'));
  // Test row identity locally; the original read-only probe above must not touch data.
  await page.locator('#table').evaluate(e=>{
   const vm=e.__vue__;
   Object.assign(vm.bodyColumns[0],{key:'group',isDimension:true});
   vm.bodyColumns[1].key='metric';vm.bodyColumns[2].key='other';
   Object.defineProperty(vm,'data',{configurable:true,value:[{group:'G2',metric:'PRIVATE_CANARY'},{group:'G1',metric:'PRIVATE_CANARY'}]});
   vm.bodyCellInfo=[{group:[{}],metric:[{}]},{group:[{}],metric:[{}]}];
  });
  const identityPlan={...plan,rowIdentity:{label:'A',key:'group',value:'G2'}};
  const cell=await session.command({action:'canvas-probe',plan:identityPlan});
  assert.equal(cell.reason,'CELL_GEOMETRY_CONFIRMED');
  assert.deepEqual(cell.canvas.cellBox,{left:30,right:70,top:20,bottom:40});
  assert.ok(!JSON.stringify(cell).includes('PRIVATE_CANARY'));
  assert.ok(!JSON.stringify(cell).includes('G2'));
  const sample=await session.command({action:'canvas-probe',plan:{...plan,rowIdentity:{label:'A',key:'group',sample:true}}});
  assert.equal(sample.reason,'CELL_GEOMETRY_CONFIRMED');assert.equal(sample.canvas.cellBox.top,40);
  const missing=await session.command({action:'canvas-probe',plan:{...identityPlan,rowIdentity:{...identityPlan.rowIdentity,value:'Absent'}}});
  assert.equal(missing.reason,'ROW_NOT_UNIQUE');assert.equal(missing.canvas.rowMatch.count,0);
  assert.equal(missing.canvas.cellBox,undefined);
  // Test a real scoped mouse wheel against a self-drawn synthetic table.
  await page.locator('#table').evaluate(e=>{
   const vm=e.__vue__,board=document.createElement('div');
   e.style.cssText='position:relative;width:100px;height:60px';
   board.id='wheel-board';board.style.cssText='position:absolute;inset:0';
   e.append(board);
   vm.$refs.operate={$refs:{board}};
   vm.bodyColumns.push({label:'D',width:100,_left:100});
   vm.contentWidth=200;vm.maxScrollWidth=100;
   board.addEventListener('wheel',ev=>{ev.preventDefault();vm.scrollX=Math.max(0,Math.min(vm.maxScrollWidth,vm.scrollX+ev.deltaX))},{passive:false});
  });
  const scroll={...plan,scan:false,column:undefined,wheelSelector:'#wheel-board',scroll:{axis:'x',delta:60}};
  const moved=await session.command({action:'canvas-probe',plan:scroll});
  assert.equal(moved.reason,'SCROLL_CONFIRMED');assert.equal(moved.canvas.rendered.offsetX,60);
  const back=await session.command({action:'canvas-probe',plan:{...scroll,scroll:{axis:'x',delta:-60}}});
  assert.equal(back.reason,'SCROLL_CONFIRMED');assert.equal(back.canvas.rendered.offsetX,0);
  const edge=await session.command({action:'canvas-probe',plan:{...scroll,scroll:{axis:'x',delta:-60}}});
  assert.equal(edge.reason,'SCROLL_AT_EDGE');assert.equal(edge.canvas.actions,0);
  const wrong=await session.command({action:'canvas-probe',plan:{...scroll,wheelSelector:'canvas'}});
  assert.equal(wrong.reason,'WHEEL_OWNER_UNCONFIRMED');
  // Center overlay: only another independently hit-tested board point may receive wheel.
  await page.locator('#table').evaluate(e=>{
   const overlay=document.createElement('div');overlay.id='wheel-center-overlay';
   overlay.style.cssText='position:absolute;left:40%;top:40%;width:20%;height:20%;z-index:5';
   e.append(overlay);
  });
  const offCenter=await session.command({action:'canvas-probe',plan:scroll});
  assert.equal(offCenter.reason,'SCROLL_CONFIRMED',JSON.stringify(offCenter));assert.equal(offCenter.canvas.rendered.offsetX,60);
  await page.locator('#wheel-center-overlay').evaluate(e=>{e.style.inset='0';e.style.width='100%';e.style.height='100%';});
  const occluded=await session.command({action:'canvas-probe',plan:{...scroll,scroll:{axis:'x',delta:-60}}});
  assert.equal(occluded.reason,'WHEEL_HIT_UNCONFIRMED');assert.equal(occluded.canvas.actions,0);
  await page.locator('#wheel-center-overlay').evaluate(e=>e.remove());
  const restored=await session.command({action:'canvas-probe',plan:{...scroll,scroll:{axis:'x',delta:-60}}});
  assert.equal(restored.reason,'SCROLL_CONFIRMED');assert.equal(restored.canvas.rendered.offsetX,0);
  const caps=await session.command({action:'canvas-probe',plan:{...plan,scan:false,column:undefined,capabilityProbe:true}});
  assert.equal(caps.reason,'TABLE_CAPABILITIES_OBSERVED');assert.equal(caps.canvas.capabilities.selectionColumns,0);
  await page.locator('#table').evaluate(e=>{
   const vm=e.__vue__,board=e.querySelector('#wheel-board'),op=vm.$refs.operate;
   vm.style={padding:4};vm.bodyCellInfo[0].metric=[{x:3,y:4,width:12,height:10,tooltip:{content:'PRIVATE_TOOLTIP_CANARY'}}];
   op.showTooltip=false;op.tooltipContent='';
   const popup=document.createElement('div');popup.id='sample-tooltip';popup.hidden=true;document.body.append(popup);
   board.addEventListener('mousemove',ev=>{
    const r=board.getBoundingClientRect(),x=ev.clientX-r.left,y=ev.clientY-r.top;
    if(x>37&&x<49&&y>24&&y<34){
     op.currentCellInfo={box:'body',index:0,col:vm.bodyColumns[1],target:{...vm.bodyCellInfo[0].metric[0],x:37,y:24}};
     op.showTooltip=true;op.tooltipContent='PRIVATE_TOOLTIP_CANARY';popup.hidden=false;popup.textContent=op.tooltipContent;
    }
   });
  });
  const tooltip=await session.command({action:'canvas-probe',plan:{...plan,scan:false,column:undefined,wheelSelector:'#wheel-board',cellTooltip:{label:'B',sample:true,hover:true,popupSelector:'#sample-tooltip'}}});
  assert.equal(tooltip.reason,'CELL_TOOLTIP_CONFIRMED',JSON.stringify(tooltip));assert.ok(!JSON.stringify(tooltip).includes('PRIVATE_TOOLTIP_CANARY'));
  const sampleTooltip=await session.command({action:'canvas-probe',plan:{...plan,scan:false,column:undefined,wheelSelector:'#wheel-board',cellTooltip:{sample:true,hover:false}}});
  assert.equal(sampleTooltip.reason,'CELL_TOOLTIP_TARGET_CONFIRMED');assert.equal(sampleTooltip.canvas.columnIndex,1);
  await page.locator('#sample-tooltip').evaluate(e=>e.remove());
  // Explicit link hit must be rechecked by the actual mouse hover, not a cell midpoint.
  await page.locator('#table').evaluate(e=>{
   const vm=e.__vue__,board=e.querySelector('#wheel-board'),operate=vm.$refs.operate;
   vm.style={padding:4};
   vm.bodyCellInfo[0].metric=[{x:3,y:4,width:12,height:10,style:{cursor:'pointer'},on:{click(){}}}];
   board.addEventListener('mousemove',ev=>{
     const b=board.getBoundingClientRect(),x=ev.clientX-b.left,y=ev.clientY-b.top,link=vm.bodyCellInfo[0].metric[0];
     operate.currentCellInfo=x>37&&x<=49&&y>24&&y<=34?{box:'body',index:0,row:vm.data[0],col:vm.bodyColumns[1],target:link}:null;
   });
   board.addEventListener('click',()=>{if(operate.currentCellInfo){const dest=document.createElement('div');dest.id='detail';dest.textContent='Detail';document.body.append(dest);}});
  });
  const clickPlan={...identityPlan,wheelSelector:'#wheel-board',click:{expected:[{selector:'#detail',text:'Detail'}]}};
  const refused=await session.command({action:'canvas-probe',plan:{...clickPlan,rowIdentity:{label:'A',key:'group',sample:true}}});
  assert.equal(refused.reason,'INVALID_CELL_CLICK_PLAN');
  const absentClick=await session.command({action:'canvas-probe',plan:{...clickPlan,rowIdentity:{label:'A',key:'group',value:'Absent'}}});
  assert.equal(absentClick.reason,'ROW_NOT_UNIQUE');assert.equal(absentClick.canvas.actions,0);
  // Restore original geometry before testing click: the earlier scroll fixture appended D.
  await page.locator('#table').evaluate(e=>{const vm=e.__vue__;vm.bodyColumns.pop();vm.contentWidth=100;vm.maxScrollWidth=0;});
  const clicked=await session.command({action:'canvas-probe',plan:clickPlan});
  assert.equal(clicked.reason,'CELL_CLICK_DESTINATION_CONFIRMED');
  assert.equal(clicked.canvas.actions,1);
  assert.equal(await page.locator('#detail').count(),1);
  const repeated=await session.command({action:'canvas-probe',plan:clickPlan});
  assert.equal(repeated.reason,'CLICK_DESTINATION_ALREADY_PRESENT');assert.equal(repeated.canvas.actions,0);
  await page.locator('#table').evaluate(e=>{
   document.querySelector('#detail').remove();
   const vm=e.__vue__,board=e.querySelector('#wheel-board'),operate=vm.$refs.operate;
   vm.bodyColumns[1].$fun='openDetail';
   vm.$listeners={'cell-click':()=>{}};
   delete vm.bodyCellInfo[0].metric[0].on;
   board.addEventListener('mousemove',()=>{
    const hit=operate.currentCellInfo;
    if(hit)hit.target={...hit.target,x:37,y:24};
   });
  });
  const delegatedPlan={...clickPlan,click:{...clickPlan.click,delegatedHandler:'openDetail'}};
  const wrongHandler=await session.command({action:'canvas-probe',plan:{...delegatedPlan,click:{...delegatedPlan.click,delegatedHandler:'wrongHandler'}}});
  assert.equal(wrongHandler.reason,'DELEGATED_CLICK_UNCONFIRMED');assert.equal(wrongHandler.canvas.actions,0);
  await page.locator('#table').evaluate(e=>{e.__vue__.data[0].metricMask='PRIVATE_MASK';});
  const masked=await session.command({action:'canvas-probe',plan:delegatedPlan});
  assert.equal(masked.reason,'DELEGATED_CLICK_UNCONFIRMED');assert.equal(masked.canvas.actions,0);
  await page.locator('#table').evaluate(e=>{delete e.__vue__.data[0].metricMask;});
  await page.locator('#wheel-board').evaluate(board=>{
   const overlay=document.createElement('div');overlay.id='layout-slot';overlay.style.cssText='position:absolute;inset:0';
   board.append(overlay);
  });
  const foreignOverlay=await session.command({action:'canvas-probe',plan:delegatedPlan});
  assert.equal(foreignOverlay.reason,'LINK_OCCLUDED');assert.equal(foreignOverlay.canvas.actions,0);
  await page.locator('#layout-slot').evaluate(e=>e.className='kt-canvas-table-slot-wrap');
  await page.mouse.move(0,0);
  const delegated=await session.command({action:'canvas-probe',plan:delegatedPlan});
  assert.equal(delegated.reason,'CELL_CLICK_DESTINATION_CONFIRMED');assert.equal(delegated.canvas.actions,1);
  assert.equal(await page.locator('#detail').count(),1);


  assert.equal((await session.stop()).reason,'STOPPED');session=null;
 }finally{if(session)await session.stop();if(browser.isConnected())await browser.close();}
});
