'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {resolveChromium}=require('../tools/session-cli.cjs');
const {createSession}=require('../tools/session.cjs');
const {projectReceipt}=require('../tools/receipt-evidence.cjs');
test('isolated Chromium: transient notice, hover dropdown, scoped option states, calendar and layered dialog',{timeout:45000},async()=>{
 const browser=await resolveChromium().launch({channel:'chrome',headless:true});let session;
 try{
  const context=await browser.newContext(),page=await context.newPage(),origin='https://opt.invalid';
  const html=`<!doctype html><meta charset="utf-8"><style>body{font:16px sans-serif} #trigger{width:120px;height:30px} #menu{position:absolute;left:8px;top:124px;background:white;z-index:5} .dialog{position:fixed;left:20px;top:300px;background:white;width:260px;height:80px} #lower{z-index:10}#upper{z-index:20;left:40px;top:320px} .toast{position:fixed;top:3px;right:5px;background:orange}</style>
  <div id="env">Test</div><div id="identity">Tester</div><h1 id="page">Module</h1>
  <div id="notice-scope"><button id="notify">Validate</button><button id="wrong">Wrong</button><button id="nothing">Nothing</button></div>
  <div id="trigger" tabindex="0">Hover menu</div><div id="menu" hidden><button class="option" aria-selected="true">A</button><button class="option" aria-selected="false" disabled>B</button><button class="option" aria-selected="false">C</button></div><div id="chosen">A</div>
  <div id="date-owner">Date</div><div id="calendar"><div id="year">2026年</div><div id="month">11月</div><button id="next">Next month</button><table><tbody><tr><td class="prev-month"><span>2</span></td><td class="available"><span>2<em>Lunar</em></span></td><td class="available"><span>12<em>Lunar</em></span></td><td class="disabled"><span>3</span></td></tr></tbody></table></div><input id="date" readonly>
  <div id="lower" class="dialog"><h2>Lower</h2><button id="lower-close">Cancel</button></div><div id="upper" class="dialog"><h2>Upper</h2><button id="upper-close">Cancel</button></div>
  <script>
   function toast(text){const e=document.createElement('div');e.className='toast';e.textContent=text;document.body.append(e);setTimeout(()=>e.remove(),90)}
   document.querySelector('#notify').onclick=e=>{if(e.isTrusted)toast('Expected warning')};
   document.querySelector('#wrong').onclick=e=>{if(e.isTrusted)toast('PRIVATE_NOTICE_CANARY')};
   document.querySelector('#trigger').onmouseenter=e=>{if(e.isTrusted)document.querySelector('#menu').hidden=false};
   document.querySelectorAll('.option').forEach(e=>e.onclick=ev=>{if(ev.isTrusted){document.querySelector('#chosen').textContent=e.textContent;document.querySelector('#menu').hidden=true}});
   document.querySelector('#next').onclick=e=>{if(e.isTrusted)document.querySelector('#month').textContent='12月'};
   document.querySelectorAll('td.available').forEach(e=>e.onclick=ev=>{if(ev.isTrusted){document.querySelector('#date').value='2026-12-'+e.querySelector('span').firstChild.textContent.trim().padStart(2,'0')}});
   document.querySelector('#upper-close').onclick=e=>{if(e.isTrusted)document.querySelector('#upper').hidden=true};
   document.querySelector('#lower-close').onclick=e=>{if(e.isTrusted)document.querySelector('#lower').hidden=true};
  </script>`;
  await context.route(origin+'/**',r=>r.fulfill({contentType:'text/html',body:html}));await page.goto(origin);
  session=createSession({connect:async()=>browser});await session.start();
  assert.equal((await session.command({action:'bind',binding:{origin,environment:{selector:'#env',text:'Test'},identity:{selector:'#identity',text:'Tester'}}})).reason,'TARGET_BOUND');
  const markers=[{selector:'#page',text:'Module'}],call=p=>session.command({action:'interact',plan:{pageMarkers:markers,timeoutMs:3000,...p}});
  const notice={kind:'notice',scope:'#notice-scope',target:{selector:'#notify'},notice:{selector:'.toast',text:'Expected warning'}};
  let r=await call(notice);assert.equal(r.reason,'NOTICE_CONFIRMED',JSON.stringify(r));assert.equal(r.interaction.noticeSeen,true);
  assert.equal(projectReceipt(r).interaction.noticeSeen,true);
  await page.locator('.toast').waitFor({state:'hidden',timeout:3000});
  r=await call({...notice,target:{selector:'#wrong'},timeoutMs:2000});assert.equal(r.reason,'NOTICE_NOT_CONFIRMED');assert.equal(r.interaction.noticeSeen,true);assert.ok(!JSON.stringify(r).includes('PRIVATE_NOTICE_CANARY'));
  await page.evaluate(()=>{const d=document.createElement('div');d.className='toast';d.textContent='Expected warning';document.body.append(d)});
  r=await call(notice);assert.equal(r.reason,'NOTICE_PREEXISTING');assert.equal(r.interaction.actions,0);
  await page.locator('.toast').evaluate(e=>e.remove());
  const hover={kind:'open',scope:'body',target:{selector:'#trigger'},triggerMode:'hover',popup:{selector:'#menu'},popupOwner:[{selector:'#trigger',text:'Hover menu'}]};
  r=await call(hover);assert.equal(r.reason,'STATE_CONFIRMED',JSON.stringify(r));
  const options={kind:'options',scope:'#menu',target:{selector:'.option',text:'A'},popup:{selector:'#menu'},popupOwner:hover.popupOwner,options:[{selector:'.option',text:'A',selected:true,disabled:false},{selector:'.option',text:'B',selected:false,disabled:true},{selector:'.option',text:'C',selected:false,disabled:false}]};
  r=await call({...options,optionList:'.option'});assert.equal(r.reason,'OPTION_STATES_CONFIRMED');assert.equal(r.interaction.matchedCount,3);assert.equal(projectReceipt(r).interaction.matchedCount,3);
  r=await call({...options,optionList:'.option',options:[options.options[0]]});assert.equal(r.reason,'OPTION_STATES_MISMATCH');
  r=await call({...options,options:[options.options[0],options.options[0]]});assert.equal(r.reason,'INVALID_OPTIONS');
  r=await call({...options,options:[{...options.options[0],selected:false}]});assert.equal(r.reason,'OPTION_STATES_MISMATCH');
  r=await call({...hover,kind:'select',option:{selector:'.option',text:'B'},expected:[{selector:'#chosen',text:'B'}]});assert.equal(r.reason,'CONTROL_DISABLED');
  r=await call({...hover,kind:'select',option:{selector:'.option',text:'C'},expected:[{selector:'#chosen',text:'C'}]});assert.equal(r.reason,'STATE_CONFIRMED');
  const cal={kind:'calendar',scope:'#calendar',popup:{selector:'#calendar'},popupOwner:[{selector:'#date-owner',text:'Date'}],target:{selector:'#next'},calendar:{mode:'navigate',yearSelector:'#year',monthSelector:'#month',month:'2026-11',toMonth:'2026-12'},expected:[{selector:'#month',text:'12月'}]};
  r=await call(cal);assert.equal(r.reason,'CALENDAR_STATE_CONFIRMED',JSON.stringify(r));
  const pick={...cal,target:{selector:'td'},calendar:{mode:'pick',yearSelector:'#year',monthSelector:'#month',month:'2026-12',day:2,dayTextSelector:'span'},expected:[{selector:'#date',value:'2026-12-02'}]};
  r=await call(pick);assert.equal(r.reason,'CALENDAR_STATE_CONFIRMED',JSON.stringify(r));
  r=await call({...pick,calendar:{...pick.calendar,day:3}});assert.equal(r.reason,'CALENDAR_DAY_NOT_AVAILABLE');assert.equal(r.interaction.actions,0);
  r=await call({...pick,calendar:{...pick.calendar,month:'2026-11'}});assert.equal(r.reason,'CALENDAR_MONTH_OR_OWNER_MISMATCH');assert.equal(r.interaction.actions,0);
  const close={kind:'close',scope:'#upper',popup:{selector:'#upper'},popupTitle:{selector:'h2',text:'Upper'},target:{selector:'#upper-close'},layer:{selector:'.dialog',remaining:[{selector:'#lower h2',text:'Lower'}]}};
  r=await call({...close,scope:'#lower',popup:{selector:'#lower'},popupTitle:{selector:'h2',text:'Lower'},target:{selector:'#lower-close'},layer:{selector:'.dialog',remaining:[{selector:'#upper h2',text:'Upper'}]}});assert.equal(r.reason,'TOP_LAYER_UNCONFIRMED');assert.equal(r.interaction.actions,0);
  r=await call(close);assert.equal(r.reason,'STATE_CONFIRMED',JSON.stringify(r));
  r=await call({kind:'assert',scope:'body',target:{selector:'#date'},expected:[{selector:'#date',value:'2026-12-02'}],absent:[{selector:'#upper'}]});assert.equal(r.reason,'ASSERTION_MATCHED');assert.equal(r.interaction.actions,0);
 }finally{if(session)await session.stop();else await browser.close();}
});
