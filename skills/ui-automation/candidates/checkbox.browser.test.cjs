'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {resolveChromium}=require('../tools/session-cli.cjs');
const {createSession}=require('../tools/session.cjs');
test('isolated Chromium: native scoped checkbox state, real toggle, idempotence, refusal and cancellation',{timeout:30000},async()=>{
 const browser=await resolveChromium().launch({channel:'chrome',headless:true});let session;
 try{
  const context=await browser.newContext(),page=await context.newPage(),origin='https://checkbox.invalid';
  await context.route(origin+'/**',r=>r.fulfill({contentType:'text/html',body:`<!doctype html><div id="env">Test</div><div id="identity">Tester</div><h1 id="page">Module</h1><div id="dialog"><h2 id="title">Settings</h2><label id="box"><input type="checkbox" checked hidden>Field</label><label id="amb"><input type="checkbox"><input type="checkbox">Amb</label><label id="disabled"><input type="checkbox" disabled>Disabled</label><button id="cancel">Cancel</button></div><script>let clicks=0;document.querySelector('#box input').addEventListener('change',e=>{if(e.isTrusted)clicks++});document.querySelector('#cancel').onclick=()=>{document.querySelector('#box input').checked=true;document.querySelector('#dialog').hidden=true};window.changes=()=>clicks;</script>`}));
  await page.goto(origin);session=createSession({connect:async()=>browser});await session.start();
  assert.equal((await session.command({action:'bind',binding:{origin,environment:{selector:'#env',text:'Test'},identity:{selector:'#identity',text:'Tester'}}})).reason,'TARGET_BOUND');
  const plan={kind:'check',scope:'#dialog',popup:{selector:'#dialog'},popupTitle:{selector:'#title',text:'Settings'},target:{selector:'#box'},pageMarkers:[{selector:'#page',text:'Module'}]};
  const call=p=>session.command({action:'interact',plan:{...plan,...p}});
  let r=await call({probeOnly:true});assert.equal(r.reason,'CHECKBOX_STATE_OBSERVED');assert.equal(r.interaction.checked,true);assert.equal(r.interaction.actions,0);
  r=await call({probeOnly:false,before:false,selected:false});assert.equal(r.reason,'CHECKBOX_PRECONDITION_MISMATCH');assert.equal(r.interaction.actions,0);
  r=await call({probeOnly:false,before:true,selected:false});assert.equal(r.reason,'CHECKBOX_STATE_CONFIRMED',JSON.stringify(r));assert.equal(r.interaction.checked,false);
  r=await call({probeOnly:false,selected:false});assert.equal(r.reason,'ALREADY_SET');assert.equal(r.interaction.actions,0);
  r=await call({probeOnly:false,before:false,selected:true});assert.equal(r.reason,'CHECKBOX_STATE_CONFIRMED');
  r=await call({probeOnly:false,target:{selector:'#amb'},selected:true});assert.equal(r.reason,'CHECKBOX_NOT_UNIQUE');
  r=await call({probeOnly:false,target:{selector:'#disabled'},selected:true});assert.equal(r.reason,'CONTROL_DISABLED');
  r=await call({probeOnly:true,popupTitle:{selector:'#title',text:'Wrong'}});assert.equal(r.reason,'POPUP_TITLE_MISMATCH');
  assert.equal(await page.evaluate(()=>window.changes()),2);
  r=await session.command({action:'interact',plan:{kind:'close',scope:'#dialog',popup:plan.popup,popupTitle:plan.popupTitle,target:{selector:'#cancel'},pageMarkers:plan.pageMarkers}});
  assert.equal(r.reason,'STATE_CONFIRMED');
 }finally{if(session)await session.stop();else await browser.close();}
});
