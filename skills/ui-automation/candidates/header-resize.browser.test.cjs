'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {resolveChromium}=require('../tools/session-cli.cjs');
const {createSession}=require('../tools/session.cjs');
test('isolated Chromium: unique header resize handle, physical drag, actual width and restoration',{timeout:30000},async()=>{
 const browser=await resolveChromium().launch({channel:'chrome',headless:true});let session;
 try{
  const context=await browser.newContext(),page=await context.newPage(),origin='https://resize.invalid';
  await context.route(origin+'/**',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><div id="env">Test</div><div id="identity">Tester</div><h1 id="page">Module</h1><div id="table" style="position:relative;width:400px;height:120px"><canvas width="400" height="120" style="display:block"></canvas><div id="board" style="position:absolute;inset:0"><div class="kt-canvas-table-col-resize-handler" hidden style="position:absolute;width:4px;height:20px;top:0"></div></div></div>'}));
  await page.goto(origin);
  await page.locator('#table').evaluate(e=>{
   const canvas=e.querySelector('canvas'),board=e.querySelector('#board'),handle=board.firstElementChild;
   const col={label:'A',key:'a',width:150,_left:0,_top:0,_height:20},b={label:'B',key:'b',width:250,_left:150,_top:0,_height:20};
   const op={$refs:{board},currentCellInfo:null,currentResizeCol:null,colResizeHandlerWidth:4,colIsDown:false};
   const vm={$refs:{canvas,operate:op},wrapperWidth:400,contentWidth:400,scrollX:0,scrollY:0,maxScrollWidth:0,maxScrollHeight:0,fixedLeftWidth:0,fixedRightWidth:0,headerHeight:20,rowHeight:20,bodyHeight:100,style:{padding:4},bodyColumns:[col,b],headerColumnsByFixed:{left:[],center:[col,b],right:[]}};
   e.__vue__=vm;let start=0,moves=0;
   board.addEventListener('mousemove',ev=>{
    if(op.colIsDown)return;
    const x=ev.clientX-board.getBoundingClientRect().left,y=ev.clientY-board.getBoundingClientRect().top;
    if(x>col.width-4&&x<col.width&&y>0&&y<20){op.currentCellInfo={box:'head',col};op.currentResizeCol={...col};handle.style.left=(col.width-4)+'px';handle.hidden=false;}
    else{handle.hidden=true;op.currentResizeCol=null;op.currentCellInfo=null;}
   });
   handle.addEventListener('mousedown',ev=>{if(ev.isTrusted){op.colIsDown=true;start=ev.clientX;ev.stopPropagation();}});
   document.addEventListener('mouseup',ev=>{if(op.colIsDown&&ev.isTrusted){col.width+=ev.clientX-start;b._left=col.width;vm.contentWidth=col.width+b.width;vm.maxScrollWidth=Math.max(0,vm.contentWidth-400);op.colIsDown=false;handle.hidden=true;moves++;}});
   Object.defineProperty(vm,'data',{get(){throw Error('PRIVATE_ROW_READ_FORBIDDEN');}});e.moves=()=>moves;
  });
  session=createSession({connect:async()=>browser});await session.start();
  assert.equal((await session.command({action:'bind',binding:{origin,environment:{selector:'#env',text:'Test'},identity:{selector:'#identity',text:'Tester'}}})).reason,'TARGET_BOUND');
  const call=headerTool=>session.command({action:'canvas-probe',plan:{scope:'#table',canvas:'canvas',pageMarkers:[{selector:'#page',text:'Module'}],labels:['A'],scan:false,op:'rendered',wheelSelector:'#board',headerTool:{kind:'resize',label:'A',...headerTool}}});
  let r=await call({click:false});assert.equal(r.reason,'HEADER_RESIZE_TARGET_CONFIRMED',JSON.stringify(r));assert.equal(r.canvas.width,150);
  r=await call({click:true,beforeWidth:160,expectedWidth:180});assert.equal(r.reason,'HEADER_WIDTH_PRECONDITION_MISMATCH');assert.equal(r.canvas.actions,0);
  r=await call({click:true,beforeWidth:150,expectedWidth:180});assert.equal(r.reason,'HEADER_RESIZE_CONFIRMED',JSON.stringify(r));
  r=await call({click:true,beforeWidth:180,expectedWidth:150});assert.equal(r.reason,'HEADER_RESIZE_CONFIRMED',JSON.stringify(r));
  r=await call({click:true,beforeWidth:180,expectedWidth:150});assert.equal(r.reason,'HEADER_WIDTH_ALREADY_PRESENT');assert.equal(r.canvas.actions,0);
  assert.equal(await page.locator('#table').evaluate(e=>e.moves()),2);
  await page.locator('#table').evaluate(e=>{e.__vue__.bodyColumns[0].colResize=false;});
  r=await call({click:true,beforeWidth:150,expectedWidth:180});assert.equal(r.reason,'HEADER_RESIZE_UNAVAILABLE');assert.equal(r.canvas.actions,0);
 }finally{if(session)await session.stop();else await browser.close();}
});
