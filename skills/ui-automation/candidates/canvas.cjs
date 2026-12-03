'use strict';

// Read bounded geometry and explicitly requested identity comparisons locally. Never return row values,
// screenshots, raw pixels, component state dumps, or automatic coordinate clicks.
function inspectCanvasElement(canvas, options) {
  const result=(status,reason,extra={})=>({status,reason,...extra});
  const r=canvas.getBoundingClientRect(), w=canvas.width,h=canvas.height;
  if(canvas.tagName!=='CANVAS'||!(r.width>0&&r.height>0)||!Number.isInteger(w)||!Number.isInteger(h)||w<2||h<2||w>8192||h>8192||w*h>12000000)
    return result('BLOCKED','CANVAS_GEOMETRY_UNSUPPORTED');
  const geom={width:Math.round(r.width),height:Math.round(r.height),scaleX:Number((w/r.width).toFixed(3)),scaleY:Number((h/r.height).toFixed(3))};
  const labels=options.labels;
  const clean=s=>typeof s==='string'?s.replace(/\s+/g,' ').trim():'';
  let columns=null,node=canvas,rendered,owner;
  if(options.rendered){
    // Read only the instance that owns this exact canvas, not arbitrary ancestors' state.
    const owners=new Set();
    for(let i=0;i<8&&node;i++,node=node.parentElement){
      const vm=node.__vue__;
      if(vm?.$refs?.canvas===canvas)owners.add(vm);
    }
    if(owners.size!==1)return result('BLOCKED','RENDERED_OWNER_NOT_UNIQUE',{geometry:geom});
    const vm=owner=[...owners][0], nums=['wrapperWidth','contentWidth','scrollX','scrollY','fixedLeftWidth','fixedRightWidth','headerHeight','rowHeight','bodyHeight'];
    if(!nums.every(k=>typeof vm[k]==='number'&&Number.isFinite(vm[k])&&vm[k]>=0)||
       vm.wrapperWidth<=0||vm.rowHeight<=0||Math.abs(vm.wrapperWidth-r.width)>2||
       !Array.isArray(vm.bodyColumns)||!vm.bodyColumns.length||vm.bodyColumns.length>1000)
      return result('BLOCKED','RENDERED_LAYOUT_UNSUPPORTED',{geometry:geom});
    const mx=vm.maxScrollWidth??0,my=vm.maxScrollHeight??0;
    if(![mx,my].every(x=>typeof x==='number'&&Number.isFinite(x)&&x>=0)||
       vm.scrollX>mx+2||vm.scrollY>my+2||Math.abs(mx-Math.max(0,vm.contentWidth-vm.wrapperWidth))>2)
      return result('BLOCKED','RENDERED_SCROLL_INCONSISTENT',{geometry:geom});
    let total=0,lf=0,rt=0;
    for(const c of vm.bodyColumns){
      if(!c||typeof c.width!=='number'||!Number.isFinite(c.width)||c.width<=0||
         !Number.isFinite(c._left)||Math.abs(c._left-total)>2||!['','left','right'].includes(c.fixed||'')||
         c.hidden===true||c.visible===false)return result('BLOCKED','RENDERED_COLUMNS_INCONSISTENT',{geometry:geom});
      total+=c.width;if(c.fixed==='left')lf+=c.width;if(c.fixed==='right')rt+=c.width;
    }
    if(Math.abs(total-vm.contentWidth)>2||Math.abs(lf-vm.fixedLeftWidth)>2||Math.abs(rt-vm.fixedRightWidth)>2||
       lf+rt>vm.wrapperWidth)return result('BLOCKED','RENDERED_COLUMNS_INCONSISTENT',{geometry:geom});
    rendered={viewport:vm.wrapperWidth,extent:vm.contentWidth,offsetX:vm.scrollX,offsetY:vm.scrollY,maxX:mx,maxY:my,
      fixedLeft:lf,fixedRight:rt,headerHeight:vm.headerHeight,rowHeight:vm.rowHeight,bodyHeight:vm.bodyHeight};
    // The board is permitted only when it is this canvas owner's actual event target.
    if(options.wheelSelector!==undefined){
      const board=vm.$refs?.operate?.$refs?.board;
      rendered.wheelOwner=!!board&&typeof board.matches==='function'&&board.matches(options.wheelSelector)&&(options.wheelElement===undefined||board===options.wheelElement);
    }
    columns=vm.bodyColumns;
  }
  node=canvas;
  // Only known column-definition properties, never table row data or arbitrary component traversal.
  for(let i=0;!columns&&i<8&&node;i++,node=node.parentElement){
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
  const facts={geometry:geom,columns:meta,...(rendered?{rendered}: {})};
  if(!options.scan)return result('READY',rendered?'RENDERED_LAYOUT_CONFIRMED':'GEOMETRY_CONFIRMED',facts);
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
  if(options.layout||options.renderedColumn!==undefined){
    const l=options.layout??{label:options.renderedColumn,viewport:rendered.viewport,extent:Math.max(rendered.extent,rendered.viewport),offset:rendered.offsetX}, tol=2;
    const fail=reason=>result('BLOCKED',reason,facts);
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
    const columnBox={left:a[0],right:b[0],width:b[0]-a[0]};
    if(options.rowIdentity!==undefined){
      const id=options.rowIdentity, failRow=(reason,extra={})=>result('BLOCKED',reason,{...facts,columnBox,...extra});
      if(!owner||!id||typeof id.label!=='string'||typeof id.key!=='string'||
         !(id.sample===true&&id.value===undefined||id.sample===undefined&&(typeof id.value==='string'||typeof id.value==='number')))
        return failRow('INVALID_ROW_IDENTITY');
      const matches=owner.bodyColumns.filter(c=>clean(c.label)===clean(id.label)&&c.key===id.key&&c.isDimension===true);
      if(matches.length!==1||owner.bodyColumns.filter(c=>c.key===id.key).length!==1)return failRow('ROW_IDENTITY_COLUMN_NOT_CONFIRMED');
      const identityCol=matches[0],target=owner.bodyColumns.filter(c=>clean(c.label)===clean(l.label));
      if(target.length!==1||typeof target[0].key!=='string'||owner.bodyColumns.filter(c=>c.key===target[0].key).length!==1||
         identityCol.customRender||target[0].customRender)return failRow('CELL_RENDER_UNSUPPORTED');
      const rows=owner.data;
      if(!Array.isArray(rows)||rows.length>1000)return failRow('ROW_SET_UNSUPPORTED');
      const scalar=v=>typeof v==='string'&&v.trim().length>0&&v.length<=256||typeof v==='number'&&Number.isFinite(v);
      const groups=new Map();
      for(let j=0;j<rows.length;j++){
        const row=rows[j];
        if(!row||typeof row!=='object'||!Object.hasOwn(row,id.key))continue;
        const value=row[id.key];
        if(!scalar(value))continue;
        const ids=groups.get(value)??[];ids.push(j);groups.set(value,ids);
      }
      const box=j=>({top:rendered.headerHeight+j*rendered.rowHeight-rendered.offsetY,bottom:rendered.headerHeight+(j+1)*rendered.rowHeight-rendered.offsetY});
      const full=j=>{const b=box(j);return b.top>=rendered.headerHeight&&b.bottom<=rendered.headerHeight+rendered.bodyHeight&&b.bottom<=r.height;};
      // Sample mode is read-only engineering exploration: a deterministic unique
      // visible group, not an independent business expectation or an action target.
      let expected=id.value;
      if(id.sample===true){
        const candidates=[...groups].filter(([,ids])=>ids.length===1&&full(ids[0])).map(([value])=>value);
        candidates.sort((x,y)=>String(x).localeCompare(String(y))||String(typeof x).localeCompare(typeof y));
        if(!candidates.length)return failRow('UNIQUE_VISIBLE_SAMPLE_UNAVAILABLE');
        expected=candidates[0];
      }
      if(!scalar(expected))return failRow('INVALID_ROW_IDENTITY');
      const indexes=groups.get(expected)??[];
      const rowMatch={count:indexes.length,mode:id.sample===true?'local_sample':'explicit'};
      if(indexes.length!==1)return failRow('ROW_NOT_UNIQUE',{rowMatch});
      const j=indexes[0];
      if(!full(j))return failRow('ROW_NOT_FULLY_VISIBLE',{rowMatch});
      const rowBox=box(j);
      const identityRender=owner.bodyCellInfo?.[j]?.[id.key],targetRender=owner.bodyCellInfo?.[j]?.[target[0].key];
      if(!Array.isArray(identityRender)||!identityRender.length||!Array.isArray(targetRender)||!targetRender.length)
        return failRow('ROW_RENDER_UNCONFIRMED',{rowMatch});
      // Pixel scan corroborates each horizontal edge. A merged/clipped or
      // unsupported row must not be treated as a verified cell rectangle.
      const edges=[rowBox.top,rowBox.bottom].map(y=>ys.filter(v=>Math.abs(v-y)<=2));
      if(edges.some(edge=>edge.length!==1))return failRow('ROW_BOUNDARIES_UNCONFIRMED',{rowMatch,rowBox});
      const cellBox={left:columnBox.left,right:columnBox.right,top:rowBox.top,bottom:rowBox.bottom};
      if(options.linkTarget){
        if(id.sample===true)return failRow('EXPLICIT_ROW_REQUIRED');
        const operate=owner.$refs?.operate,board=operate?.$refs?.board;
        if(!board||board!==options.wheelElement||!rendered.wheelOwner)return failRow('LINK_BOARD_UNCONFIRMED',{rowMatch});
        const padding=owner.style?.padding;
        if(typeof padding!=='number'||!Number.isFinite(padding)||padding<0)return failRow('LINK_LAYOUT_UNSUPPORTED',{rowMatch});
        const delegated=options.delegatedHandler!==undefined;
        const eventHandler=owner.$listeners?.['cell-click'];
        const hasListener=typeof eventHandler==='function'||Array.isArray(eventHandler)&&eventHandler.length>0&&eventHandler.every(f=>typeof f==='function');
        if(delegated&&(target[0].$fun!==options.delegatedHandler||!hasListener||
           Object.hasOwn(rows[j],target[0].key+'Mask')))return failRow('DELEGATED_CLICK_UNCONFIRMED',{rowMatch,linkFacts:{
             handlerMatches:target[0].$fun===options.delegatedHandler,hasListener,masked:Object.hasOwn(rows[j],target[0].key+'Mask')}});
        const links=targetRender.filter(v=>v?.style?.cursor==='pointer'&&
          (delegated?!v.on?.click&&!v.on?.['click.stop']:typeof v?.on?.click==='function'&&!v.on['click.stop']));
        if(links.length!==1)return failRow('LINK_NOT_UNIQUE_OR_DISABLED',{rowMatch,linkFacts:{
          nodes:targetRender.length,pointer:targetRender.filter(v=>v?.style?.cursor==='pointer').length,
          disabled:targetRender.filter(v=>v?.style?.cursor==='not-allowed').length,
          click:targetRender.filter(v=>typeof v?.on?.click==='function').length,
          clickStop:targetRender.filter(v=>typeof v?.on?.['click.stop']==='function').length,
          columnPointer:target[0].cellStyle?.cursor==='pointer'
        }});
        const link=links[0];
        if(![link.x,link.y,link.width,link.height].every(Number.isFinite)||link.width<=2||link.height<=2)
          return failRow('LINK_GEOMETRY_UNSUPPORTED',{rowMatch});
        const x=start+padding+link.x+link.width/2,y=rowBox.top+link.y+link.height/2;
        if(x<=cellBox.left+2||x>=cellBox.right-2||y<=cellBox.top+2||y>=cellBox.bottom-2)
          return failRow('LINK_OUTSIDE_CELL',{rowMatch});
        const px=r.left+x,py=r.top+y,br=board.getBoundingClientRect();
        const hitElement=document.elementFromPoint(px,py);
        // The known empty slot layout can receive the pointer and bubble it to
        // the board. Never accept arbitrary descendants or custom controls.
        const passiveSlot=hitElement?.parentElement===board&&hitElement.tagName==='DIV'&&
          hitElement.classList.contains('kt-canvas-table-slot-wrap')&&hitElement.childElementCount===0&&
          Array.from(hitElement.childNodes).every(n=>n.nodeType===8||n.nodeType===3&&!n.textContent.trim())&&
          !hitElement.hasAttribute('role')&&!hitElement.hasAttribute('tabindex')&&!hitElement.isContentEditable&&!hitElement.onclick;

        if(Math.abs(br.left-r.left)>2||Math.abs(br.top-r.top)>2||
           px<0||py<0||px>=innerWidth||py>=innerHeight||(hitElement!==board&&!passiveSlot))
          return failRow('LINK_OCCLUDED',{rowMatch,linkFacts:{
            originAligned:Math.abs(br.left-r.left)<=2&&Math.abs(br.top-r.top)<=2,
            inViewport:px>=0&&py>=0&&px<innerWidth&&py<innerHeight,
            hitBoard:hitElement===board,hitCanvas:hitElement===canvas,withinBoard:!!hitElement&&board.contains(hitElement),passiveSlot:!!passiveSlot
          }});
        if(options.hovered){
          const hit=operate.currentCellInfo;
          if(!hit||hit.box!=='body'||hit.index!==j||hit.row!==rows[j]||hit.col!==target[0]||
             hit.target?.style?.cursor!=='pointer'||(delegated?
               hit.col.$fun!==options.delegatedHandler||!!hit.target?.on?.click||!!hit.target?.on?.['click.stop']||
               Math.abs(hit.target.x-(start+padding+link.x))>0.5||Math.abs(hit.target.y-(rowBox.top+link.y))>0.5||
               hit.target.width!==link.width||hit.target.height!==link.height||
               !Number.isFinite(hit.target.x)||!Number.isFinite(hit.target.y)
               :hit.target?.on?.click!==link.on.click))
            return failRow('LINK_HOVER_IDENTITY_MISMATCH',{rowMatch});
        }
        return result('READY','LINK_TARGET_CONFIRMED',{...facts,columnBox,rowMatch,rowBox,cellBox,point:{x:px,y:py}});
      }
      return result('READY','CELL_GEOMETRY_CONFIRMED',{...facts,columnBox,rowMatch,rowBox,cellBox});
    }
    return result('READY','COLUMN_GEOMETRY_CONFIRMED',{...facts,columnBox});
  }
  // These are pixel-derived candidates, not proof of rows, columns, or link targets.
  return result('READY','GRID_CANDIDATES_MEASURED',{...facts,grid:{verticalCount:xs.length,horizontalCount:ys.length,vertical:xs.slice(0,128),horizontal:ys.slice(0,128),truncated:xs.length>128||ys.length>128}});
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
    if(!['inspect','scroll','column','rendered'].includes(op))return done('BLOCKED','INVALID_CANVAS_OPERATION');
    const scrollSpec=plan.scroll;
    if(plan.rowIdentity!==undefined&&(op!=='rendered'||scrollSpec!==undefined))return done('BLOCKED','INVALID_ROW_IDENTITY');
    if(plan.click?.delegatedHandler!==undefined&&(!str(plan.click.delegatedHandler)||!/^[A-Za-z_$][A-Za-z0-9_$]{0,79}$/.test(plan.click.delegatedHandler)))return done('BLOCKED','INVALID_CELL_CLICK_PLAN');
    if(plan.click!==undefined&&(op!=='rendered'||scrollSpec!==undefined||!plan.rowIdentity||plan.rowIdentity.sample!==undefined||
       !str(plan.wheelSelector)||!Array.isArray(plan.click?.expected)||!plan.click.expected.length||plan.click.expected.length>12||
       !plan.click.expected.every(m=>m&&str(m.selector)&&(m.text===undefined||str(m.text))&&
       (m.value===undefined||typeof m.value==='string'&&m.value.length<=300)&&!(m.text!==undefined&&m.value!==undefined))))
       return done('BLOCKED','INVALID_CELL_CLICK_PLAN');
    if(op==='rendered'){
      if(scrollSpec!==undefined){
        if(!str(plan.wheelSelector)||plan.scan||plan.column!==undefined||
           !['x','y'].includes(scrollSpec?.axis)||!Number.isInteger(scrollSpec.delta)||scrollSpec.delta===0||Math.abs(scrollSpec.delta)>4000)
          return done('BLOCKED','INVALID_RENDERED_SCROLL');
        const board=host.locator(plan.wheelSelector).filter({visible:true});
        if(await board.count()!==1)return done('BLOCKED','WHEEL_BOARD_NOT_UNIQUE');
        const handle=await board.elementHandle({timeout:1500});
        if(!handle)return done('BLOCKED','WHEEL_BOARD_NOT_UNIQUE');
        let actions=0;
        try{
          const read=()=>canvas.evaluate(inspectCanvasElement,{labels:[],scan:false,rendered:true,wheelSelector:plan.wheelSelector,wheelElement:handle},{timeout:3000});
          const before=await read();
          if(before.status!=='READY'||!before.rendered.wheelOwner)return done('BLOCKED','WHEEL_OWNER_UNCONFIRMED');
          const a=before.rendered, horizontal=scrollSpec.axis==='x', key=horizontal?'offsetX':'offsetY',other=horizontal?'offsetY':'offsetX',max=horizontal?a.maxX:a.maxY;
          const target=Math.min(max,Math.max(0,a[key]+scrollSpec.delta)),delta=target-a[key];
          if(Math.abs(delta)<1)return done('READY','SCROLL_AT_EDGE',{actions:0,rendered:a});
          await handle.hover({timeout:1500});
          if(!await state())return done('BLOCKED','BINDING_OR_PAGE_CHANGED');
          const current=await read();
          const stable=(v)=>v?.wheelOwner&&['viewport','extent','maxX','maxY','fixedLeft','fixedRight','headerHeight','rowHeight','bodyHeight',other].every(k=>v[k]===a[k]);
          if(current.status!=='READY'||!stable(current.rendered)||current.rendered[key]!==a[key])return done('BLOCKED','SCROLL_STATE_CHANGED');
          actions=1;
          await page.mouse.wheel(horizontal?delta:0,horizontal?0:delta);
          const end=Date.now()+3000;
          while(Date.now()<end){
            if(!await state())return done('BLOCKED','BINDING_OR_PAGE_CHANGED',{actions});
            const after=await read();
            if(after.status!=='READY'||!stable(after.rendered))return done('BLOCKED','SCROLL_STATE_CHANGED',{actions});
            if(Math.abs(after.rendered[key]-target)<=1)return done('READY','SCROLL_CONFIRMED',{actions,delta:after.rendered[key]-a[key],rendered:after.rendered});
            await new Promise(r=>setTimeout(r,75));
          }
          return done('BLOCKED','SCROLL_NOT_CONFIRMED',{actions});
        }catch{return done('BLOCKED','RENDERED_SCROLL_ERROR',{actions});}
        finally{await handle.dispose().catch(()=>{});}
      }
      if(plan.column!==undefined&&(!str(plan.column)||!plan.scan))return done('BLOCKED','INVALID_COLUMN_PLAN');
      if(plan.rowIdentity!==undefined){
        const id=plan.rowIdentity;
        if(!plan.scan||!str(plan.column)||!id||typeof id!=='object'||!str(id.label)||!str(id.key)||
           !/^[A-Za-z_$][A-Za-z0-9_$]{0,79}$/.test(id.key)||['__proto__','constructor','prototype'].includes(id.key)||
           !(id.sample===true&&id.value===undefined||id.sample===undefined&&(typeof id.value==='string'&&id.value.length>0&&id.value.length<=256||typeof id.value==='number'&&Number.isFinite(id.value))))
          return done('BLOCKED','INVALID_ROW_IDENTITY');
      }
      if(plan.wheelSelector!==undefined&&!str(plan.wheelSelector))return done('BLOCKED','INVALID_SCROLL_SPEC');
      if(plan.click!==undefined){
        const board=host.locator(plan.wheelSelector).filter({visible:true});
        if(await board.count()!==1)return done('BLOCKED','LINK_BOARD_NOT_UNIQUE');
        const handle=await board.elementHandle({timeout:1500});
        if(!handle)return done('BLOCKED','LINK_BOARD_NOT_UNIQUE');
        let actions=0;
        const expected=async()=>{
          for(const m of plan.click.expected){
            let l=page.locator(m.selector).filter({visible:true});if(m.text!==undefined)l=l.filter({hasText:exact(m.text)});
            if(await l.count()!==1||m.value!==undefined&&await l.inputValue({timeout:1000})!==m.value)return false;
          }
          return true;
        };
        const read=hovered=>canvas.evaluate(inspectCanvasElement,{labels:plan.labels,scan:true,rendered:true,renderedColumn:plan.column,
          wheelSelector:plan.wheelSelector,wheelElement:handle,rowIdentity:plan.rowIdentity,linkTarget:true,hovered,delegatedHandler:plan.click.delegatedHandler},{timeout:5000});
        try{
          if(await expected())return done('BLOCKED','CLICK_DESTINATION_ALREADY_PRESENT',{actions});
          const first=await read(false);
          if(first.status!=='READY')return done('BLOCKED',first.reason,{actions,...(first.linkFacts?{linkFacts:first.linkFacts}:{})});
          await page.mouse.move(first.point.x,first.point.y);
          if(!await state())return done('BLOCKED','BINDING_OR_PAGE_CHANGED',{actions});
          const after=await read(true);
          if(after.status!=='READY')return done('BLOCKED',after.reason,{actions});
          if(JSON.stringify(first.cellBox)!==JSON.stringify(after.cellBox)||JSON.stringify(first.point)!==JSON.stringify(after.point))
            return done('BLOCKED','LINK_STATE_CHANGED',{actions});
          actions=1;
          await page.mouse.click(after.point.x,after.point.y);
          const end=Date.now()+8000;
          while(Date.now()<end){
            if(page.isClosed()||!await checkBinding())return done('BLOCKED','BINDING_CHANGED_AFTER_ACTION',{actions});
            if(await expected())return done('READY','CELL_CLICK_DESTINATION_CONFIRMED',{actions});
            await new Promise(r=>setTimeout(r,75));
          }
          return done('BLOCKED','CLICK_DESTINATION_NOT_CONFIRMED',{actions});
        }catch{return done('BLOCKED','CELL_CLICK_STATE_ERROR',{actions});}
        finally{await handle.dispose().catch(()=>{});}
      }
      const r=await canvas.evaluate(inspectCanvasElement,{labels:plan.labels,scan:plan.scan,rendered:true,renderedColumn:plan.column,wheelSelector:plan.wheelSelector,rowIdentity:plan.rowIdentity},{timeout:5000});
      if(!await state())return done('BLOCKED','BINDING_OR_PAGE_CHANGED');
      return {...r,elapsed_ms:Date.now()-started};
    }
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
