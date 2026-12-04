'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {resolveChromium}=require('../tools/session-cli.cjs');
const {createSession}=require('../tools/session.cjs');
test('isolated Chromium: bounded adjacent settings reorder, exact full-order readback, refusal and cancel restore',{timeout:30000},async()=>{
 const browser=await resolveChromium().launch({channel:'chrome',headless:true});let session;
 try{
  const context=await browser.newContext(),page=await context.newPage(),origin='https://reorder.invalid';
  await context.route(origin+'/**',r=>r.fulfill({contentType:'text/html',body:`<!doctype html><style>li{height:32px;width:200px;padding:4px 20px;box-sizing:border-box;list-style:none;cursor:move}li span{pointer-events:none}</style><div id="env">Test</div><div id="identity">Tester</div><h1 id="page">Module</h1><button id="open">Open</button><div id="dialog" hidden><h2 id="title">Settings</h2><ul id="list"><li class="item"><span class="name">1. A</span><input type="checkbox" checked></li><li class="item"><span class="name">2. B</span><input type="checkbox"></li><li class="item"><span class="name">3. C</span><input type="checkbox" checked></li></ul><button id="cancel">Cancel</button></div><script>const list=document.querySelector('#list'),dialog=document.querySelector('#dialog');let source=null,clicks=0;const base=list.innerHTML;function numbers(){[...list.children].forEach((e,i)=>e.querySelector('.name').textContent=(i+1)+'. '+e.querySelector('.name').textContent.split('. ')[1])}document.querySelector('#open').onclick=()=>{list.innerHTML=base;dialog.hidden=false};document.querySelector('#cancel').onclick=()=>{dialog.hidden=true};list.addEventListener('mousedown',e=>{if(e.isTrusted&&e.target.matches('li.item'))source=e.target});list.addEventListener('mouseup',e=>{const t=e.target.closest('li.item');if(e.isTrusted&&source&&t&&t!==source){const rows=[...list.children],down=rows.indexOf(t)>rows.indexOf(source);if(down)t.after(source);else t.before(source);numbers();clicks++}source=null});window.getMoves=()=>clicks;</script>`}));
  await page.goto(origin);session=createSession({connect:async()=>browser});await session.start();
  assert.equal((await session.command({action:'bind',binding:{origin,environment:{selector:'#env',text:'Test'},identity:{selector:'#identity',text:'Tester'}}})).reason,'TARGET_BOUND');
  const markers=[{selector:'#page',text:'Module'}],popup={selector:'#dialog'},popupTitle={selector:'#title',text:'Settings'};
  const call=plan=>session.command({action:'interact',plan:{pageMarkers:markers,timeoutMs:6000,...plan}});
  const open=()=>call({kind:'open',scope:'body',target:{selector:'#open'},popup});const close=()=>call({kind:'close',scope:'#dialog',popup,popupTitle,target:{selector:'#cancel'}});
  const plan={kind:'reorder',scope:'#dialog',popup,popupTitle,list:'#list',itemSelector:'li.item',labelSelector:':scope > span.name',target:{selector:'li.item:has(> span.name:text-matches("^[0-9]+[.] B$"))'}};
  assert.equal((await open()).reason,'STATE_CONFIRMED');
  let r=await call({...plan,probeOnly:true});assert.equal(r.reason,'REORDER_POSITION_CONFIRMED',JSON.stringify(r));assert.equal(r.interaction.index,1);assert.equal(r.interaction.count,3);
  r=await call({...plan,probeOnly:false,fromIndex:0,direction:1});assert.equal(r.reason,'REORDER_PRECONDITION_MISMATCH');assert.equal(r.interaction.actions,0);
  r=await call({...plan,probeOnly:false,fromIndex:1,direction:1});assert.equal(r.reason,'REORDER_CONFIRMED',JSON.stringify(r));assert.equal(r.interaction.toIndex,2);assert.equal(r.interaction.otherItemsUnchanged,true);assert.equal(r.interaction.actions,1);
  r=await call({...plan,probeOnly:false,fromIndex:2,direction:1});assert.equal(r.reason,'REORDER_AT_BOUNDARY');assert.equal(r.interaction.actions,0);
  assert.equal((await close()).reason,'STATE_CONFIRMED');assert.equal((await open()).reason,'STATE_CONFIRMED');
  r=await call({...plan,probeOnly:true});assert.equal(r.interaction.index,1);assert.equal(await page.evaluate(()=>window.getMoves()),1);
  assert.equal((await close()).reason,'STATE_CONFIRMED');
 }finally{if(session)await session.stop();else await browser.close();}
});
