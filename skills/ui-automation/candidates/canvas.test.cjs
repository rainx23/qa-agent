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

function renderedFixture(){
 const {c}=layoutFixture();
 const vm={$refs:{canvas:c},wrapperWidth:100,contentWidth:100,scrollX:0,scrollY:0,maxScrollWidth:null,maxScrollHeight:0,fixedLeftWidth:0,fixedRightWidth:0,headerHeight:20,rowHeight:20,bodyHeight:40,
   bodyColumns:[{label:'A',width:30,_left:0},{label:'B',width:40,_left:30},{label:'Other',width:30,_left:70}]};
 Object.defineProperty(vm,'data',{get(){throw Error('MUST_NOT_READ_ROWS')}});
 c.parentElement.__vue__=vm;
 return {c,vm};
}
test('rendered layout reads only exact owning canvas and computed widths',()=>{
 const {c}=renderedFixture();
 const r=inspectCanvasElement(c,{labels:['B'],scan:false,rendered:true});
 assert.equal(r.reason,'RENDERED_LAYOUT_CONFIRMED');
 assert.deepEqual(r.columns.matches,[{count:1,width:40}]);
 assert.equal(r.rendered.rowHeight,20);
 assert.ok(!JSON.stringify(r).includes('MUST_NOT_READ_ROWS'));
});
test('rendered column corroborates actual computed interval with pixel edges',()=>{
 const {c}=renderedFixture();
 const r=inspectCanvasElement(c,{labels:['B'],scan:true,rendered:true,renderedColumn:'B'});
 assert.equal(r.reason,'COLUMN_GEOMETRY_CONFIRMED');
 assert.deepEqual(r.columnBox,{left:30,right:70,width:40});
});
test('rendered refuses unrelated owner and inconsistent computed positions',()=>{
 const {c,vm}=renderedFixture();vm.$refs.canvas={};
 assert.equal(inspectCanvasElement(c,{labels:[],scan:false,rendered:true}).reason,'RENDERED_OWNER_NOT_UNIQUE');
 vm.$refs.canvas=c;vm.bodyColumns[1]._left=35;
 assert.equal(inspectCanvasElement(c,{labels:[],scan:false,rendered:true}).reason,'RENDERED_COLUMNS_INCONSISTENT');
});
test('rendered exposes no unknown labels and validates actual wheel board',()=>{
 const {c,vm}=renderedFixture();vm.$refs.operate={$refs:{board:{matches:s=>s==='#board'}}};
 const r=inspectCanvasElement(c,{labels:[],scan:false,rendered:true,wheelSelector:'#board'});
 assert.equal(r.rendered.wheelOwner,true);assert.deepEqual(r.columns.matches,[]);
 assert.ok(!JSON.stringify(r).includes('Other'));
});


function rowFixture(){
 const {c,d}=layoutFixture();
 const vm={$refs:{canvas:c},wrapperWidth:100,contentWidth:100,scrollX:0,scrollY:0,maxScrollWidth:null,maxScrollHeight:null,fixedLeftWidth:0,fixedRightWidth:0,headerHeight:20,rowHeight:20,bodyHeight:40,
  bodyColumns:[{label:'Group',key:'group',isDimension:true,width:30,_left:0},{label:'Metric',key:'metric',width:40,_left:30},{label:'Other',key:'other',width:30,_left:70}],
  data:[{group:'G2',metric:'PRIVATE_CANARY'},{group:'G1',metric:'PRIVATE_CANARY'}],
  bodyCellInfo:[{group:[{}],metric:[{}]},{group:[{}],metric:[{}]}]};
 c.parentElement.__vue__=vm;return {c,vm};
}
const rowPlan={labels:[],scan:true,rendered:true,renderedColumn:'Metric',rowIdentity:{label:'Group',key:'group',value:'G2'}};
test('explicit unique group yields cell rectangle without outputting row values',()=>{
 const {c}=rowFixture();const r=inspectCanvasElement(c,rowPlan);
 assert.equal(r.reason,'CELL_GEOMETRY_CONFIRMED');assert.deepEqual(r.cellBox,{left:30,right:70,top:20,bottom:40});
 assert.deepEqual(r.rowMatch,{count:1,mode:'explicit'});assert.ok(!JSON.stringify(r).includes('PRIVATE_CANARY'));assert.ok(!JSON.stringify(r).includes('G2'));
});
test('duplicate and absent groups do not produce cell coordinates',()=>{
 const {c,vm}=rowFixture();vm.data[1].group='G2';
 assert.equal(inspectCanvasElement(c,rowPlan).reason,'ROW_NOT_UNIQUE');
 assert.equal(inspectCanvasElement(c,{...rowPlan,rowIdentity:{...rowPlan.rowIdentity,value:'Absent'}}).rowMatch.count,0);
});
test('row geometry refuses partially visible rows and missing render cache',()=>{
 const {c,vm}=rowFixture();vm.maxScrollHeight=20;vm.scrollY=10;
 assert.equal(inspectCanvasElement(c,rowPlan).reason,'ROW_NOT_FULLY_VISIBLE');
 vm.scrollY=0;vm.bodyCellInfo[0].metric=[];
 assert.equal(inspectCanvasElement(c,rowPlan).reason,'ROW_RENDER_UNCONFIRMED');
});
test('local sample picks unique visible group without exporting a group value',()=>{
 const {c}=rowFixture();
 const r=inspectCanvasElement(c,{...rowPlan,rowIdentity:{label:'Group',key:'group',sample:true}});
 assert.equal(r.reason,'CELL_GEOMETRY_CONFIRMED');assert.deepEqual(r.rowMatch,{count:1,mode:'local_sample'});assert.equal(r.cellBox.top,40);assert.ok(!JSON.stringify(r).includes('G1'));
});
test('non-dimension column is not used to read row data',()=>{
 const {c,vm}=rowFixture();vm.bodyColumns[0].isDimension=false;
 Object.defineProperty(vm,'data',{get(){throw Error('MUST_NOT_READ_ROWS')}});
 assert.equal(inspectCanvasElement(c,rowPlan).reason,'ROW_IDENTITY_COLUMN_NOT_CONFIRMED');
});


test('column group observes exact configured children and actual adjacency without row data',()=>{
 const {c,vm}=renderedFixture();vm.bodyColumns[0].key='parent';vm.bodyColumns[0].collapseCols=['child','hidden'];vm.bodyColumns[1].key='child';vm.bodyColumns[2].key='other';
 const opts={labels:['A','B'],scan:false,rendered:true,columnGroup:{parent:'A',visibleChildren:['B'],configuredCount:2}};
 let r=inspectCanvasElement(c,opts);assert.equal(r.reason,'COLUMN_GROUP_OBSERVED');assert.equal(r.group.membership,true);assert.equal(r.group.adjacent,true);assert.deepEqual(r.group.childIndices,[1]);assert.ok(!JSON.stringify(r).includes('hidden'));
 vm.bodyColumns[0].collapseCols=['other','hidden'];r=inspectCanvasElement(c,opts);assert.equal(r.group.membership,false);assert.equal(r.group.adjacent,false);
 vm.bodyColumns[0].collapseCols=['other','hidden'];r=inspectCanvasElement(c,{...opts,columnGroup:{parent:'A',visibleChildren:['Other'],configuredCount:2}});assert.equal(r.group.membership,true);assert.equal(r.group.adjacent,false);
});
