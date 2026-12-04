'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {resolveChromium}=require('./session-cli.cjs');
const {createSession}=require('./session.cjs');
const {openJournal}=require('./task-journal.cjs');
test('D13 isolated synthetic pages: structural probe, actual action and journal do not disclose canaries',{timeout:40000},async()=>{
 const browser=await resolveChromium().launch({channel:'chrome',headless:true});let session,journal;
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'qa-d13-'));
 try{
  const context=await browser.newContext(),page=await context.newPage(),other=await context.newPage();
  const origin='https://d13-target.invalid',otherOrigin='https://d13-office.invalid';
  const secrets=['synthetic-customer-alfa','synthetic-waybill-bravo','synthetic-operator-charlie','synthetic-private-delta','synthetic-office-echo'];
  const html=`<!doctype html><meta charset="utf-8"><div id="env">Test</div><div id="identity">${secrets[2]}</div><h1 id="page">Module</h1>
   <div class="el-dialog ${secrets[0]}" id="scope"><synthetic-private-delta id="custom" class="el-select ${secrets[1]}" style="display:block">Probe target</synthetic-private-delta>
   <input id="private" value="${secrets[0]}"><button id="action" class="el-button ${secrets[1]}" onclick="if(event.isTrusted)document.getElementById('result').textContent='Done'">Go</button><span id="result">Initial</span></div>`;
  await context.route(origin+'/**',r=>r.fulfill({contentType:'text/html',body:html}));
  await context.route(otherOrigin+'/**',r=>r.fulfill({contentType:'text/html',body:`<div id="env">Other</div><div id="identity">Other Operator</div><button id="office" onclick="this.textContent='Changed'">${secrets[4]}</button>`}));
  await page.goto(origin);await other.goto(otherOrigin);
  session=createSession({connect:async()=>browser});journal=openJournal(root,'synthetic');
  await session.start();const replies=[];
  const call=async c=>{const r=await journal.dispatch(session,c);replies.push(r);return r};
  let r=await call({action:'probe',origin,labels:['Probe target']});
  assert.equal(r.reason,'PROBE_COMPLETE');
  assert.equal(r.candidates[0].hits[0].count,1);
  // Intentionally inspect the actual live reply, not just the filtered archive.
  assert.ok(!secrets.some(v=>JSON.stringify(r).includes(v)),'live label probe disclosed a synthetic marker');
  r=await call({action:'bind',binding:{origin,environment:{selector:'#env',text:'Test'},identity:{selector:'#identity',text:secrets[2]}}});
  assert.equal(r.reason,'TARGET_BOUND');
  const frozen={action:'freeze-plan',plan:{manifest_sha256:'c'.repeat(64),case_version:'20261203-v1',cases:[{case_id:'SYNTHETIC',revision:'1',assertions:['initial-state']}]}};
  assert.equal((await call(frozen)).reason,'EXECUTION_PLAN_FROZEN');
  r=await call({action:'control-probe',selectors:['#action']});assert.equal(r.reason,'CONTROL_PROBE_COMPLETE');assert.equal(r.hits[0].count,1);
  const resultScope={role:'result',case_id:'SYNTHETIC',revision:'1',assertion_id:'initial-state',expected_receipt:{interaction:{matches:true}}};
  r=await call({action:'control-probe',selectors:['#action'],evidence_scope:resultScope});
  assert.equal(r.reason,'RESULT_EVIDENCE_REQUIRES_SCOPED_ASSERTION');assert.equal(r.observation_id,undefined);
  assert.equal(await page.locator('#result').innerText(),'Initial');
  r=await call({action:'interact',plan:{kind:'assert',scope:'#scope',target:{selector:'#result',text:'Initial'},pageMarkers:[{selector:'#page',text:'Module'}],expected:[{selector:'#result',text:'Initial'}],observationScope:'local'},evidence_scope:resultScope});
  assert.equal(r.reason,'ASSERTION_MATCHED');assert.equal(r.interaction.matches,true);
  r=await call({action:'control-probe',selectors:['#custom','#action','#private','#office']});
  assert.equal(r.reason,'CONTROL_PROBE_COMPLETE');assert.deepEqual(r.hits.map(h=>h.count),[1,1,1,0]);
  assert.ok(!secrets.some(v=>JSON.stringify(r).includes(v)),'live control probe disclosed a synthetic marker');
  assert.equal(r.hits[0].structures[0].tag,'other');
  assert.ok(r.hits[0].structures[0].classes.includes('el-select'));  assert.ok(r.hits[1].structures[0].classes.includes('el-button'));
  r=await call({action:'probe',origin:otherOrigin,labels:['Probe target']});assert.equal(r.reason,'PROBE_ORIGIN_MISMATCH');
  r=await call({action:'interact',operation_id:'synthetic-click',evidence_scope:{role:'action',case_id:'SYNTHETIC',revision:'1',assertion_id:'initial-state'},plan:{kind:'activate',scope:'#scope',target:{selector:'#action',text:'Go'},pageMarkers:[{selector:'#page',text:'Module'}],expected:[{selector:'#result',text:'Done'}],timeoutMs:5000}});
  assert.equal(r.status,'READY');assert.equal(await page.locator('#result').innerText(),'Done');
  assert.equal(await other.locator('#office').innerText(),secrets[4]);
  for(const action of ['snapshot','screenshot','evaluate','network','cookies','storage'])assert.equal((await call({action})).reason,'UNKNOWN_COMMAND');
  r=await call({action:'control-probe',selectors:['[malformed']});assert.equal(r.status,'BLOCKED');
  assert.ok(!secrets.some(v=>JSON.stringify(replies).includes(v)),'session replies disclosed a synthetic marker');
  journal.close();journal=null;
  const raw=fs.readFileSync(path.join(root,'synthetic','events.jsonl'),'utf8');
   assert.ok(!secrets.some(v=>raw.includes(v)),'journal disclosed a synthetic marker');
   const resultObservation=raw.trim().split('\n').map(JSON.parse).find(e=>e.type==='observation'&&e.scope?.role==='result');
   assert.equal(resultObservation.action,'interact');assert.equal(resultObservation.result_source,'scoped-dom-assert');
   assert.equal(resultObservation.receipt.interaction.matches,true);
   assert.equal((await session.stop()).reason,'STOPPED');  }finally{journal?.close();if(session)await session.stop();else await browser.close();fs.rmSync(root,{recursive:true,force:true});}});

