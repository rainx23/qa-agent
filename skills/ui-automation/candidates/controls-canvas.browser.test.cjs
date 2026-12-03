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
