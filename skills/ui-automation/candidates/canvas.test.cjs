'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');
const {inspectCanvasElement,inspectCanvas}=require('./canvas.cjs');
function fixture(){
 const w=100,h=60,d=new Uint8ClampedArray(w*h*4);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=(y*w+x)*4,v=[0,30,70,99].includes(x)||[0,20,40,59].includes(y)?160:255;
  d[i]=d[i+1]=d[i+2]=v;d[i+3]=255;
 }
 const c={tagName:'CANVAS',width:w,height:h,getBoundingClientRect:()=>({width:50,height:30}),getContext:()=>({getImageData:()=>({data:d})}),parentElement:{__vue__:{$options:{propsData:{columns:[{label:'Group',children:[{label:'A',width:30},{label:'B',width:40}]},{label:'Other',width:30}],rows:[{secret:'PRIVATE_CANARY'}]}}}}};
 return {c,d};
}
test('scaled grid and scoped metadata',()=>{const {c}=fixture();const r=inspectCanvasElement(c,{labels:['B','Missing'],scan:true});assert.equal(r.reason,'GRID_CANDIDATES_MEASURED');assert.equal(r.geometry.scaleX,2);assert.deepEqual(r.columns.matches,[{count:1,width:40},{count:0,width:null}]);assert.equal(r.grid.verticalCount,4);assert.equal(r.grid.horizontalCount,4);assert.ok(!JSON.stringify(r).includes('PRIVATE_CANARY'));});
test('metadata only never reads pixels',()=>{const {c}=fixture();c.getContext=()=>{throw Error('unexpected')};assert.equal(inspectCanvasElement(c,{labels:[],scan:false}).reason,'GEOMETRY_CONFIRMED')});
test('no metadata is not inferred',()=>{const {c}=fixture();c.parentElement=null;const r=inspectCanvasElement(c,{labels:['A'],scan:false});assert.equal(r.columns.available,false);assert.equal(r.columns.matches[0].count,0)});
test('tainted canvas blocks pixel scan',()=>{const {c}=fixture();c.getContext=()=>{throw Error('secret')};const r=inspectCanvasElement(c,{labels:[],scan:true});assert.equal(r.reason,'PIXEL_SCAN_UNAVAILABLE');assert.ok(!JSON.stringify(r).includes('secret'))});
test('oversize bitmap blocked',()=>{const {c}=fixture();c.width=10000;assert.equal(inspectCanvasElement(c,{labels:[],scan:true}).reason,'CANVAS_GEOMETRY_UNSUPPORTED')});
test('duplicate metadata does not choose first',()=>{const {c}=fixture();c.parentElement.__vue__.$options.propsData.columns.push({label:'B',width:100});const r=inspectCanvasElement(c,{labels:['B'],scan:false});assert.deepEqual(r.columns.matches,[{count:2,width:null}])});
test('cyclic metadata bounded',()=>{const {c}=fixture();const x={label:'C',children:[]};x.children.push(x);c.parentElement.__vue__.$options.propsData.columns=[x];assert.equal(inspectCanvasElement(c,{labels:[],scan:false}).reason,'COLUMN_METADATA_UNSUPPORTED')});
test('binding blocks before canvas',async()=>{const r=await inspectCanvas({isClosed:()=>false},{scope:'#table',canvas:'canvas',pageMarkers:[{selector:'#page'}],labels:[],scan:false},async()=>false);assert.equal(r.reason,'BINDING_OR_PAGE_CHANGED')});

function layoutFixture(){
 const f=fixture();f.c.getBoundingClientRect=()=>({width:100,height:60});return f;
}
test('column uses ordered widths and confirms both actual grid edges',()=>{
 const {c}=layoutFixture();const r=inspectCanvasElement(c,{labels:['B'],scan:true,layout:{label:'B',offset:0,viewport:100,extent:100}});
 assert.equal(r.reason,'COLUMN_GEOMETRY_CONFIRMED');assert.deepEqual(r.columnBox,{left:30,right:70,width:40});
});
test('inconsistent scrollbar layout blocks column',()=>{
 const {c}=layoutFixture();const r=inspectCanvasElement(c,{labels:[],scan:true,layout:{label:'B',offset:0,viewport:80,extent:100}});
 assert.equal(r.reason,'SCROLL_GEOMETRY_MISMATCH');
});
test('partially clipped target does not produce geometry',()=>{
 const {c}=layoutFixture();c.parentElement.__vue__.$options.propsData.columns.push({label:'Far',width:100});
 const r=inspectCanvasElement(c,{labels:[],scan:true,layout:{label:'A',offset:10,viewport:100,extent:200}});
 assert.equal(r.reason,'COLUMN_NOT_FULLY_VISIBLE');
});
test('pixel boundary mismatch blocks coordinate inference',()=>{
 const {c}=layoutFixture();c.parentElement.__vue__.$options.propsData.columns[0].children[0].width=35;
 c.parentElement.__vue__.$options.propsData.columns[0].children[1].width=35;
 const r=inspectCanvasElement(c,{labels:[],scan:true,layout:{label:'B',offset:0,viewport:100,extent:100}});
 assert.equal(r.reason,'COLUMN_BOUNDARIES_UNCONFIRMED');
});
test('right pin and hidden columns are explicitly unsupported',()=>{
 const {c}=layoutFixture();const cols=c.parentElement.__vue__.$options.propsData.columns;
 cols[1].fixed='right';
 const args={labels:[],scan:true,layout:{label:'B',offset:0,viewport:100,extent:100}};
 assert.equal(inspectCanvasElement(c,args).reason,'COLUMN_LAYOUT_UNSUPPORTED');
 delete cols[1].fixed;cols[1].hidden=true;
 assert.equal(inspectCanvasElement(c,args).reason,'COLUMN_LAYOUT_UNSUPPORTED');
});
test('equal width columns are not selected by width alone',()=>{
 const {c}=layoutFixture();const r=inspectCanvasElement(c,{labels:[],scan:true,layout:{label:'Other',offset:0,viewport:100,extent:100}});
 assert.equal(r.reason,'COLUMN_GEOMETRY_CONFIRMED');assert.deepEqual(r.columnBox,{left:70,right:99,width:29});
});
