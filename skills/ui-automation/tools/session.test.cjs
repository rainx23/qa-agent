'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');
const {createSession,runLines}=require('./session.cjs');
function fixture(loadCapability){
 let connects=0,closes=0,connected=false,navs=0;
 const origin='https://test.invalid';
 const mk=(url,texts)=>({url:()=>url,isClosed:()=>false,texts,locator(sel){return {filter({hasText}){return {count:async()=> (texts[sel]||[]).filter(t=>hasText.test(t)).length}}}}});
 const page=mk(origin+'/a',{'#env':['Test'],'#user':['Tester']});
 const other=mk('https://other.invalid/',{'#env':['Test'],'#user':['Tester']});
 const pages=[page,other];
 const browser={contexts:()=>[{pages:()=>pages}],isConnected:()=>connected,close:async()=>{closes++;connected=false}};
 const s=createSession({loadCapability,connect:async()=>{connects++;connected=true;return browser},runNavigation:async(p,plan)=>{navs++;assert.equal(p,page);assert.equal(plan.origin,origin);return {status:'READY',reason:'TARGET_CONFIRMED',actions:1}}});
 const binding={origin,environment:{selector:'#env',text:'Test'},identity:{selector:'#user',text:'Tester'}};
 return {s,page,pages,binding,stats:()=>({connects,closes,navs}),disconnect:()=>{connected=false}};
}
test('bind miss then corrected binding retains one connection',async()=>{const f=fixture();await f.s.start();const bad={...f.binding,environment:{selector:'#env',text:'Wrong'}};assert.equal((await f.s.command({action:'bind',binding:bad})).reason,'TARGET_NOT_UNIQUE');assert.equal((await f.s.command({action:'status'})).connected,true);assert.equal((await f.s.command({action:'bind',binding:f.binding})).reason,'TARGET_BOUND');assert.equal((await f.s.command({action:'navigate',plan:{}})).status,'READY');await f.s.stop();assert.deepEqual(f.stats(),{connects:1,closes:1,navs:1})});
test('ambiguous binding does not disconnect or navigate',async()=>{const f=fixture();f.pages.push(f.page);await f.s.start();assert.equal((await f.s.command({action:'bind',binding:f.binding})).matches,2);assert.equal((await f.s.command({action:'navigate',plan:{}})).reason,'TARGET_NOT_BOUND');assert.equal(f.stats().connects,1);await f.s.stop()});
test('invalid and unknown commands keep session',async()=>{const f=fixture();await f.s.start();assert.equal((await f.s.command(null)).reason,'INVALID_COMMAND');assert.equal((await f.s.command({action:'reconnect'})).reason,'UNKNOWN_COMMAND');assert.equal((await f.s.start()).reason,'START_ALREADY_USED');assert.equal(f.stats().connects,1);await f.s.stop()});
test('disconnect never reconnects',async()=>{const f=fixture();await f.s.start();f.disconnect();assert.equal((await f.s.command({action:'bind',binding:f.binding})).reason,'CONNECTION_LOST');assert.equal((await f.s.start()).reason,'START_ALREADY_USED');assert.equal(f.stats().connects,1);await f.s.stop()});
test('changed marker blocks action',async()=>{const f=fixture();await f.s.start();await f.s.command({action:'bind',binding:f.binding});f.page.texts['#env']=['Changed'];assert.equal((await f.s.command({action:'navigate',plan:{}})).reason,'BINDING_CHANGED');assert.equal(f.stats().navs,0);assert.equal(f.stats().connects,1);await f.s.stop()});
test('bad connection attempt stays bounded',async()=>{let n=0;const s=createSession({connect:async()=>{n++;throw Error('private')}});assert.equal((await s.start()).reason,'CONNECT_FAILED');assert.equal((await s.command({action:'status'})).reason,'CONNECTION_LOST');assert.equal((await s.start()).reason,'START_ALREADY_USED');assert.equal(n,1);await s.stop()});
test('separate input commands, invalid JSON and EOF',async()=>{const f=fixture();let out=[];await runLines(f.s,['bad json',JSON.stringify({action:'bind',binding:f.binding}),JSON.stringify({action:'navigate',plan:{}}),JSON.stringify({action:'status'})],x=>out.push(x));assert.deepEqual(out.map(x=>x.reason),['CONNECTED','INVALID_COMMAND','TARGET_BOUND','TARGET_CONFIRMED','SESSION_STATE','STOPPED']);assert.deepEqual(f.stats(),{connects:1,closes:1,navs:1});assert.equal(out.every(x=>x.connect_attempts===1),true)});
test('stop explicit and idempotent',async()=>{const f=fixture();let out=[];await runLines(f.s,['{"action":"stop"}','{"action":"status"}'],x=>out.push(x));assert.equal(out.length,2);assert.equal((await f.s.stop()).reason,'ALREADY_STOPPED');assert.equal(f.stats().closes,1)});
test('failed rebind invalidates old binding but preserves connection',async()=>{const f=fixture();await f.s.start();await f.s.command({action:'bind',binding:f.binding});const bad={...f.binding,environment:{selector:'#env',text:'Wrong'}};const r=await f.s.command({action:'bind',binding:bad});assert.equal(r.bound,false);assert.equal(r.connected,true);assert.equal((await f.s.command({action:'navigate',plan:{}})).reason,'TARGET_NOT_BOUND');assert.equal((await f.s.command({action:'bind',binding:f.binding})).reason,'TARGET_BOUND');assert.equal(f.stats().connects,1);await f.s.stop()});
test('bounded label probe stays at authorized origin and keeps connection',async()=>{const f=fixture();f.page.getByText=(label)=>({filter:()=>({count:async()=>label==='Test'?1:0,evaluateAll:async()=>[[{tag:'span',classes:['badge'],selected:false}]]})});await f.s.start();const r=await f.s.command({action:'probe',origin:f.binding.origin,labels:['Test','missing']});assert.equal(r.reason,'PROBE_COMPLETE');assert.equal(r.candidates.length,1);assert.deepEqual(r.candidates[0].hits.map(x=>x.count),[1,0]);assert.equal((await f.s.command({action:'probe',origin:f.binding.origin,labels:[]})).reason,'INVALID_PROBE');assert.equal((await f.s.command({action:'bind',binding:f.binding})).reason,'TARGET_BOUND');assert.equal((await f.s.command({action:'probe',origin:'https://other.invalid',labels:['Test']})).reason,'PROBE_ORIGIN_MISMATCH');assert.equal(f.stats().connects,1);await f.s.stop()});



