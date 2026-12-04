'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {resolveChromium}=require('../tools/session-cli.cjs');
const {createSession}=require('../tools/session.cjs');
test('isolated Chromium: selection sample and page all, true pointer hit and selection state',{timeout:30000},async()=>{
 const browser=await resolveChromium().launch({channel:'chrome',headless:true});let session;
 try{
  const context=await browser.newContext(),page=await context.newPage(),origin='https://selection.invalid';
  await context.route(origin+'/**',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><div id="env">Test</div><div id="identity">Tester</div><h1 id="page">Module</h1><div id="table" style="position:relative;width:100px;height:80px"><canvas width="100" height="80" style="display:block"></canvas><div id="board" style="position:absolute;inset:0"></div></div>'}));
  await page.goto(origin);
  await page.locator('#table').evaluate(e=>{
   const canvas=e.querySelector('canvas'),board=e.querySelector('#board'),c={type:'selection',key:'sel',width:40,_left:0,_top:0,_height:20,fixed:'left'},b={label:'B',key:'b',width:60,_left:40},op={$refs:{board},currentCellInfo:null};
   const rows=[{id:'PRIVATE_ONE'},{id:'PRIVATE_TWO'}],vm={$refs:{canvas,operate:op},wrapperWidth:100,contentWidth:100,scrollX:0,scrollY:0,maxScrollWidth:0,maxScrollHeight:0,fixedLeftWidth:40,fixedRightWidth:0,headerHeight:20,rowHeight:20,bodyHeight:60,style:{padding:4},bodyColumns:[c,b],data:rows,selectionKey:'id',currentSelection:[]};
   Object.defineProperty(vm,'allChecked',{get:()=>vm.currentSelection.length===rows.length});
   vm.onCheckboxClick=()=>{const id=rows[op.currentCellInfo.index].id,i=vm.currentSelection.indexOf(id);if(i<0)vm.currentSelection.push(id);else vm.currentSelection.splice(i,1);};
   vm.onCheckboxAllClick=()=>{vm.currentSelection=vm.allChecked?[]:rows.map(r=>r.id);};
   const node=h=>({x:4,y:4,width:12,height:12,style:{cursor:'pointer'},on:{'click.stop':h}});
   vm.headerCellInfo={sel:[node(vm.onCheckboxAllClick)]};vm.bodyCellInfo=rows.map(()=>({sel:[node(vm.onCheckboxClick)]}));e.__vue__=vm;
   let clicks=0;board.addEventListener('mousemove',ev=>{const r=board.getBoundingClientRect(),x=ev.clientX-r.left,y=ev.clientY-r.top,j=Math.floor((y-20)/20),top=(j+1)*20;
     if(x>8&&x<20&&y>top+4&&y<top+16&&j>=-1&&j<rows.length){
       const n=j===-1?vm.headerCellInfo.sel[0]:vm.bodyCellInfo[j].sel[0];op.currentCellInfo={box:j===-1?'head':'body',col:c,index:j,row:rows[j],target:{...n,x:8,y:top+4}};
     }else op.currentCellInfo=null;
   });
   board.addEventListener('click',ev=>{if(ev.isTrusted&&op.currentCellInfo){clicks++;op.currentCellInfo.target.on['click.stop']();}});e.clicks=()=>clicks;
  });
  session=createSession({connect:async()=>browser});await session.start();
  assert.equal((await session.command({action:'bind',binding:{origin,environment:{selector:'#env',text:'Test'},identity:{selector:'#identity',text:'Tester'}}})).reason,'TARGET_BOUND');
  const call=selection=>session.command({action:'canvas-probe',plan:{scope:'#table',canvas:'canvas',pageMarkers:[{selector:'#page',text:'Module'}],labels:[],scan:false,op:'rendered',wheelSelector:'#board',selection}});
  let r=await call({mode:'state',click:false});assert.deepEqual(r.canvas.selection,{count:0,rowCount:2,all:false});
  r=await call({mode:'row',sample:true,click:true,beforeCount:1,selected:true});assert.equal(r.reason,'SELECTION_PRECONDITION_MISMATCH');assert.equal(r.canvas.actions,0);
  r=await call({mode:'row',sample:true,click:true,beforeCount:0,selected:true});assert.equal(r.reason,'SELECTION_STATE_CONFIRMED',JSON.stringify(r));assert.equal(r.canvas.count,1);assert.ok(!JSON.stringify(r).includes('PRIVATE_ONE'));
  r=await call({mode:'row',sample:true,click:true,beforeCount:1,selected:false});assert.equal(r.reason,'SELECTION_STATE_CONFIRMED');
  r=await call({mode:'all',click:true,beforeCount:0,selected:true});assert.equal(r.reason,'SELECTION_STATE_CONFIRMED',JSON.stringify(r));assert.equal(r.canvas.count,2);
  r=await call({mode:'all',click:true,beforeCount:2,selected:false});assert.equal(r.reason,'SELECTION_STATE_CONFIRMED');
  assert.equal(await page.locator('#table').evaluate(e=>e.clicks()),4);
 }finally{if(session)await session.stop();else await browser.close();}
});
