'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {resolveChromium}=require('../tools/session-cli.cjs');
const {createSession}=require('../tools/session.cjs');
test('isolated Chromium: bounded cell predicate, rendered color, real hover and negative click',{timeout:30000},async()=>{
 const browser=await resolveChromium().launch({channel:'chrome',headless:true});let session;
 try{
  const ctx=await browser.newContext(),page=await ctx.newPage(),origin='https://cell.invalid';
  await ctx.route(origin+'/**',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><div id="env">Test</div><div id="identity">Tester</div><div id="page">Module</div><div id="table" style="position:relative;width:100px;height:100px"><canvas width="100" height="100" style="display:block"></canvas><div id="board" style="position:absolute;inset:0"></div></div>'}));await page.goto(origin);
  await page.locator('#table').evaluate(e=>{
   const canvas=e.querySelector('canvas'),board=e.querySelector('#board'),col={label:'Metric',key:'metric',width:100,_left:0};
   const rows=[{metric:0,id:'PRIVATE_ZERO'},{metric:3,id:'PRIVATE_POSITIVE'},{metric:'PRIVATE_INVALID',metricMask:true}];
   const op={$refs:{board},currentCellInfo:null},nodes=rows.map((r,i)=>({metric:[{x:4,y:4,width:20,height:12,style:{color:i?'#123456':'#333',cursor:i?'pointer':'default'}}]}));
   const vm={$refs:{canvas,operate:op},wrapperWidth:100,contentWidth:100,scrollX:0,scrollY:0,maxScrollWidth:0,maxScrollHeight:0,fixedLeftWidth:0,fixedRightWidth:0,headerHeight:20,rowHeight:20,bodyHeight:80,style:{padding:4},bodyColumns:[col],data:rows,bodyCellInfo:nodes};e.__vue__=vm;
   board.addEventListener('mousemove',ev=>{const r=board.getBoundingClientRect(),j=Math.floor((ev.clientY-r.top-20)/20);if(j<0||j>=rows.length)return;const n=nodes[j].metric[0];op.currentCellInfo={box:'body',index:j,row:rows[j],col,target:{...n,x:8,y:24+j*20}};board.style.cursor=n.style.cursor;});
   let n=0;board.addEventListener('click',ev=>{if(ev.isTrusted){n++;if(op.currentCellInfo?.index===1)document.querySelector('#page').textContent='Detail';}});e.clicks=()=>n;
  });
  session=createSession({connect:async()=>browser});await session.start();
  assert.equal((await session.command({action:'bind',binding:{origin,environment:{selector:'#env',text:'Test'},identity:{selector:'#identity',text:'Tester'}}})).reason,'TARGET_BOUND');
  const call=(predicate,color,click)=>session.command({action:'canvas-probe',plan:{scope:'#table',canvas:'canvas',pageMarkers:[{selector:'#page',text:'Module'}],labels:[],scan:false,op:'rendered',wheelSelector:'#board',cellCondition:{label:'Metric',key:'metric',predicate,color},...(click?{click:{stay:predicate!=='positive'}}:{})}});
  let r=await call('zero','#333');assert.equal(r.reason,'CELL_CONDITION_HOVER_OBSERVED',JSON.stringify(r));assert.equal(r.canvas.matches,true);assert.equal(r.canvas.disabled,true);assert.equal(r.canvas.actions,1);
  r=await call('positive','#333');assert.equal(r.reason,'CELL_CONDITION_HOVER_OBSERVED');assert.equal(r.canvas.matches,false);assert.equal(r.canvas.disabled,false);assert.ok(!JSON.stringify(r).includes('PRIVATE_'));
  r=await call('invalid','#333');assert.equal(r.reason,'CELL_CONDITION_SAMPLE_UNAVAILABLE');
  r=await call('zero','#333',true);assert.equal(r.reason,'CELL_CONDITION_CLICK_STAY_OBSERVED',JSON.stringify(r));assert.equal(r.canvas.actions,2);assert.equal(r.canvas.stayed,true);
  r=await call('positive','#333',true);assert.equal(r.reason,'CELL_CONDITION_CLICK_SURFACE_CHANGED',JSON.stringify(r));assert.equal(r.canvas.pointer,true);assert.equal(r.canvas.actions,2);assert.equal(r.canvas.surfaceChanged,true);
  assert.equal(await page.locator('#table').evaluate(e=>e.clicks()),2);
 }finally{if(session)await session.stop();else await browser.close();}
});