test('live input values bind and detect changes without reconnect',async()=>{
 const f=fixture();const old=f.page.locator.bind(f.page);
 const controls=[{tagName:'INPUT',type:'text',value:'Test Team'},{tagName:'INPUT',type:'text',value:'Test System'}];
 f.page.locator=sel=>sel==='#header-input'?{filter:()=>({evaluateAll:async(fn,v)=>fn(controls,v)})}:old(sel);
 const env=[{selector:'#header-input',value:'Test Team'},{selector:'#header-input',value:'Test System'}];
 await f.s.start();
 const r=await f.s.command({action:'probe',origin:f.binding.origin,values:env});
 assert.deepEqual(r.candidates[0].valueHits,[{count:1},{count:1}]);
 assert.ok(!JSON.stringify(r).includes('Test Team'));
 assert.equal((await f.s.command({action:'bind',binding:{...f.binding,environment:env}})).reason,'TARGET_BOUND');
 controls[0].value='Changed';
 assert.equal((await f.s.command({action:'navigate',plan:{}})).reason,'BINDING_CHANGED');
 assert.equal(f.stats().navs,0);
 controls[0].value='Test Team';
 controls.push({...controls[0]});
 assert.equal((await f.s.command({action:'bind',binding:{...f.binding,environment:env}})).reason,'TARGET_NOT_UNIQUE');
 assert.equal(f.stats().connects,1);
 await f.s.stop();
});

test('fixed capability reload keeps connection and dispatches new function',async()=>{
 const f=fixture(async(name,sha)=>{assert.equal(name,'navigation');assert.equal(sha,'a'.repeat(64));return async()=>({status:'READY',reason:'RELOADED_RESULT',actions:0})});
 await f.s.start();await f.s.command({action:'bind',binding:f.binding});
 assert.equal((await f.s.command({action:'reload-capability',name:'navigation',sha256:'a'.repeat(64)})).reason,'CAPABILITY_RELOADED');
 assert.equal((await f.s.command({action:'navigate',plan:{}})).reason,'RELOADED_RESULT');
 assert.equal(f.stats().connects,1);assert.equal(f.stats().closes,0);
 await f.s.stop();
});
test('reload rejects arbitrary names and mismatch without disconnect',async()=>{
 const f=fixture(async()=>null);
 await f.s.start();await f.s.command({action:'bind',binding:f.binding});
 assert.equal((await f.s.command({action:'reload-capability',name:'../secret',sha256:'a'.repeat(64)})).reason,'INVALID_CAPABILITY_REVISION');
 assert.equal((await f.s.command({action:'reload-capability',name:'controls',sha256:'a'.repeat(64)})).reason,'CAPABILITY_REVISION_MISMATCH');
 assert.equal((await f.s.command({action:'navigate',plan:{}})).reason,'TARGET_CONFIRMED');
 assert.equal(f.stats().connects,1);await f.s.stop();
});