test('unknown shared notice click is not replayed when verification changes',{timeout:40000},async()=>{
 const browser=await resolveChromium().launch({channel:'chrome',headless:true});
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'qa-replay-'));let session,j;
 try{
  const ctx=await browser.newContext(),page=await ctx.newPage(),origin='https://replay-fixture.invalid';
  await ctx.route(origin+'/**',r=>r.fulfill({contentType:'text/html',body:`<!doctype html><div id="env">Test</div><div id="identity">Tester</div><div id="scope"><button id="first" onclick="window.a++;const n=document.createElement('div');n.className='notice';n.textContent='Done';document.body.append(n);setTimeout(()=>n.remove(),500)">First</button><button id="second" onclick="window.b++;this.textContent='Complete'">Second</button><span id="one">One</span><span id="two">Two</span></div><section id="dialog" style="display:none"><h2>Dialog A</h2><button class="close" onclick="window.closes.push(this.previousElementSibling.textContent);this.parentElement.style.display='none'">Close</button></section><script>window.a=0;window.b=0;window.closes=[];</script>`}));
  await page.goto(origin);session=createSession({connect:async()=>browser});await session.start();
  j=openJournal(root,'replay');
  const bind={action:'bind',binding:{origin,environment:{selector:'#env',text:'Test'},identity:{selector:'#identity',text:'Tester'}}};
  assert.equal((await j.dispatch(session,bind)).reason,'TARGET_BOUND');
  assert.equal((await j.dispatch(session,{action:'freeze-plan',plan:{manifest_sha256:'a'.repeat(64),case_version:'20261203-v1',cases:[{case_id:'A',revision:'1',assertions:['a1']}]}})).reason,'EXECUTION_PLAN_FROZEN');
  const shared={role:'shared'},markers=[{selector:'#env',text:'Test'}];
  const plan={kind:'notice',scope:'#scope',target:{selector:'#first'},pageMarkers:markers,notice:{selector:'.notice',text:'Done'},expected:[{selector:'#one',text:'One'},{selector:'#two',text:'Two'}],timeoutMs:5000};
  const first={action:'interact',operation_id:'first',evidence_scope:shared,plan};
  let actual;
  const losing={bindingFingerprint:()=>session.bindingFingerprint(),command:async c=>{actual=await session.command(c);throw Error('lost reply');}};
  await assert.rejects(j.dispatch(losing,first),/lost reply/);
  assert.equal(actual.reason,'NOTICE_CONFIRMED');assert.equal(actual.interaction.actions,1);assert.equal(actual.interaction.matches,true);
  console.log('ACTUAL_NOTICE_RECEIPT='+JSON.stringify(actual));
  assert.deepEqual(await page.evaluate(()=>[window.a,window.b]),[1,0]);
  assert.equal((await j.dispatch(session,{action:'reconcile',operation_id:'first',outcome:'UNRESOLVED_SKIP',reason:'UNVERIFIED_STATE'})).reason,'RECONCILIATION_SAVED');
  j.close();j=openJournal(root,'replay',{resume:true});assert.equal((await j.dispatch(session,bind)).reason,'TARGET_BOUND');
  for(const variant of [
    {...plan,expected:[...plan.expected].reverse()},
    {...plan,expected:[{selector:'#two',text:'Two'}],timeoutMs:9000,irrelevant:'ignored'},
    {...plan,kind:'activate',notice:undefined},
    {...plan,target:{selector:'#first',value:'ignored-by-click-locator'}},
    {...plan,target:{selector:'#first',value:'different-ignored-value'}},
  ].map((p,i)=>({...first,operation_id:'replay-'+i,plan:p}))){
    assert.equal((await j.dispatch(session,variant)).reason,'UNRESOLVED_OPERATION_REPLAY');
  }
  assert.equal((await j.dispatch(session,{...first,operation_id:'unscoped',evidence_scope:undefined})).reason,'ACTION_SCOPE_REQUIRED');
  assert.deepEqual(await page.evaluate(()=>[window.a,window.b]),[1,0]);
  const independent={action:'interact',operation_id:'second',evidence_scope:shared,plan:{kind:'activate',scope:'#scope',target:{selector:'#second',text:'Second'},pageMarkers:markers,expected:[{selector:'#second',text:'Complete'}],timeoutMs:5000}};
  assert.equal((await j.dispatch(session,independent)).status,'READY');
  assert.deepEqual(await page.evaluate(()=>[window.a,window.b]),[1,1]);
  console.log('ACTUAL_REPLAY_COUNTS first=1 independent=1');
  await page.locator('#dialog').evaluate(e=>e.style.display='block');
  const closePlan={kind:'close',scope:'#dialog',popup:{selector:'#dialog'},popupTitle:{selector:'h2',text:'Dialog A'},target:{selector:'.close'},pageMarkers:markers,timeoutMs:5000};
  const closeA={action:'interact',operation_id:'close-a',evidence_scope:shared,plan:closePlan};
  await assert.rejects(j.dispatch(losing,closeA),/lost reply/);
  assert.equal(actual.status,'READY');
  assert.deepEqual(await page.evaluate(()=>window.closes),['Dialog A']);
  assert.equal((await j.dispatch(session,{action:'reconcile',operation_id:'close-a',outcome:'UNRESOLVED_SKIP',reason:'UNVERIFIED_STATE'})).reason,'RECONCILIATION_SAVED');
  j.close();j=openJournal(root,'replay',{resume:true});assert.equal((await j.dispatch(session,bind)).reason,'TARGET_BOUND');
  await page.locator('#dialog').evaluate(e=>{e.querySelector('h2').textContent='Dialog B';e.style.display='block';});
  const replay=await j.dispatch(session,{...closeA,operation_id:'close-a-replay',plan:{...closePlan,target:{selector:'.close',value:'ignored'},popupTitle:{selector:'h2',text:'  Dialog   A  '}}});
  assert.equal(replay.reason,'UNRESOLVED_OPERATION_REPLAY');
  assert.equal(await page.locator('#dialog').isVisible(),true);
  const closeB={...closeA,operation_id:'close-b',evidence_scope:{role:'action',case_id:'A',revision:'1',assertion_id:'a1'},plan:{...closePlan,popupTitle:{selector:'h2',text:'Dialog B'}}};
  assert.equal((await j.dispatch(session,closeB)).status,'READY');
  assert.deepEqual(await page.evaluate(()=>window.closes),['Dialog A','Dialog B']);
  assert.equal(await page.locator('#dialog').isVisible(),false);
  console.log('ACTUAL_DIALOG_COUNTS A=1 B=1');
 }finally{j?.close();if(session)await session.stop();else await browser.close();fs.rmSync(root,{recursive:true,force:true});}
});

