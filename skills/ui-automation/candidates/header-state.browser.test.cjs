'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {resolveChromium}=require('../tools/session-cli.cjs');
const {createSession}=require('../tools/session.cjs');
test('isolated Chromium: sort and filter metadata, physical mouse action and independent state readback',{timeout:30000},async()=>{
 const browser=await resolveChromium().launch({channel:'chrome',headless:true});let session;
 try{
  const context=await browser.newContext(),page=await context.newPage(),origin='https://header-state.invalid';
  await context.route(origin+'/**',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><div id="env">Test</div><div id="identity">Tester</div><h1 id="page">Module</h1><div id="table" style="position:relative;width:300px;height:100px"><canvas width="300" height="100" style="display:block"></canvas><div id="board" style="position:absolute;inset:0"></div></div><div id="popup" hidden><button id="apply">Apply</button><button id="reset">Reset</button></div>'}));
  await page.goto(origin);
  await page.locator('#table').evaluate(e=>{
    const canvas=e.querySelector('canvas'),board=e.querySelector('#board'),popup=document.querySelector('#popup');
    const col={label:'A',key:'a',width:300,_left:0,_top:0,_height:20,sortable:true,queryField:'a'},op={$refs:{board},currentCellInfo:null,colIsDown:false,showPopover:false,popoverInfo:{}};
    const sort={id:'$sortable',x:20,y:0,width:16,height:20},filter={id:'$query',x:40,y:0,width:16,height:20};
    const vm={$refs:{canvas,operate:op},wrapperWidth:300,contentWidth:300,scrollX:0,scrollY:0,maxScrollWidth:0,maxScrollHeight:0,fixedLeftWidth:0,fixedRightWidth:0,headerHeight:20,rowHeight:20,bodyHeight:80,style:{padding:4},bodyColumns:[col],headerColumnsByFixed:{left:[],center:[col],right:[]},headerCellInfo:{a:[sort,filter]},currentOrder:{field:'',orderByMode:''},currentQueryValue:{}};
    e.__vue__=vm;let clicks=0;Object.defineProperty(vm,'data',{get(){throw Error('PRIVATE_ROW_READ_FORBIDDEN');}});
    board.addEventListener('mousemove',ev=>{const r=board.getBoundingClientRect(),x=ev.clientX-r.left,y=ev.clientY-r.top,t=[sort,filter].find(t=>x>t.x+4&&x<=t.x+4+t.width&&y>0&&y<=20);op.currentCellInfo=t?{box:'head',col,target:{...t,x:t.x+4}}:null;});
    board.addEventListener('click',ev=>{if(!ev.isTrusted||!op.currentCellInfo)return;clicks++;if(op.currentCellInfo.target.id==='$sortable'){vm.currentOrder={field:'a',orderByMode:vm.currentOrder.field==='a'?(vm.currentOrder.orderByMode+1)%2:1};}else{op.showPopover=true;op.popoverInfo={queryField:'a'};popup.hidden=false;}});
    popup.querySelector('#apply').onclick=ev=>{if(ev.isTrusted){vm.currentQueryValue.a={range:['1','2']};op.showPopover=false;popup.hidden=true;}};
    popup.querySelector('#reset').onclick=ev=>{if(ev.isTrusted){vm.currentQueryValue.a='';op.showPopover=false;popup.hidden=true;}};
    e.clicks=()=>clicks;
  });
  session=createSession({connect:async()=>browser});await session.start();
  assert.equal((await session.command({action:'bind',binding:{origin,environment:{selector:'#env',text:'Test'},identity:{selector:'#identity',text:'Tester'}}})).reason,'TARGET_BOUND');
  const call=headerTool=>session.command({action:'canvas-probe',plan:{scope:'#table',canvas:'canvas',pageMarkers:[{selector:'#page',text:'Module'}],labels:['A'],scan:false,op:'rendered',wheelSelector:'#board',headerTool:{label:'A',...headerTool}}});
  let r=await call({kind:'sort',click:false});assert.equal(r.reason,'HEADER_TOOL_CONFIRMED',JSON.stringify(r));assert.equal(r.canvas.toolState,'none');
  r=await call({kind:'sort',click:true,beforeState:'asc',expectedState:'desc'});assert.equal(r.reason,'HEADER_STATE_PRECONDITION_MISMATCH');
  r=await call({kind:'sort',click:true,beforeState:'none',expectedState:'desc'});assert.equal(r.reason,'HEADER_SORT_CONFIRMED',JSON.stringify(r));
  r=await call({kind:'sort',click:true,beforeState:'desc',expectedState:'asc'});assert.equal(r.reason,'HEADER_SORT_CONFIRMED',JSON.stringify(r));
  r=await call({kind:'sort',click:true,beforeState:'desc',expectedState:'asc'});assert.equal(r.reason,'HEADER_STATE_ALREADY_PRESENT');
  r=await call({kind:'filter',click:false});assert.equal(r.canvas.toolState,'closed');
  r=await call({kind:'filter',click:true,beforeState:'closed',expectedState:'open',popupSelector:'#popup'});assert.equal(r.reason,'HEADER_FILTER_CONFIRMED',JSON.stringify(r));
  r=await call({kind:'filter',click:false,readStateOnly:true,filterExpected:{empty:true}});assert.equal(r.canvas.filterResult.matches,true);
  r=await call({kind:'filter',click:true,beforeState:'open',expectedState:'closed',popupSelector:'#popup',popupAction:{selector:'#apply'},filterExpected:{fields:[{field:'range',range:['1','2']}]}});assert.equal(r.reason,'HEADER_FILTER_VALUE_CONFIRMED',JSON.stringify(r));
  r=await call({kind:'filter',click:false,readStateOnly:true,filterExpected:{fields:[{field:'range',range:['1','3']}]}});assert.equal(r.canvas.filterResult.matches,false);
  r=await call({kind:'filter',click:true,beforeState:'closed',expectedState:'open',popupSelector:'#popup'});assert.equal(r.reason,'HEADER_FILTER_CONFIRMED');
  r=await call({kind:'filter',click:true,beforeState:'open',expectedState:'closed',popupSelector:'#popup',popupAction:{selector:'#reset'},filterExpected:{empty:true}});assert.equal(r.reason,'HEADER_FILTER_VALUE_CONFIRMED');
  assert.equal(await page.locator('#table').evaluate(e=>e.clicks()),4);
 }finally{if(session)await session.stop();else await browser.close();}
});