test('failed startup reports bounded category and exits without reading commands',async()=>{
 let calls=0,read=false;const out=[];
 const session=createSession({connect:async()=>{calls++;const e=Error('Timeout PRIVATE_CANARY');e.name='TimeoutError';throw e}});
 const input={async *[Symbol.asyncIterator](){read=true;yield '{"action":"status"}'}};
 assert.equal(await runLines(session,input,r=>out.push(r)),false);
 assert.equal(calls,1);assert.equal(read,false);
 assert.equal(out[0].category,'TIMEOUT');assert.equal(out[0].reason,'CONNECT_FAILED');
 assert.equal(out[1].reason,'STOPPED');assert.ok(!JSON.stringify(out).includes('PRIVATE_CANARY'));
});
test('bind-environment selects the current authorized page without requiring the target module to be open',async()=>{
 let connects=0,closes=0,connected=false,navs=0;
 const origin='https://target.invalid';
 const makePage=(url,values,identity,pageTexts)=>({
  url:()=>url,isClosed:()=>false,
  locator(selector){
   return {filter(options={}){
    return {
     evaluateAll:async(fn,value)=>fn(values.map(v=>({tagName:'INPUT',type:'text',value:v})),value),
     count:async()=>{
      if(selector==='p.user-name')return identity&&(!options.hasText||options.hasText.test(identity))?1:0;
      const texts=pageTexts[selector]||[];
      return options.hasText?texts.filter(t=>options.hasText.test(t)).length:texts.length;
     },
     innerText:async()=>identity
    };
   }};
  }
 });
 const page=makePage(origin+'/private-path',['SYNTHETIC_SYSTEM','SYNTHETIC_TEST_ENV'],'Test Operator',{
  'a.tag.is-active':['Sample Module B'],'.el-tabs__item.is-active':['Sample Tab B']
 });
 const other=makePage('https://other.invalid/',['OTHER','OTHER'],'Other User',{
  'a.tag.is-active':['Other Module'],'.el-tabs__item.is-active':['Other Tab']
 }); const pages=[other,page];
 const browser={contexts:()=>[{pages:()=>pages}],isConnected:()=>connected,close:async()=>{closes++;connected=false}};
 const session=createSession({connect:async()=>{connects++;connected=true;return browser},runNavigation:async(p,plan)=>{
  navs++;assert.equal(p,page);assert.equal(plan.origin,origin);return {status:'READY',reason:'TARGET_CONFIRMED',actions:1};
 }});
 await session.start();
 const binding={environment:[
  {selector:'input[readonly]',value:'SYNTHETIC_SYSTEM'},
  {selector:'input[readonly]',value:'SYNTHETIC_TEST_ENV'}
 ],identitySelector:'p.user-name'};
 const r=await session.command({action:'bind-environment',...binding});
 assert.equal(r.reason,'TARGET_BOUND');assert.equal(r.matches,1);assert.equal(r.environment_markers,2);assert.equal(r.page_markers,0);
 assert.ok(!JSON.stringify(r).includes(origin));assert.ok(!JSON.stringify(r).includes('Test Operator'));
 assert.equal((await session.command({action:'navigate',plan:{}})).reason,'TARGET_CONFIRMED');
 await session.stop();assert.deepEqual({connects,closes,navs},{connects:1,closes:1,navs:1});
});
test('bind-environment refuses ambiguous or missing target and keeps the same connection',async()=>{
 let connects=0,connected=false;
 const makePage=(url,module)=>({
  url:()=>url,isClosed:()=>false,
  locator(selector){return {filter(options={}){return {
   evaluateAll:async(fn,value)=>fn(['SYNTHETIC_SYSTEM','SYNTHETIC_TEST_ENV'].map(v=>({tagName:'INPUT',type:'text',value:v})),value),
   count:async()=>selector==='p.user-name'?1:(options.hasText&&options.hasText.test(module)?1:0),
   innerText:async()=> 'Test Operator'
  }}}}
 });
 const first=makePage('https://one.invalid/','Sample Module A'),second=makePage('https://two.invalid/','Sample Module A');
 const browser={contexts:()=>[{pages:()=>[first,second]}],isConnected:()=>connected,close:async()=>{connected=false}};
 const session=createSession({connect:async()=>{connects++;connected=true;return browser}});
 await session.start();
 const cmd={action:'bind-environment',environment:[
  {selector:'input[readonly]',value:'SYNTHETIC_SYSTEM'},
  {selector:'input[readonly]',value:'SYNTHETIC_TEST_ENV'}
 ],identitySelector:'p.user-name'};
 const ambiguous=await session.command(cmd);
 assert.equal(ambiguous.reason,'TARGET_NOT_UNIQUE');assert.equal(ambiguous.matches,2);
 assert.equal((await session.command({action:'status'})).bound,false);
 assert.equal(connects,1);
 await session.stop();
});


