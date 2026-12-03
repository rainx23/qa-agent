'use strict';

// Read only table geometry and explicitly requested column metadata. No row values,
// screenshots, raw pixels, component state dumps, or automatic coordinate clicks.
function inspectCanvasElement(canvas, options) {
  const result=(status,reason,extra={})=>({status,reason,...extra});
  const r=canvas.getBoundingClientRect(), w=canvas.width,h=canvas.height;
  if(canvas.tagName!=='CANVAS'||!(r.width>0&&r.height>0)||!Number.isInteger(w)||!Number.isInteger(h)||w<2||h<2||w>8192||h>8192||w*h>12000000)
    return result('BLOCKED','CANVAS_GEOMETRY_UNSUPPORTED');
  const geom={width:Math.round(r.width),height:Math.round(r.height),scaleX:Number((w/r.width).toFixed(3)),scaleY:Number((h/r.height).toFixed(3))};
  const labels=options.labels;
  const clean=s=>typeof s==='string'?s.replace(/\s+/g,' ').trim():'';
  let columns=null,node=canvas;
  // Only known column-definition properties, never table row data or arbitrary component traversal.
  for(let i=0;i<8&&node;i++,node=node.parentElement){
    const pd=node.__vue__?.$options?.propsData;
    const candidate=pd?.columns??pd?.column;
    if(Array.isArray(candidate)){columns=candidate;break;}
  }
  let leaves=[],seen=new Set(),invalid=false;
  const walk=(list,depth)=>{
    if(depth>8||!Array.isArray(list)){invalid=true;return;}
    for(const c of list){
      if(!c||typeof c!=='object'||seen.has(c)||seen.size>=1000){invalid=true;return;}
      seen.add(c);
      if(Array.isArray(c.children)&&c.children.length)walk(c.children,depth+1);
      else leaves.push({label:clean(c.label),width:typeof c.width==='number'&&Number.isFinite(c.width)&&c.width>0?c.width:null,fixed:c.fixed||'',hidden:c.hidden===true||c.visible===false});
      if(invalid)return;
    }
  };
  if(columns)walk(columns,0);
  if(invalid)return result('BLOCKED','COLUMN_METADATA_UNSUPPORTED',{geometry:geom});
  const meta={available:!!columns,leafCount:leaves.length,matches:labels.map(label=>{
    const matches=leaves.filter(c=>c.label===clean(label));return {count:matches.length,width:matches.length===1?matches[0].width:null};
  })};
  if(!options.scan)return result('READY','GEOMETRY_CONFIRMED',{geometry:geom,columns:meta});
  let data;
  try {const ctx=canvas.getContext('2d');if(!ctx)return result('BLOCKED','CONTEXT_UNAVAILABLE',{geometry:geom,columns:meta});data=ctx.getImageData(0,0,w,h).data;}
  catch{return result('BLOCKED','PIXEL_SCAN_UNAVAILABLE',{geometry:geom,columns:meta});}
  if(!data||data.length!==w*h*4)return result('BLOCKED','INVALID_PIXEL_BUFFER',{geometry:geom,columns:meta});
  const lum=(x,y)=>{const i=(y*w+x)*4;return data[i+3]>=200?(data[i]*.299+data[i+1]*.587+data[i+2]*.114):null;};
  const samples=[];
  for(let y=0;y<h;y+=Math.max(1,Math.floor(h/32)))for(let x=0;x<w;x+=Math.max(1,Math.floor(w/32))){
    const v=lum(x,y);if(v!==null)samples.push(v);
  }
  if(!samples.length)return result('BLOCKED','EMPTY_PIXEL_BUFFER',{geometry:geom,columns:meta});
  samples.sort((a,b)=>a-b);const background=samples[Math.floor(samples.length/2)];
  const scan=(length,perp,isX)=>{
    const positions=[];const step=Math.max(1,Math.floor(perp/64));
    for(let i=0;i<length;i++){
      let dark=0,n=0;
      for(let j=0;j<perp;j+=step){
        const v=isX?lum(i,j):lum(j,i);if(v===null)continue;n++;if(v<=background-12)dark++;
      }
      if(n>=Math.min(4,perp)&&dark/n>=.65)positions.push(i);
    }
    const groups=[];
    for(const v of positions){const last=groups.at(-1);if(last&&v===last[1]+1)last[1]=v;else groups.push([v,v]);}
    return groups.map(([a,b])=>Math.round(((a+b)/2)*(isX?r.width/w:r.height/h)));
  };
  const xs=scan(w,h,true),ys=scan(h,w,false);
  // Strict opt-in layout: full-width ordered metadata, left-pinned prefix only,
  // explicit measured horizontal scrollbar and agreement with both grid edges.
  // Never infer a row identity, link, or click target from this receipt.
  if(options.layout){
    const l=options.layout, tol=2;
    const fail=reason=>result('BLOCKED',reason,{geometry:geom,columns:meta});
    if(!l||typeof l.label!=='string'||![l.viewport,l.extent,l.offset].every(Number.isFinite)||l.viewport<=0||l.extent<l.viewport)return fail('SCROLL_GEOMETRY_MISMATCH');
    if(!columns||!leaves.length||leaves.some(c=>c.width===null||c.hidden||!['','left'].includes(c.fixed)))return fail('COLUMN_LAYOUT_UNSUPPORTED');
    const hit=leaves.map((c,i)=>c.label===clean(l.label)?i:-1).filter(i=>i>=0);
    if(hit.length!==1)return fail('COLUMN_NOT_UNIQUE');
    let fixedWidth=0,normalSeen=false;
    for(const c of leaves){
      if(c.fixed==='left'){if(normalSeen)return fail('COLUMN_LAYOUT_UNSUPPORTED');fixedWidth+=c.width;}
      else normalSeen=true;
    }
    const total=leaves.reduce((n,c)=>n+c.width,0);
    if(Math.abs(l.viewport-r.width)>tol||Math.abs(l.extent-Math.max(total,l.viewport))>tol||l.offset<0||l.offset>Math.max(0,l.extent-l.viewport)+tol)return fail('SCROLL_GEOMETRY_MISMATCH');
    const i=hit[0],c=leaves[i],start=leaves.slice(0,i).reduce((n,x)=>n+x.width,0)-(c.fixed==='left'?0:l.offset),end=start+c.width;
    if(start<(c.fixed==='left'?0:fixedWidth)-tol||end>r.width+tol)return fail('COLUMN_NOT_FULLY_VISIBLE');
    const near=n=>xs.filter(x=>Math.abs(x-n)<=tol);
    const a=near(start),b=near(end);
    if(a.length!==1||b.length!==1||a[0]>=b[0]||xs.some(x=>x>a[0]+tol&&x<b[0]-tol))return fail('COLUMN_BOUNDARIES_UNCONFIRMED');
    return result('READY','COLUMN_GEOMETRY_CONFIRMED',{geometry:geom,columns:meta,columnBox:{left:a[0],right:b[0],width:b[0]-a[0]}});
  }
  // These are pixel-derived candidates, not proof of rows, columns, or link targets.
  return result('READY','GRID_CANDIDATES_MEASURED',{geometry:geom,columns:meta,grid:{verticalCount:xs.length,horizontalCount:ys.length,vertical:xs.slice(0,128),horizontal:ys.slice(0,128),truncated:xs.length>128||ys.length>128}});
}