test('two fixed sessions cannot acquire one actual CDP Page; independent pages remain available',{timeout:60000},async()=>{
 const browser=await resolveChromium().launch({channel:'chrome',headless:true});
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'qa-page-lease-'));let a,b,c;
 try{
  const ctx=await browser.newContext(),p=await ctx.newPage(),q=await ctx.newPage(),origin='https://page-lease.invalid';
  await ctx.route(origin+'/**',r=>r.fulfill({contentType:'text/html',body:`<!doctype html><div id="env">Test</div><div id="identity">Tester</div><div id="scope"><button id="go">Go</button></div><div id="outside">Outside</div>`}));
  await p.goto(origin+'/one');await q.goto(origin+'/two');
  await q.locator('#identity').evaluate(e=>e.textContent='Other');
  // Do not close the shared fixture browser when stopping a simulated client.
  const wrap=()=>{let connected=true;return {contexts:()=>browser.contexts(),isConnected:()=>connected,close:async()=>{connected=false}}};
  const make=()=>createSession({connect:async()=>wrap(),leaseRoot:root});
  a=make();b=make();c=make();await a.start();await b.start();await c.start();
  const binding=text=>({action:'bind',binding:{origin,environment:{selector:'#env',text:'Test'},identity:{selector:'#identity',text}}});
  assert.equal((await a.command(binding('Tester'))).reason,'TARGET_BOUND');
  assert.equal((await b.command(binding('Tester'))).reason,'PAGE_LEASE_UNAVAILABLE');
  assert.equal((await c.command(binding('Other'))).reason,'TARGET_BOUND');
  const plan={kind:'assert',scope:'#scope',target:{selector:'#go'},pageMarkers:[{selector:'#env',text:'Test'}],expected:[{selector:'#outside',text:'Outside'}],observationScope:'local'};
  assert.equal((await a.command({action:'interact',plan})).reason,'ASSERTION_MISMATCH');
  assert.equal((await a.command({action:'interact',plan:{...plan,observationScope:'page'}})).reason,'ASSERTION_MATCHED');
  assert.equal((await a.stop()).reason,'STOPPED');
  assert.equal((await b.command(binding('Tester'))).reason,'TARGET_BOUND');
 }finally{await a?.stop();await b?.stop();await c?.stop();await browser.close();fs.rmSync(root,{recursive:true,force:true});}
});