test('environment rebind cannot retarget another Page and supplied origin is respected',async()=>{
 const origin='https://target.invalid';
 const makePage=(url,value)=>({url:()=>url,isClosed:()=>false,value,reads:0,
   locator(selector){this.reads++;return {filter:()=>({
    evaluateAll:async(fn,v)=>fn([{tagName:'INPUT',type:'text',value:this.value}],v),
    count:async()=>1,innerText:async()=> 'Synthetic User'
   })}}});
 const first=makePage(origin+'/a','Test'),other=makePage('https://other.invalid/','Test');
 let connected=false;
 const browser={contexts:()=>[{pages:()=>[other,first]}],isConnected:()=>connected,close:async()=>{connected=false}};
 const session=createSession({connect:async()=>{connected=true;return browser}});
 const cmd={action:'bind-environment',origin,environment:[{selector:'#env',value:'Test'}],identitySelector:'#user'};
 await session.start();
 assert.equal((await session.command(cmd)).reason,'TARGET_BOUND');
 assert.equal(other.reads,0);
 first.value='Changed';
 assert.equal((await session.command({...cmd,origin:undefined})).reason,'TARGET_NOT_FOUND');
 assert.equal(other.reads,0);
 assert.equal((await session.command({action:'navigate',plan:{}})).reason,'TARGET_NOT_BOUND');
 first.value='Test';
 assert.equal((await session.command(cmd)).reason,'TARGET_BOUND');
 await session.stop();
});

test('detach exception is not successful exit or idempotent success',async()=>{
 let connected=true,closes=0;
 const browser={isConnected:()=>connected,close:async()=>{closes++;throw Error('SYNTHETIC_PRIVATE_CANARY')}};
 const s=createSession({connect:async()=>browser}),out=[];
 assert.equal(await runLines(s,['{"action":"stop"}'],r=>out.push(r)),false);
 assert.equal(out.at(-1).reason,'DETACH_UNVERIFIED');
 assert.equal(out.at(-1).status,'BLOCKED');
 assert.equal((await s.stop()).status,'BLOCKED');
 assert.equal(closes,1);
 assert.ok(!JSON.stringify(out).includes('SYNTHETIC_PRIVATE_CANARY'));
});

test('close resolving while still connected is not verified detach',async()=>{
 const browser={isConnected:()=>true,close:async()=>{}};
 const s=createSession({connect:async()=>browser}),out=[];
 assert.equal(await runLines(s,[],r=>out.push(r)),false);
 assert.equal(out.at(-1).reason,'DETACH_UNVERIFIED');
 assert.equal(out.at(-1).connected,true);
});

test('live adapter replies use the same bounded projection as journal receipts',async()=>{
 const f=fixture(async()=>async()=>({status:'READY',reason:'TARGET_CONFIRMED',actions:1,raw:'PRIVATE_RAW',trace:[{state:'READY',label:'PRIVATE_LABEL'}]}));
 await f.s.start();await f.s.command({action:'bind',binding:f.binding});
 await f.s.command({action:'reload-capability',name:'navigation',sha256:'a'.repeat(64)});
 const r=await f.s.command({action:'navigate',plan:{}});
 assert.equal(r.status,'READY');assert.equal(r.navigation.actions,1);assert.ok(!JSON.stringify(r).includes('PRIVATE_'));await f.s.stop();
});