async function inspectCanvas(page,plan,checkBinding){
  const started=Date.now();
  const done=(status,reason,extra={})=>({status,reason,elapsed_ms:Date.now()-started,...extra});
  const str=s=>typeof s==='string'&&s.trim().length>0&&s.length<=300;
  const exact=s=>new RegExp('^\\s*'+s.trim().split(/\s+/).map(t=>t.replace(/[.*+?^\x24{}()|[\]\\]/g,'\\$&')).join('\\s+')+'\\s*$');
  try{
    if(!page||typeof checkBinding!=='function'||!plan||!str(plan.scope)||!str(plan.canvas)||!Array.isArray(plan.pageMarkers)||!plan.pageMarkers.length||plan.pageMarkers.length>12||!plan.pageMarkers.every(m=>m&&str(m.selector)&&(m.text===undefined||str(m.text)))||!Array.isArray(plan.labels)||plan.labels.length>12||!plan.labels.every(str)||typeof plan.scan!=='boolean')
      return done('BLOCKED','INVALID_CANVAS_PLAN');
    const state=async()=>{
      if(page.isClosed()||!await checkBinding())return false;
      for(const m of plan.pageMarkers){
        let l=page.locator(m.selector).filter({visible:true});if(m.text!==undefined)l=l.filter({hasText:exact(m.text)});
        if(await l.count()!==1)return false;
      }
      return true;
    };
    if(!await state())return done('BLOCKED','BINDING_OR_PAGE_CHANGED');
    const host=page.locator(plan.scope).filter({visible:true});
    if(await host.count()!==1)return done('BLOCKED','TABLE_SCOPE_NOT_UNIQUE');
    const canvas=host.locator(plan.canvas).filter({visible:true});
    if(await canvas.count()!==1)return done('BLOCKED','CANVAS_NOT_UNIQUE');
    const op=plan.op??'inspect';
    if(!['inspect','scroll','column'].includes(op))return done('BLOCKED','INVALID_CANVAS_OPERATION');
    const scrollSpec=plan.scroll;
    const scrollRead=async l=>l.evaluate(e=>({
      x:e.scrollLeft,y:e.scrollTop,width:e.clientWidth,height:e.clientHeight,
      extentX:e.scrollWidth,extentY:e.scrollHeight,
      rtl:getComputedStyle(e).direction==='rtl',
      allowedX:['auto','scroll'].includes(getComputedStyle(e).overflowX),
      allowedY:['auto','scroll'].includes(getComputedStyle(e).overflowY)
    }),undefined,{timeout:3000});
    let scroll, before;
    if(op!=='inspect'){
      if(!scrollSpec||!str(scrollSpec.selector))return done('BLOCKED','INVALID_SCROLL_SPEC');
      scroll=host.locator(scrollSpec.selector).filter({visible:true});
      if(await scroll.count()!==1)return done('BLOCKED','SCROLL_CONTAINER_NOT_UNIQUE');
      before=await scrollRead(scroll);
      if(before.rtl||!Number.isFinite(before.x)||!Number.isFinite(before.y))return done('BLOCKED','SCROLL_LAYOUT_UNSUPPORTED');
    }
    if(op==='scroll'){
      const axis=scrollSpec.axis,delta=scrollSpec.delta;
      if(!['x','y'].includes(axis)||!Number.isInteger(delta)||delta===0||Math.abs(delta)>4000)return done('BLOCKED','INVALID_SCROLL_DELTA');
      const horizontal=axis==='x',pos=horizontal?before.x:before.y,max=Math.max(0,horizontal?before.extentX-before.width:before.extentY-before.height);
      if(!(horizontal?before.allowedX:before.allowedY))return done('BLOCKED','SCROLL_CONTAINER_UNSUPPORTED');
      const target=Math.min(max,Math.max(0,pos+delta));
      if(Math.abs(target-pos)<1)return done('READY','SCROLL_AT_EDGE',{actions:0});
      if(!await state())return done('BLOCKED','BINDING_OR_PAGE_CHANGED');
      // Native scrolling on the explicitly identified transient scroll container only.
      await scroll.evaluate((e,a)=>e.scrollTo({left:a.axis==='x'?a.target:e.scrollLeft,top:a.axis==='y'?a.target:e.scrollTop,behavior:'instant'}),{axis,target},{timeout:3000});
      const end=Date.now()+3000;
      while(Date.now()<end){
        if(!await state())return done('BLOCKED','BINDING_OR_PAGE_CHANGED',{actions:1});
        const after=await scrollRead(scroll),actual=horizontal?after.x:after.y;
        if(Math.abs(actual-target)<=1)return done('READY','SCROLL_CONFIRMED',{actions:1,delta:Math.round(actual-pos),atEdge:actual<=1||actual>=max-1});
        await new Promise(r=>setTimeout(r,75));
      }
      return done('BLOCKED','SCROLL_NOT_CONFIRMED',{actions:1});
    }
    let layout;
    if(op==='column'){
      if(!str(plan.column)||!plan.scan)return done('BLOCKED','INVALID_COLUMN_PLAN');
      if(!before.allowedX)return done('BLOCKED','SCROLL_CONTAINER_UNSUPPORTED');
      layout={label:plan.column,offset:before.x,viewport:before.width,extent:before.extentX};
    }
    const r=await canvas.evaluate(inspectCanvasElement,{labels:plan.labels,scan:plan.scan,layout},{timeout:5000});
    if(op==='column'){
      const after=await scrollRead(scroll);
      if(after.x!==before.x||after.y!==before.y||after.width!==before.width||after.extentX!==before.extentX)return done('BLOCKED','SCROLL_STATE_CHANGED');
    }
    if(!await state())return done('BLOCKED','BINDING_OR_PAGE_CHANGED');
    return {...r,elapsed_ms:Date.now()-started};
  }catch{return done('BLOCKED','CANVAS_STATE_ERROR');}
}
module.exports={inspectCanvas,inspectCanvasElement};
