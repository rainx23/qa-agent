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
  if(options.capabilityProbe===true){
    if(!owner||options.scan)return result('BLOCKED','INVALID_CAPABILITY_PROBE');
    return result('READY','TABLE_CAPABILITIES_OBSERVED',{...facts,capabilities:{
      selectionColumns:owner.bodyColumns.filter(c=>c.type==='selection').length,
      requestedTooltipColumns:labels.map(label=>owner.bodyColumns.filter(c=>clean(c.label)===clean(label)&&!!c.tooltip).length)
    }});
  }
  if(options.cellCondition!==undefined){
    const t=options.cellCondition,fail=(reason,extra={})=>result('BLOCKED',reason,extra);
    if(!owner||options.scan||!rendered.wheelOwner)return fail('CELL_CONDITION_BOARD_UNCONFIRMED');
    const cols=owner.bodyColumns.filter(c=>clean(c.label)===clean(t.label)&&c.key===t.key);
    if(cols.length!==1||owner.bodyColumns.filter(c=>c.key===t.key).length!==1)return fail('CELL_CONDITION_COLUMN_NOT_UNIQUE');
    const c=cols[0],op=owner.$refs?.operate,board=op?.$refs?.board,rows=owner.data,padding=owner.style?.padding;
    if(c.customRender||!Array.isArray(rows)||rows.length>1000||!Number.isFinite(padding)||padding<0||board!==options.wheelElement)return fail('CELL_CONDITION_LAYOUT_UNSUPPORTED');
    const x=c._left-(c.fixed==='left'?0:c.fixed==='right'?rendered.maxX:rendered.offsetX),
      min=c.fixed==='left'?0:c.fixed==='right'?rendered.viewport-rendered.fixedRight:rendered.fixedLeft,
      max=c.fixed==='left'?rendered.fixedLeft:c.fixed==='right'?rendered.viewport:rendered.viewport-rendered.fixedRight;
    if(x<min-0.5||x+c.width>max+0.5)return fail('CELL_CONDITION_COLUMN_CLIPPED');
    const br=board.getBoundingClientRect();
    if(Math.abs(br.left-r.left)>2||Math.abs(br.top-r.top)>2||Math.abs(br.width-r.width)>2)return fail('CELL_CONDITION_BOARD_UNCONFIRMED');
    const matches=v=>{
      if(t.predicate==='null')return v===null;
      if(t.predicate==='empty')return v==='';
      if(typeof v!=='number'&&typeof v!=='string'||typeof v==='string'&&!v.trim())return false;
      if(t.predicate==='invalid')return typeof v==='string'&&!Number.isFinite(Number(v));
      return Number.isFinite(Number(v))&&(t.predicate==='zero'?Number(v)===0:Number(v)>0);
    };
    const first=Math.ceil(rendered.offsetY/rendered.rowHeight),last=Math.min(rows.length-1,Math.floor((rendered.offsetY+rendered.bodyHeight)/rendered.rowHeight)-1);
    let count=0;
    for(let j=first;j<=last&&j<first+50;j++){
      if(t.rowIndex!==undefined&&j!==t.rowIndex)continue;
      const row=rows[j];
      if(!row||!Object.hasOwn(row,t.key)||Object.hasOwn(row,t.key+'Mask')||!matches(row[t.key]))continue;
      count++;
      const ns=owner.bodyCellInfo?.[j]?.[c.key];
      if(!Array.isArray(ns)||ns.length>100)continue;
      const nodes=ns.filter(n=>n?.style&&typeof n.style.color==='string'&&[n.x,n.y,n.width,n.height].every(Number.isFinite)&&n.width>2&&n.height>2);
      if(nodes.length!==1)continue;
      const n=nodes[0],y=rendered.headerHeight+j*rendered.rowHeight-rendered.offsetY,left=x+padding+n.x,top=y+n.y,px=r.left+left+n.width/2,py=r.top+top+n.height/2;
      if(left<x||left+n.width>x+c.width||top<y||top+n.height>y+rendered.rowHeight||px<0||py<0||px>=innerWidth||py>=innerHeight)continue;
      const h=document.elementFromPoint(px,py),passive=h?.parentElement===board&&h.tagName==='DIV'&&h.classList.contains('kt-canvas-table-slot-wrap')&&h.childElementCount===0&&!h.hasAttribute('role')&&!h.hasAttribute('tabindex')&&!h.isContentEditable&&!h.onclick&&Array.from(h.childNodes).every(n=>n.nodeType===8||n.nodeType===3&&!n.textContent.trim());
      if(h!==board&&!passive)continue;
      const normalize=v=>{const s=v.toLowerCase().replace(/\s/g,'');if(/^#[0-9a-f]{3}$/.test(s))return '#'+s.slice(1).split('').map(c=>c+c).join('');if(/^#[0-9a-f]{6}$/.test(s))return s;const m=s.match(/^rgb\((\d{1,3}),(\d{1,3}),(\d{1,3})\)$/);return m&&m.slice(1).every(n=>Number(n)<=255)?'#'+m.slice(1).map(n=>Number(n).toString(16).padStart(2,'0')).join(''):null;};
      const colorMatches=t.color===undefined?undefined:normalize(n.style.color)===normalize(t.color);
      let disabled,pointer;
      if(t.hovered){
        const hit=op.currentCellInfo,target=hit?.target;
        if(hit?.box!=='body'||hit.index!==j||hit.row!==row||hit.col!==c||!target||Math.abs(target.x-left)>0.5||Math.abs(target.y-top)>0.5||target.width!==n.width||target.height!==n.height)return fail('CELL_CONDITION_HOVER_MISMATCH');
        const cursor=getComputedStyle(h).cursor;
        if(!['auto','default','pointer','not-allowed'].includes(cursor))return fail('CELL_CONDITION_CURSOR_UNSUPPORTED');
        disabled=['auto','default'].includes(cursor);pointer=cursor==='pointer';
      }
      return result('READY','CELL_CONDITION_OBSERVED',{rowIndex:j,point:{x:px,y:py},...(colorMatches===undefined?{}:{matches:colorMatches}),...(disabled===undefined?{}:{disabled,pointer}),observedColor:normalize(n.style.color),semanticMatch:true});
    }
    return fail(count?'CELL_CONDITION_RENDER_UNCONFIRMED':'CELL_CONDITION_SAMPLE_UNAVAILABLE',{count});
  }
  if(options.selection!==undefined){
    const t=options.selection,fail=reason=>result('BLOCKED',reason);
    if(!owner||options.scan||!rendered.wheelOwner)return fail('SELECTION_BOARD_UNCONFIRMED');
    const cols=owner.bodyColumns.filter(c=>c.type==='selection');
    if(cols.length!==1)return fail('SELECTION_COLUMN_NOT_UNIQUE');
    const c=cols[0],op=owner.$refs?.operate,board=op?.$refs?.board,padding=owner.style?.padding;
    const selected=owner.currentSelection,rows=owner.data;
    if(typeof c.key!=='string'||!Number.isFinite(padding)||padding<0||!board||
       !Array.isArray(selected)||selected.length>1000||!Array.isArray(rows)||rows.length<1||rows.length>1000||
       typeof owner.allChecked!=='boolean')return fail('SELECTION_STATE_UNSUPPORTED');
    const count=selected.length,rowCount=rows.length,all=owner.allChecked;
    if(t.mode==='state')return result('READY','SELECTION_STATE_OBSERVED',{selection:{count,rowCount,all}});
    const x=c._left-(c.fixed==='left'?0:c.fixed==='right'?rendered.maxX:rendered.offsetX),
      min=c.fixed==='left'?0:c.fixed==='right'?rendered.viewport-rendered.fixedRight:rendered.fixedLeft,
      max=c.fixed==='left'?rendered.fixedLeft:c.fixed==='right'?rendered.viewport:rendered.viewport-rendered.fixedRight;
    if(x<min-0.5||x+c.width>max+0.5)return fail('SELECTION_COLUMN_CLIPPED');
    const br=board.getBoundingClientRect();
    if(Math.abs(br.left-r.left)>2||Math.abs(br.top-r.top)>2||Math.abs(br.width-r.width)>2)return fail('SELECTION_BOARD_UNCONFIRMED');
    const safe=(px,py)=>{
      if(px<0||py<0||px>=innerWidth||py>=innerHeight)return false;
      const h=document.elementFromPoint(px,py);
      return h===board||h?.parentElement===board&&h.tagName==='DIV'&&h.classList.contains('kt-canvas-table-slot-wrap')&&
        h.childElementCount===0&&!h.hasAttribute('role')&&!h.hasAttribute('tabindex')&&!h.isContentEditable&&!h.onclick&&
        Array.from(h.childNodes).every(n=>n.nodeType===8||n.nodeType===3&&!n.textContent.trim());
    };
    const handler=t.mode==='all'?owner.onCheckboxAllClick:owner.onCheckboxClick;
    if(typeof handler!=='function')return fail('SELECTION_HANDLER_UNSUPPORTED');
    const first=t.mode==='all'?-1:Math.ceil(rendered.offsetY/rendered.rowHeight),
      last=t.mode==='all'?-1:Math.min(rows.length-1,Math.floor((rendered.offsetY+rendered.bodyHeight)/rendered.rowHeight)-1);
    for(let j=first;j<=last&&j<first+50;j++){
      if(t.rowIndex!==undefined&&j!==t.rowIndex)continue;
      const ns=j===-1?owner.headerCellInfo?.[c.key]:owner.bodyCellInfo?.[j]?.[c.key];
      if(!Array.isArray(ns)||ns.length>100)continue;
      const nodes=ns.filter(n=>n?.style?.cursor==='pointer'&&n.on?.['click.stop']===handler&&!n.on?.click&&
        [n.x,n.y,n.width,n.height].every(Number.isFinite)&&n.width>2&&n.height>2);
      if(nodes.length!==1)continue;
      const n=nodes[0],y=j===-1?c._top:rendered.headerHeight+j*rendered.rowHeight-rendered.offsetY,
        height=j===-1?c._height:rendered.rowHeight,left=x+padding+n.x,top=y+n.y,
        px=r.left+left+n.width/2,py=r.top+top+n.height/2;
      if(!Number.isFinite(y)||!Number.isFinite(height)||left<x||left+n.width>x+c.width||top<y||top+n.height>y+height||!safe(px,py))continue;
      const checked=j===-1?all:selected.includes(rows[j]?.[owner.selectionKey]||j);
      if(t.hovered){
        const hit=op.currentCellInfo,target=hit?.target;
        if(hit?.box!==(j===-1?'head':'body')||hit.col!==c||j!==-1&&(hit.index!==j||hit.row!==rows[j])||
           !target||target.on?.['click.stop']!==handler||Math.abs(target.x-left)>0.5||Math.abs(target.y-top)>0.5||
           target.width!==n.width||target.height!==n.height)return fail('SELECTION_HOVER_NOT_CONFIRMED');
      }
      return result('READY','SELECTION_TARGET_CONFIRMED',{point:{x:px,y:py},rowIndex:j,selection:{count,rowCount,all,checked}});
    }
    return fail('SELECTION_TARGET_UNAVAILABLE');
  }
  if(options.cellTooltip!==undefined){
    const t=options.cellTooltip,fail=(reason)=>result('BLOCKED',reason);
    if(!owner||options.scan||!rendered.wheelOwner)return fail('CELL_TOOLTIP_BOARD_UNCONFIRMED');
    const cols=t.label===undefined?owner.bodyColumns.slice(0,80).filter(c=>c.type!=='selection'&&c.type!=='index'):
      owner.bodyColumns.filter(c=>clean(c.label)===clean(t.label));
    if(t.label!==undefined&&cols.length!==1)return fail('CELL_TOOLTIP_COLUMN_NOT_UNIQUE');
    const op=owner.$refs?.operate,board=op?.$refs?.board,padding=owner.style?.padding;
    for(const c of cols){
      const columnIndex=owner.bodyColumns.indexOf(c);
      if(t.columnIndex!==undefined&&columnIndex!==t.columnIndex)continue;
      if(!board||!Number.isFinite(padding)||padding<0||typeof op.showTooltip!=='boolean'||!owner.bodyCellInfo)return fail('CELL_TOOLTIP_LAYOUT_UNSUPPORTED');
      if(typeof c.key!=='string')continue;
      const x=c._left-(c.fixed==='left'?0:c.fixed==='right'?rendered.maxX:rendered.offsetX);
      const min=c.fixed==='left'?0:c.fixed==='right'?rendered.viewport-rendered.fixedRight:rendered.fixedLeft;
      const max=c.fixed==='left'?rendered.fixedLeft:c.fixed==='right'?rendered.viewport:rendered.viewport-rendered.fixedRight;
      if(x<min-0.5||x+c.width>max+0.5){if(t.label!==undefined)return fail('CELL_TOOLTIP_COLUMN_CLIPPED');continue;}
      const first=Math.ceil(rendered.offsetY/rendered.rowHeight),last=Math.floor((rendered.offsetY+rendered.bodyHeight)/rendered.rowHeight)-1;
      const br=board.getBoundingClientRect();
      if(Math.abs(br.left-r.left)>2||Math.abs(br.top-r.top)>2||Math.abs(br.width-r.width)>2)return fail('CELL_TOOLTIP_BOARD_UNCONFIRMED');
      const safe=(px,py)=>{
        if(px<0||py<0||px>=innerWidth||py>=innerHeight)return false;
        const h=document.elementFromPoint(px,py);
        return h===board||h?.parentElement===board&&h.tagName==='DIV'&&h.classList.contains('kt-canvas-table-slot-wrap')&&
          h.childElementCount===0&&!h.hasAttribute('role')&&!h.hasAttribute('tabindex')&&!h.isContentEditable&&!h.onclick&&
          Array.from(h.childNodes).every(n=>n.nodeType===8||n.nodeType===3&&!n.textContent.trim());
      };
      // Engineering-only sample; no row values or tooltip text are returned.
      for(let j=first;j<=last&&j<first+50;j++){
        if(t.rowIndex!==undefined&&j!==t.rowIndex)continue;
        const ns=owner.bodyCellInfo[j]?.[c.key];
        if(!Array.isArray(ns)||ns.length>100)continue;
        const nodes=ns.filter(n=>typeof n?.tooltip?.content==='string'&&n.tooltip.content.length>0&&
          [n.x,n.y,n.width,n.height].every(Number.isFinite)&&n.width>2&&n.height>2);
        if(nodes.length!==1)continue;
        const n=nodes[0],y=rendered.headerHeight+j*rendered.rowHeight-rendered.offsetY,
          left=x+padding+n.x,top=y+n.y,px=r.left+left+n.width/2,py=r.top+top+n.height/2;
        if(left<x||left+n.width>x+c.width||top<y||top+n.height>y+rendered.rowHeight||!safe(px,py))continue;
        if(t.hovered){
          const hit=op.currentCellInfo,target=hit?.target;
          if(hit?.box!=='body'||hit.col!==c||hit.index!==j||!target||
             Math.abs(target.x-left)>0.5||Math.abs(target.y-top)>0.5||target.width!==n.width||target.height!==n.height||
             target.tooltip?.content!==n.tooltip.content||op.showTooltip!==true||op.tooltipContent!==n.tooltip.content)
            return fail('CELL_TOOLTIP_HOVER_NOT_CONFIRMED');
        }
        return result('READY',t.hovered?'CELL_TOOLTIP_STATE_CONFIRMED':'CELL_TOOLTIP_TARGET_CONFIRMED',
          {point:{x:px,y:py},rowIndex:j,columnIndex,tooltipVisible:op.showTooltip===true});
      }
    }
    return fail('CELL_TOOLTIP_SAMPLE_UNAVAILABLE');
  }
  if(options.columnGroup!==undefined){
    const g=options.columnGroup,cols=owner?.bodyColumns;
    if(!cols||options.scan||!g||typeof g.parent!=='string'||!Array.isArray(g.visibleChildren)||!Number.isInteger(g.configuredCount))return result('BLOCKED','INVALID_COLUMN_GROUP',facts);
    const hits=name=>cols.map((c,i)=>clean(c.label)===clean(name)?i:-1).filter(i=>i>=0);
    const parents=hits(g.parent);if(parents.length!==1)return result('BLOCKED','COLUMN_GROUP_PARENT_NOT_UNIQUE',facts);
    const parentIndex=parents[0],parent=cols[parentIndex],raw=parent.collapseCols;
    const keys=Array.isArray(raw)?raw.map(v=>typeof v==='string'?v:v?.key):[];
    const validKeys=keys.length>0&&keys.every(k=>typeof k==='string'&&k.length>0)&&new Set(keys).size===keys.length;
    const positions=g.visibleChildren.map(name=>hits(name));
    const uniqueChildren=positions.every(a=>a.length===1),indices=uniqueChildren?positions.map(a=>a[0]):[];
    const groupVisible=validKeys?cols.map((c,i)=>keys.includes(c.key)?i:-1).filter(i=>i>=0):[];
    const expectedIndices=Array.from({length:g.visibleChildren.length},(_,i)=>parentIndex+i+1);
    const membership=uniqueChildren&&validKeys&&keys.length===g.configuredCount&&indices.every(i=>keys.includes(cols[i].key))&&groupVisible.length===indices.length&&groupVisible.every(i=>indices.includes(i));
    const adjacent=membership&&indices.slice().sort((a,b)=>a-b).every((i,j)=>i===expectedIndices[j]);
    return result('READY','COLUMN_GROUP_OBSERVED',{...facts,group:{parentIndex,configuredCount:keys.length,visibleCount:groupVisible.length,uniqueChildren,membership,adjacent,childIndices:indices}});
  }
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

// Bounded exploration of an actual rendered header toggle. Read only the
// owner/column/tool geometry; click through the browser, never call handlers.
function inspectHeaderTool(canvas,{label,tooltip,board,hovered=false,allowCollapseMetadata=false,resize=false,kind,stateOnly=false,filterExpected}){
  const fail=(reason,extra={})=>({status:'BLOCKED',reason,...extra});
  const owners=new Set();let node=canvas;
  for(let i=0;i<8&&node;i++,node=node.parentElement){
    const vm=node.__vue__;if(vm?.$refs?.canvas===canvas)owners.add(vm);
  }
  if(owners.size!==1)return fail('HEADER_OWNER_NOT_UNIQUE');
  const vm=[...owners][0],operate=vm.$refs?.operate;
  if(!board||operate?.$refs?.board!==board)return fail('HEADER_BOARD_UNCONFIRMED');
  const r=canvas.getBoundingClientRect(),br=board.getBoundingClientRect(),padding=vm.style?.padding;
  const nums=[r.width,r.height,vm.wrapperWidth,vm.headerHeight,vm.scrollX,vm.maxScrollWidth,vm.fixedLeftWidth,vm.fixedRightWidth,padding];
  if(!nums.every(n=>Number.isFinite(n)&&n>=0)||r.width<=0||Math.abs(r.width-vm.wrapperWidth)>2||
     Math.abs(br.left-r.left)>2||Math.abs(br.top-r.top)>2||Math.abs(br.width-r.width)>2)return fail('HEADER_LAYOUT_UNCONFIRMED');
  const groups=vm.headerColumnsByFixed;
  if(!groups||!['left','center','right'].every(k=>Array.isArray(groups[k])))return fail('HEADER_LAYOUT_UNCONFIRMED');
  let matches=[],count=0,invalid=false;const seen=new Set();
  const walk=(list,group,depth)=>{
    if(depth>8||!Array.isArray(list)){invalid=true;return;}
    for(const col of list){
      if(!col||seen.has(col)||++count>1000){invalid=true;return;}
      seen.add(col);
      if(typeof col.label==='string'&&col.label.trim()===label)matches.push({col,group});
      if(col.children?.length)walk(col.children,group,depth+1);
      if(invalid)return;
    }
  };
  for(const group of ['left','center','right'])walk(groups[group],group,0);
  if(invalid||matches.length!==1)return fail('HEADER_COLUMN_NOT_UNIQUE',{columnMatches:matches.length});
  const {col,group}=matches[0];
  let toolState,filterResult;
  if(kind==='sort'){
    const field=typeof col.sortable==='string'?col.sortable:col.key,o=vm.currentOrder;
    if(!col.sortable||typeof field!=='string'||!o||typeof o.field!=='string'||
       (o.field!==''&&![0,1].includes(o.orderByMode)))return fail('HEADER_SORT_STATE_UNSUPPORTED');
    toolState=o.field===''?'none':o.field!==field?'other':o.orderByMode===0?'asc':'desc';
  }else if(kind==='filter'){
    if(typeof col.queryField!=='string'||!col.queryField||typeof operate.showPopover!=='boolean')return fail('HEADER_FILTER_STATE_UNSUPPORTED');
    toolState=!operate.showPopover?'closed':operate.popoverInfo?.queryField===col.queryField?'open':'other';
    if(filterExpected!==undefined){
      const q=vm.currentQueryValue;
      if(!q||typeof q!=='object'||Array.isArray(q))return fail('HEADER_FILTER_VALUE_UNSUPPORTED');
      const v=q[col.queryField];
      const empty=v===undefined||v===null||v===''||Array.isArray(v)&&v.length===0||
        v&&Object.getPrototypeOf(v)===Object.prototype&&Object.keys(v).length===0;
      // Only compare caller-supplied synthetic range values, never return query values or keys.
      const matches=filterExpected.empty===true?!!empty:!empty&&
        filterExpected.fields.every(({field,range})=>{
          const a=field===null?v:v&&typeof v==='object'&&Object.hasOwn(v,field)?v[field]:undefined;
          return Array.isArray(a)&&a.length===2&&range.every((e,i)=>
            e===''?a[i]==='':(typeof a[i]==='string'&&/^-?[0-9]+(?:[.][0-9]+)?$/.test(a[i])||
              typeof a[i]==='number'&&Number.isFinite(a[i]))&&Number(a[i])===Number(e));
        });
      filterResult={empty:!!empty,matches:!!matches};
    }

  }
  if(stateOnly&&toolState!==undefined)return {status:'READY',reason:'HEADER_STATE_OBSERVED',toolState,...(filterResult?{filterResult}:{})};

  if(![col._left,col._top,col._height,col.width].every(Number.isFinite)||col._height<=0||col.width<=0||
     typeof col.key!=='string'||col.headerCustomRender)return fail('HEADER_GEOMETRY_UNCONFIRMED');
  const x=col._left-(group==='center'?vm.scrollX:group==='right'?vm.maxScrollWidth:0),y=col._top;
  const min=group==='left'?0:group==='center'?vm.fixedLeftWidth:vm.wrapperWidth-vm.fixedRightWidth;
  const max=group==='left'?vm.fixedLeftWidth:group==='center'?vm.wrapperWidth-vm.fixedRightWidth:vm.wrapperWidth;
  if(x<min||x+col.width>max||y<0||y+col._height>vm.headerHeight)
    return fail('HEADER_NOT_FULLY_VISIBLE',{columnLeft:Math.round(x),columnWidth:Math.round(col.width),visibleLeft:min,visibleRight:max,offsetX:vm.scrollX,maxX:vm.maxScrollWidth});
  if(resize){
    if(group!=='center'||col.children?.length||col.colResize===false||col.width<40||
       !Number.isFinite(operate.colResizeHandlerWidth)||operate.colResizeHandlerWidth<2||operate.colResizeHandlerWidth>12||
       operate.colIsDown)return fail('HEADER_RESIZE_UNAVAILABLE');
    const px=r.left+x+col.width-operate.colResizeHandlerWidth/2,py=r.top+y+col._height/2;
    if(px<0||py<0||px>=innerWidth||py>=innerHeight)return fail('HEADER_RESIZE_OUTSIDE_VIEWPORT');
    const handles=Array.from(board.querySelectorAll(':scope > .kt-canvas-table-col-resize-handler')).filter(e=>e.getBoundingClientRect().width>0&&e.getBoundingClientRect().height>0&&getComputedStyle(e).visibility!=='hidden');
    const hit=document.elementFromPoint(px,py);
    const passive=hit?.parentElement===board&&hit.tagName==='DIV'&&hit.classList.contains('kt-canvas-table-slot-wrap')&&hit.childElementCount===0&&Array.from(hit.childNodes).every(n=>n.nodeType===8||n.nodeType===3&&!n.textContent.trim())&&!hit.hasAttribute('role')&&!hit.hasAttribute('tabindex')&&!hit.isContentEditable&&!hit.onclick;
    if(hit!==board&&!passive&&!(handles.length===1&&hit===handles[0]))return fail('HEADER_RESIZE_OCCLUDED');
    if(hovered){
      const c=operate.currentCellInfo,selected=operate.currentResizeCol;
      if(handles.length!==1||hit!==handles[0]||c?.box!=='head'||c.col!==col||
         selected?.key!==col.key||selected.width!==col.width)return fail('HEADER_RESIZE_HOVER_MISMATCH');
      const hr=handles[0].getBoundingClientRect();
      if(Math.abs(hr.right-(r.left+x+col.width))>1||Math.abs(hr.top-(r.top+y))>1||
         Math.abs(hr.height-col._height)>1||Math.abs(hr.width-operate.colResizeHandlerWidth)>1)return fail('HEADER_RESIZE_HANDLE_MISMATCH');
    }
    return {status:'READY',reason:'HEADER_RESIZE_TARGET_CONFIRMED',width:col.width,point:{x:px,y:py},
      allowedDelta:{min:Math.max(40-col.width,Math.ceil(min-x-col.width+1)),max:Math.floor(max-x-col.width-1)}};
  }
  const nodes=vm.headerCellInfo?.[col.key];
  if(!Array.isArray(nodes)||nodes.length>100)return fail('HEADER_TOOL_NOT_RENDERED');
  let tools=nodes.filter(v=>v?.tooltip?.content===tooltip&&typeof v?.on?.['click.stop']==='function'&&!v.on.click);
  let semanticMatch='TOOLTIP';
  if(kind==='sort'||kind==='filter'){
    const id=kind==='sort'?'$sortable':'$query';
    tools=nodes.filter(v=>v?.id===id&&!v?.on?.click&&!v?.on?.['click.stop']);
    semanticMatch=kind==='sort'?'SORT_METADATA':'FILTER_METADATA';
  }

  // Only allowlisted UI glyph tokens and boolean source clues; never emit
  // application text, function source, column keys or component state dumps.
  const glyph=v=>{for(const raw of [v?.icon?.text,v?.icon,v?._text,v?.text]){
    if(typeof raw!=='string')continue;
    const m=/^&#x([e-f][0-9a-f]{3});$/i.exec(raw);
    if(m)return m[1].toLowerCase();
    if(raw.length===1&&raw.charCodeAt(0)>=0xe000&&raw.charCodeAt(0)<=0xf8ff)return raw.charCodeAt(0).toString(16);
  }return null;};
  const handlerFacts=v=>{
    const f=v?.on?.['click.stop'];if(typeof f!=='function')return null;
    const src=Function.prototype.toString.call(f);
    return {collapse:/collapse/i.test(src),expand:/expand/i.test(src),showCols:/showCols/.test(src),hideCols:/hideCols/.test(src),toggle:/toggle/i.test(src),query:/query/i.test(src),sort:/sort/i.test(src),persist:/save|storage|persist|reset|export/i.test(src)};
  };
  // The alternate renderer omits tooltips. An explicitly enabled fallback
  // requires actual collapse-column metadata and a unique, non-persistent
  // toggle handler; the handler is never executed directly.
  if(!kind&&!tools.length&&allowCollapseMetadata&&Array.isArray(col.collapseCols)&&col.collapseCols.length>0&&col.collapseCols.length<=100){
    tools=nodes.filter(v=>{
      const f=handlerFacts(v);
      return v?.style?.cursor==='pointer'&&!v?.tooltip?.content&&!v?.on?.click&&v?.id!=='$query'&&v?.id!=='$sortable'&&
        f?.collapse&&f.toggle&&!f.query&&!f.sort&&!f.persist;
    });
    semanticMatch='COLLAPSE_METADATA';
  }
  if(tools.length!==1)return fail('HEADER_TOOL_NOT_UNIQUE',{toolMatches:tools.length,nodeCount:nodes.length,collapseColumnCount:Array.isArray(col.collapseCols)?col.collapseCols.length:0,toolFacts:nodes.map(v=>({
    glyph:glyph(v),handler:handlerFacts(v),query:v?.id==='$query',sortable:v?.id==='$sortable',
    tooltip:typeof v?.tooltip?.content==='string'&&v.tooltip.content.length>0,
    expandText:typeof v?.tooltip?.content==='string'&&v.tooltip.content.includes('展开'),
    collapseText:typeof v?.tooltip?.content==='string'&&v.tooltip.content.includes('收起'),
    clickStop:typeof v?.on?.['click.stop']==='function',
    click:typeof v?.on?.click==='function',
    pointer:v?.style?.cursor==='pointer',
    expandIcon:['&#xeec3;',String.fromCharCode(0xeec3)].includes(v?.icon?.text),
    collapseIcon:['&#xeec4;',String.fromCharCode(0xeec4)].includes(v?.icon?.text)
  }))});
  const tool=tools[0];
  if(![tool.x,tool.y,tool.width,tool.height].every(Number.isFinite)||tool.width<=2||tool.height<=2)
    return fail('HEADER_TOOL_GEOMETRY_UNCONFIRMED');
  const left=x+padding+tool.x,top=y+tool.y,px=r.left+left+tool.width/2,py=r.top+top+tool.height/2;
  if(left<x||left+tool.width>x+col.width||top<y||top+tool.height>y+col._height||
     px<0||py<0||px>=innerWidth||py>=innerHeight)return fail('HEADER_TOOL_OUTSIDE_COLUMN');
  const hit=document.elementFromPoint(px,py);
  const passive=hit?.parentElement===board&&hit.tagName==='DIV'&&hit.classList.contains('kt-canvas-table-slot-wrap')&&
    hit.childElementCount===0&&Array.from(hit.childNodes).every(n=>n.nodeType===8||n.nodeType===3&&!n.textContent.trim())&&
    !hit.hasAttribute('role')&&!hit.hasAttribute('tabindex')&&!hit.isContentEditable&&!hit.onclick;
  if(hit!==board&&!passive)return fail('HEADER_TOOL_OCCLUDED');
  if(hovered){
    const current=operate.currentCellInfo,t=current?.target;
    const semanticOK=kind==='sort'||kind==='filter'
      ? t?.id===tool.id&&!t?.on?.click&&!t?.on?.['click.stop']
      : (semanticMatch==='TOOLTIP'?t?.tooltip?.content===tooltip:!t?.tooltip?.content)&&t?.on?.['click.stop']===tool.on['click.stop'];
    if(current?.box!=='head'||current.col!==col||!semanticOK||![t?.x,t?.y,t?.width,t?.height].every(Number.isFinite)||
       Math.abs(t.x-left)>0.5||Math.abs(t.y-top)>0.5||t.width!==tool.width||t.height!==tool.height||operate.colIsDown)
      return fail('HEADER_HOVER_IDENTITY_MISMATCH');
  }
  return {status:'READY',reason:'HEADER_TOOL_CONFIRMED',semanticMatch,point:{x:px,y:py},...(toolState!==undefined?{toolState}:{})};
}
async function runHeaderResize(page,host,canvas,plan,state,done){
  const t=plan.headerTool,str=s=>typeof s==='string'&&s.trim().length>0&&s.length<=300;
  if(!str(t.label)||typeof t.click!=='boolean'||!str(plan.wheelSelector)||plan.scan||
     ['scroll','click','column','rowIdentity','columnGroup'].some(k=>plan[k]!==undefined)||
     t.click&&(!Number.isInteger(t.beforeWidth)||!Number.isInteger(t.expectedWidth)||t.beforeWidth<40||t.expectedWidth<40||
     Math.abs(t.expectedWidth-t.beforeWidth)>120||t.beforeWidth===t.expectedWidth))return done('BLOCKED','INVALID_HEADER_RESIZE_PLAN',{actions:0});
  const board=host.locator(plan.wheelSelector).filter({visible:true});
  if(await board.count()!==1)return done('BLOCKED','HEADER_BOARD_NOT_UNIQUE',{actions:0});
  const handle=await board.elementHandle({timeout:1500});
  if(!handle)return done('BLOCKED','HEADER_BOARD_NOT_UNIQUE',{actions:0});
  let actions=0;
  const probe=hovered=>canvas.evaluate(inspectHeaderTool,{label:t.label,board:handle,hovered,resize:true},{timeout:3000});
  try{
    if(!await state())return done('BLOCKED','BINDING_OR_PAGE_CHANGED',{actions});
    const first=await probe(false);
    if(first.status!=='READY'||!t.click)return {...first,actions};
    if(first.width===t.expectedWidth)return done('READY','HEADER_WIDTH_ALREADY_PRESENT',{actions,width:first.width});
    const delta=t.expectedWidth-t.beforeWidth;
    if(first.width!==t.beforeWidth)return done('BLOCKED','HEADER_WIDTH_PRECONDITION_MISMATCH',{actions,width:first.width});
    if(delta<first.allowedDelta.min||delta>first.allowedDelta.max)return done('BLOCKED','HEADER_RESIZE_OUTSIDE_COLUMN',{actions});
    await page.mouse.move(first.point.x,first.point.y);
    if(!await state())return done('BLOCKED','BINDING_OR_PAGE_CHANGED',{actions});
    const current=await probe(true);
    if(current.status!=='READY')return {...current,actions};
    if(current.width!==first.width||JSON.stringify(current.point)!==JSON.stringify(first.point)||
       delta<current.allowedDelta.min||delta>current.allowedDelta.max)return done('BLOCKED','HEADER_STATE_CHANGED',{actions});
    const end=current.point.x+delta;
    actions=1;await page.mouse.down();
    try{await page.mouse.move(end,current.point.y,{steps:8});}finally{await page.mouse.up();}
    const until=Date.now()+5000;
    while(Date.now()<until){
      if(!await state())return done('BLOCKED','BINDING_OR_PAGE_CHANGED',{actions});
      const r=await canvas.evaluate(inspectCanvasElement,{labels:[t.label],scan:false,rendered:true},{timeout:3000});
      if(r.status==='READY'&&r.columns.matches[0]?.count===1&&r.columns.matches[0].width===t.expectedWidth)
        return done('READY','HEADER_RESIZE_CONFIRMED',{actions,beforeWidth:t.beforeWidth,width:t.expectedWidth});
      await new Promise(r=>setTimeout(r,75));
    }
    return done('BLOCKED','HEADER_WIDTH_NOT_CONFIRMED',{actions});
  }catch{return done('BLOCKED','HEADER_RESIZE_STATE_ERROR',{actions});}
  finally{await handle.dispose().catch(()=>{});}
}

async function runHeaderStateTool(page,host,canvas,plan,state,done){
  const t=plan.headerTool,kind=t.kind,str=s=>typeof s==='string'&&s.trim().length>0&&s.length<=300;
  const states=kind==='sort'?['none','other','asc','desc']:['closed','open','other'];
  const validFilter=f=>f&&typeof f==='object'&&
    (f.empty===true&&Object.keys(f).length===1||Array.isArray(f.fields)&&f.fields.length>0&&f.fields.length<=4&&
      Object.keys(f).length===1&&f.fields.every(x=>x&&(x.field===null||typeof x.field==='string'&&/^[A-Za-z][A-Za-z0-9_]{0,79}$/.test(x.field))&&
        Array.isArray(x.range)&&x.range.length===2&&x.range.every(v=>typeof v==='string'&&v.length<=24&&(v===''||/^-?[0-9]+(?:[.][0-9]+)?$/.test(v))))&&
      new Set(f.fields.map(x=>x.field)).size===f.fields.length);
  const commit=kind==='filter'&&t.popupAction!==undefined;
  if(t.filterExpected!==undefined&&(kind!=='filter'||!validFilter(t.filterExpected))||
     t.readStateOnly!==undefined&&(typeof t.readStateOnly!=='boolean'||t.click)||
     commit&&(!t.click||t.beforeState!=='open'||t.expectedState!=='closed'||!str(t.popupSelector)||
       !str(t.popupAction?.selector)||!validFilter(t.filterExpected))||
     t.popupAction!==undefined&&!commit)
    return done('BLOCKED','INVALID_FILTER_READBACK_PLAN',{actions:0});

  if(!str(t.label)||typeof t.click!=='boolean'||!str(plan.wheelSelector)||plan.scan||
     ['scroll','click','column','rowIdentity','columnGroup'].some(k=>plan[k]!==undefined)||
     t.click&&(!states.includes(t.beforeState)||!states.includes(t.expectedState)||t.beforeState===t.expectedState||
       (kind==='filter'&&!commit&&(t.beforeState!=='closed'||t.expectedState!=='open'||!str(t.popupSelector)))||
       (kind==='sort'&&!['asc','desc'].includes(t.expectedState))))
    return done('BLOCKED','INVALID_HEADER_STATE_TOOL_PLAN',{actions:0});
  const board=host.locator(plan.wheelSelector).filter({visible:true});
  if(await board.count()!==1)return done('BLOCKED','HEADER_BOARD_NOT_UNIQUE',{actions:0});
  const handle=await board.elementHandle({timeout:1500});
  if(!handle)return done('BLOCKED','HEADER_BOARD_NOT_UNIQUE',{actions:0});
  let actions=0;
  const probe=(hovered=false,stateOnly=false)=>canvas.evaluate(inspectHeaderTool,{label:t.label,board:handle,hovered,kind,stateOnly,filterExpected:t.filterExpected},{timeout:3000});
  const observed=async expected=>{
    const r=await probe(false,true);
    if(r.status!=='READY'||r.toolState!==expected)return false;
    if(t.filterExpected!==undefined&&!r.filterResult?.matches)return false;
    if(commit&&await page.locator(t.popupSelector).filter({visible:true}).count()!==0)return false;
    return kind!=='filter'||expected!=='open'||await page.locator(t.popupSelector).filter({visible:true}).count()===1;
  };
  try{
    if(!await state())return done('BLOCKED','BINDING_OR_PAGE_CHANGED',{actions});
    if(!t.click&&t.readStateOnly)return {...await probe(false,true),actions};
    if(commit){
      const before=await probe(false,true);
      if(before.status!=='READY'||before.toolState!=='open')return done('BLOCKED','HEADER_FILTER_OWNER_UNCONFIRMED',{actions});
      const pop=page.locator(t.popupSelector).filter({visible:true});
      if(await pop.count()!==1)return done('BLOCKED','HEADER_FILTER_POPUP_NOT_UNIQUE',{actions});
      const button=pop.locator(t.popupAction.selector).filter({visible:true});
      if(await button.count()!==1||!await button.isEnabled()||
         !await button.evaluate(e=>e.tagName==='BUTTON'&&!e.closest('[aria-disabled="true"],.is-disabled,[disabled]')))
        return done('BLOCKED','HEADER_FILTER_ACTION_NOT_UNIQUE',{actions});
      if(!await state()||(await probe(false,true)).toolState!=='open')return done('BLOCKED','HEADER_FILTER_OWNER_UNCONFIRMED',{actions});
      actions=1;await button.click({timeout:3000});
      const until=Date.now()+5000;
      while(Date.now()<until){
        if(!await state())return done('BLOCKED','BINDING_OR_PAGE_CHANGED',{actions});
        if(await observed('closed'))return done('READY','HEADER_FILTER_VALUE_CONFIRMED',{actions,toolState:'closed',filterMatches:true});
        await new Promise(r=>setTimeout(r,75));
      }
      return done('BLOCKED','HEADER_FILTER_VALUE_NOT_CONFIRMED',{actions});
    }
    if(t.click&&await observed(t.expectedState))return done('READY','HEADER_STATE_ALREADY_PRESENT',{actions,toolState:t.expectedState});
    const first=await probe();
    if(first.status!=='READY'||!t.click)return {...first,actions};
    if(first.toolState!==t.beforeState)return done('BLOCKED','HEADER_STATE_PRECONDITION_MISMATCH',{actions,toolState:first.toolState});
    if(kind==='filter'&&await page.locator(t.popupSelector).filter({visible:true}).count()!==0)return done('BLOCKED','HEADER_FILTER_POPUP_ALREADY_VISIBLE',{actions});
    await page.mouse.move(first.point.x,first.point.y);
    if(!await state())return done('BLOCKED','BINDING_OR_PAGE_CHANGED',{actions});
    const current=await probe(true);
    if(current.status!=='READY')return {...current,actions};
    if(current.toolState!==first.toolState||current.semanticMatch!==first.semanticMatch||JSON.stringify(current.point)!==JSON.stringify(first.point))
      return done('BLOCKED','HEADER_STATE_CHANGED',{actions});
    actions=1;await page.mouse.click(current.point.x,current.point.y);
    const until=Date.now()+5000;
    while(Date.now()<until){
      if(!await state())return done('BLOCKED','BINDING_OR_PAGE_CHANGED',{actions});
      if(await observed(t.expectedState))return done('READY','HEADER_'+kind.toUpperCase()+'_CONFIRMED',{actions,beforeState:t.beforeState,toolState:t.expectedState});
      await new Promise(r=>setTimeout(r,75));
    }
    return done('BLOCKED','HEADER_STATE_NOT_CONFIRMED',{actions});
  }catch{return done('BLOCKED','HEADER_STATE_TOOL_ERROR',{actions});}
  finally{await handle.dispose().catch(()=>{});}
}

async function runHeaderTool(page,host,canvas,plan,state,done){
  if(plan.headerTool?.kind==='resize')return runHeaderResize(page,host,canvas,plan,state,done);
  if(['sort','filter'].includes(plan.headerTool?.kind))return runHeaderStateTool(page,host,canvas,plan,state,done);
  if(plan.headerTool?.kind!==undefined)return done('BLOCKED','INVALID_HEADER_TOOL_KIND',{actions:0});

  const t=plan.headerTool,str=s=>typeof s==='string'&&s.trim().length>0&&s.length<=120;
  const expectations=a=>Array.isArray(a)&&a.length>0&&a.length<=12&&a.every(v=>v&&str(v.label)&&[0,1].includes(v.count))&&new Set(a.map(v=>v.label)).size===a.length;
  if(!t||!str(t.label)||!['展开','收起'].includes(t.tooltip)||typeof t.click!=='boolean'||(t.allowCollapseMetadata!==undefined&&typeof t.allowCollapseMetadata!=='boolean')||
     plan.scan||plan.scroll!==undefined||plan.click!==undefined||plan.column!==undefined||plan.rowIdentity!==undefined||
     typeof plan.wheelSelector!=='string'||!plan.wheelSelector||
     t.click&&(!expectations(t.before)||!expectations(t.expected)||t.before.length!==t.expected.length||
       t.before.some((v,i)=>v.label!==t.expected[i].label)||!t.before.some((v,i)=>v.count!==t.expected[i].count)))
    return done('BLOCKED','INVALID_HEADER_TOOL_PLAN',{actions:0});
  if(t.click&&t.allowCollapseMetadata){
    const parent=t.before.findIndex(v=>v.label===t.label),direction=t.tooltip==='展开'?1:-1;
    if(parent<0||t.before[parent].count!==1||t.expected[parent].count!==1||
       t.before.some((v,i)=>(t.expected[i].count-v.count)*direction<0))
      return done('BLOCKED','INVALID_HEADER_TOOL_DIRECTION',{actions:0});
  }
  const board=host.locator(plan.wheelSelector).filter({visible:true});
  if(await board.count()!==1)return done('BLOCKED','HEADER_BOARD_NOT_UNIQUE',{actions:0});
  const handle=await board.elementHandle({timeout:1500});
  if(!handle)return done('BLOCKED','HEADER_BOARD_NOT_UNIQUE',{actions:0});
  let actions=0;
  const probe=hovered=>canvas.evaluate(inspectHeaderTool,{label:t.label,tooltip:t.tooltip,board:handle,hovered,allowCollapseMetadata:t.allowCollapseMetadata===true},{timeout:3000});
  const check=async specs=>{
    const r=await canvas.evaluate(inspectCanvasElement,{labels:specs.map(v=>v.label),scan:false,rendered:true},{timeout:3000});
    return r.status==='READY'&&specs.every((v,i)=>r.columns.matches[i]?.count===v.count);
  };
  try{
    if(!await state())return done('BLOCKED','BINDING_OR_PAGE_CHANGED',{actions});
    if(t.click&&await check(t.expected))return done('READY','HEADER_EXPECTED_ALREADY_PRESENT',{actions});
    if(t.click&&!await check(t.before))return done('BLOCKED','HEADER_PRECONDITION_MISMATCH',{actions});
    const first=await probe(false);
    if(first.status!=='READY'||!t.click)return {...first,actions};
    await page.mouse.move(first.point.x,first.point.y);
    if(!await state())return done('BLOCKED','BINDING_OR_PAGE_CHANGED',{actions});
    const current=await probe(true);
    if(current.status!=='READY')return {...current,actions};
    if(current.semanticMatch!==first.semanticMatch||JSON.stringify(current.point)!==JSON.stringify(first.point)||!await check(t.before))
      return done('BLOCKED','HEADER_STATE_CHANGED',{actions});
    actions=1;await page.mouse.click(current.point.x,current.point.y);
    const until=Date.now()+5000;
    while(Date.now()<until){
      if(!await state())return done('BLOCKED','BINDING_OR_PAGE_CHANGED',{actions});
      if(await check(t.expected))return done('READY','HEADER_TOGGLE_CONFIRMED',{actions,expectedMatches:true,semanticMatch:current.semanticMatch});
      await new Promise(r=>setTimeout(r,75));
    }
    return done('BLOCKED','HEADER_RESULT_NOT_CONFIRMED',{actions});
  }catch{return done('BLOCKED','HEADER_TOOL_STATE_ERROR',{actions});}
  finally{await handle.dispose().catch(()=>{});}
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
    if(plan.cellCondition!==undefined){
      const t=plan.cellCondition;
      if(op!=='rendered'||plan.scan||['columnGroup','headerTool','scroll','column','rowIdentity','selection','cellTooltip','capabilityProbe'].some(k=>plan[k]!==undefined)||!t||!str(t.label)||!str(t.key)||!/^[A-Za-z_$][A-Za-z0-9_$]{0,79}$/.test(t.key)||['__proto__','constructor','prototype'].includes(t.key)||!['zero','positive','null','empty','invalid'].includes(t.predicate)||t.color!==undefined&&!/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(t.color)||!str(plan.wheelSelector)||plan.click!==undefined&&(typeof plan.click?.stay!=='boolean'||plan.click.stay!==(t.predicate!=='positive')))
        return done('BLOCKED','INVALID_CELL_CONDITION_PLAN',{actions:0});
      const board=host.locator(plan.wheelSelector).filter({visible:true});
      if(await board.count()!==1)return done('BLOCKED','CELL_CONDITION_BOARD_UNCONFIRMED',{actions:0});
      const h=await board.elementHandle({timeout:1500});if(!h)return done('BLOCKED','CELL_CONDITION_BOARD_UNCONFIRMED',{actions:0});
      let actions=0;
      try{
        const read=(extra={})=>canvas.evaluate(inspectCanvasElement,{labels:[],scan:false,rendered:true,wheelSelector:plan.wheelSelector,wheelElement:h,cellCondition:{label:t.label,key:t.key,predicate:t.predicate,color:t.color,...extra}},{timeout:3000});
        const first=await read();if(first.status!=='READY')return {...first,actions:0};
        if(!await state())return done('BLOCKED','BINDING_OR_PAGE_CHANGED',{actions:0});
        actions=1;await page.mouse.move(first.point.x,first.point.y);
        if(!await state())return done('BLOCKED','BINDING_OR_PAGE_CHANGED',{actions});
        const after=await read({rowIndex:first.rowIndex,hovered:true});
        if(after.status!=='READY'||JSON.stringify(after.point)!==JSON.stringify(first.point))return done('BLOCKED','CELL_CONDITION_HOVER_UNCONFIRMED',{actions});
        const facts={rowIndex:after.rowIndex,matches:after.matches,disabled:after.disabled,pointer:after.pointer,observedColor:after.observedColor,semanticMatch:true};
        if(plan.click===undefined)return done('READY','CELL_CONDITION_HOVER_OBSERVED',{actions,...facts});
        if(!plan.click.stay&&after.pointer!==true)return done('BLOCKED','CELL_CONDITION_POINTER_UNCONFIRMED',{actions,...facts});
        // Predicate-bound interaction test: a caller explicitly selects a value class
        // that must stay on this surface; the pointer is independently matched.
        // Observe the same canvas/row/column after a real click, without reading
        // raw URL, errors, row values or any other page contents.
        const startUrl=page.url(),original=await canvas.elementHandle({timeout:1500});
        if(!original)return done('BLOCKED','CELL_CONDITION_LAYOUT_UNSUPPORTED',{actions});
        try{
          actions++;await page.mouse.click(after.point.x,after.point.y);
          const until=Date.now()+(plan.click.stay?1800:5000);
          do{
            if(!await checkBinding())return done('BLOCKED','BINDING_CHANGED_AFTER_ACTION',{actions,...facts});
            if(page.url()!==startUrl||!await state()||await original.evaluate(e=>!e.isConnected))return done('READY','CELL_CONDITION_CLICK_SURFACE_CHANGED',{actions,...facts,surfaceChanged:true});
            const now=await read({rowIndex:after.rowIndex});
            if(now.status!=='READY'||JSON.stringify(now.point)!==JSON.stringify(after.point))return done('READY','CELL_CONDITION_CLICK_STATE_CHANGED',{actions,...facts,stateChanged:true});
            if(await page.locator('.el-message--error').filter({visible:true}).count()>0)return done('READY','CELL_CONDITION_CLICK_ERROR_VISIBLE',{actions,...facts,errorVisible:true});
            await new Promise(r=>setTimeout(r,100));
          }while(Date.now()<until);
          return done('READY','CELL_CONDITION_CLICK_STAY_OBSERVED',{actions,...facts,stayed:true});
        }finally{await original.dispose().catch(()=>{});}
      }catch{return done('BLOCKED','CELL_CONDITION_STATE_ERROR',{actions});}
      finally{await h.dispose().catch(()=>{});}
    }
    if(plan.selection!==undefined){
      const t=plan.selection;
      if(op!=='rendered'||plan.scan||['columnGroup','headerTool','scroll','column','rowIdentity','click','cellTooltip','capabilityProbe'].some(k=>plan[k]!==undefined)||
         !t||!['state','row','all'].includes(t.mode)||typeof t.click!=='boolean'||t.mode==='state'&&t.click||
         t.mode==='row'&&t.sample!==true||t.click&&(typeof t.selected!=='boolean'||!Number.isInteger(t.beforeCount)||t.beforeCount<0||t.beforeCount>1000)||
         !str(plan.wheelSelector))return done('BLOCKED','INVALID_SELECTION_PLAN',{actions:0});
      const board=host.locator(plan.wheelSelector).filter({visible:true});
      if(await board.count()!==1)return done('BLOCKED','WHEEL_BOARD_NOT_UNIQUE',{actions:0});
      const h=await board.elementHandle({timeout:1500});if(!h)return done('BLOCKED','WHEEL_BOARD_NOT_UNIQUE',{actions:0});
      let actions=0;
      try{
        const probe=(extra={})=>canvas.evaluate(inspectCanvasElement,{labels:[],scan:false,rendered:true,
          wheelSelector:plan.wheelSelector,wheelElement:h,selection:{mode:t.mode,...extra}},{timeout:3000});
        const before=await probe();
        if(before.status!=='READY'||!t.click)return {...before,actions};
        const a=before.selection;
        if(a.count!==t.beforeCount||a.checked===t.selected||t.mode==='all'&&
          (t.selected?a.count!==0:a.count!==a.rowCount||!a.all))return done('BLOCKED','SELECTION_PRECONDITION_MISMATCH',{actions});
        const expected=t.mode==='all'?(t.selected?a.rowCount:0):a.count+(t.selected?1:-1);
        await page.mouse.move(before.point.x,before.point.y);
        if(!await state())return done('BLOCKED','BINDING_OR_PAGE_CHANGED',{actions});
        const hovered=await probe({rowIndex:before.rowIndex,hovered:true});
        if(hovered.status!=='READY'||JSON.stringify(hovered.point)!==JSON.stringify(before.point)||
           JSON.stringify(hovered.selection)!==JSON.stringify(a))return done('BLOCKED','SELECTION_HOVER_NOT_CONFIRMED',{actions});
        actions=1;await page.mouse.click(before.point.x,before.point.y);
        const until=Date.now()+3000;
        while(Date.now()<until){
          if(!await state())return done('BLOCKED','BINDING_OR_PAGE_CHANGED',{actions});
          const after=await probe({rowIndex:before.rowIndex});
          if(after.status==='READY'&&after.selection.rowCount===a.rowCount&&after.selection.count===expected&&
             after.selection.checked===t.selected&&(t.mode!=='all'||after.selection.all===t.selected))
            return done('READY','SELECTION_STATE_CONFIRMED',{actions,beforeCount:a.count,...after.selection});
          await new Promise(r=>setTimeout(r,75));
        }
        return done('BLOCKED','SELECTION_STATE_NOT_CONFIRMED',{actions});
      }catch{return done('BLOCKED','SELECTION_STATE_ERROR',{actions});}
      finally{await h.dispose().catch(()=>{});}
    }
    if(plan.capabilityProbe!==undefined||plan.cellTooltip!==undefined){
      if(op!=='rendered'||plan.scan||['columnGroup','headerTool','scroll','column','rowIdentity','click'].some(k=>plan[k]!==undefined)||
         (plan.capabilityProbe!==undefined&&(plan.capabilityProbe!==true||plan.cellTooltip!==undefined)))
        return done('BLOCKED','INVALID_TABLE_CAPABILITY_PLAN',{actions:0});
      if(plan.capabilityProbe===true){
        const r=await canvas.evaluate(inspectCanvasElement,{labels:plan.labels,scan:false,rendered:true,capabilityProbe:true},{timeout:3000});
        return await state()?{...r,actions:0}:done('BLOCKED','BINDING_OR_PAGE_CHANGED',{actions:0});
      }
      const t=plan.cellTooltip;
      if(!t||(t.label!==undefined&&!str(t.label))||t.sample!==true||typeof t.hover!=='boolean'||!str(plan.wheelSelector)||t.hover&&!str(t.popupSelector))
        return done('BLOCKED','INVALID_CELL_TOOLTIP_PLAN',{actions:0});
      const board=host.locator(plan.wheelSelector).filter({visible:true});
      if(await board.count()!==1)return done('BLOCKED','WHEEL_BOARD_NOT_UNIQUE',{actions:0});
      const h=await board.elementHandle({timeout:1500});if(!h)return done('BLOCKED','WHEEL_BOARD_NOT_UNIQUE',{actions:0});
      let actions=0;
      try{
        const probe=(extra={})=>canvas.evaluate(inspectCanvasElement,{labels:[],scan:false,rendered:true,
          wheelSelector:plan.wheelSelector,wheelElement:h,cellTooltip:{label:t.label,...extra}},{timeout:3000});
        const before=await probe();
        if(before.status!=='READY'||!t.hover)return {...before,actions};
        if(!await state())return done('BLOCKED','BINDING_OR_PAGE_CHANGED',{actions});
        const again=await probe({rowIndex:before.rowIndex,columnIndex:before.columnIndex});
        if(again.status!=='READY'||JSON.stringify(again.point)!==JSON.stringify(before.point))return done('BLOCKED','CELL_TOOLTIP_STATE_CHANGED',{actions});
        actions=1;await page.mouse.move(before.point.x,before.point.y);
        const until=Date.now()+2000;
        while(Date.now()<until){
          if(!await state())return done('BLOCKED','BINDING_OR_PAGE_CHANGED',{actions});
          const after=await probe({rowIndex:before.rowIndex,columnIndex:before.columnIndex,hovered:true});
          if(after.status==='READY'&&JSON.stringify(after.point)===JSON.stringify(before.point)&&
             await page.locator(t.popupSelector).filter({visible:true}).count()===1)
            return done('READY','CELL_TOOLTIP_CONFIRMED',{actions,tooltipVisible:true,matchedTarget:true});
          await new Promise(r=>setTimeout(r,75));
        }
        return done('BLOCKED','CELL_TOOLTIP_NOT_CONFIRMED',{actions});
      }catch{return done('BLOCKED','CELL_TOOLTIP_STATE_ERROR',{actions});}
      finally{await h.dispose().catch(()=>{});}
    }
    if(plan.columnGroup!==undefined){
      const g=plan.columnGroup;
      if(op!=='rendered'||plan.scan||plan.headerTool!==undefined||plan.scroll!==undefined||plan.column!==undefined||plan.rowIdentity!==undefined||plan.click!==undefined||
         !g||!str(g.parent)||!Array.isArray(g.visibleChildren)||g.visibleChildren.length>12||!g.visibleChildren.every(str)||
         new Set([g.parent,...g.visibleChildren]).size!==g.visibleChildren.length+1||!Number.isInteger(g.configuredCount)||g.configuredCount<g.visibleChildren.length||g.configuredCount<1||g.configuredCount>100)
        return done('BLOCKED','INVALID_COLUMN_GROUP');
      const r=await canvas.evaluate(inspectCanvasElement,{labels:plan.labels,scan:false,rendered:true,columnGroup:g},{timeout:3000});
      if(!await state())return done('BLOCKED','BINDING_OR_PAGE_CHANGED');
      return {...r,elapsed_ms:Date.now()-started};
    }
    if(plan.headerTool!==undefined){
      if(op!=='rendered')return done('BLOCKED','INVALID_HEADER_TOOL_PLAN',{actions:0});
      return await runHeaderTool(page,host,canvas,plan,state,done);
    }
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
          // Normal Playwright hit-test first. If the center is covered, search
          // bounded viewport points on the same verified event board, not a blind wheel.
          let wheelPoint;
          const hitPoint=point=>handle.evaluate((board,point)=>{
            const r=board.getBoundingClientRect(),ok=(x,y)=>{
              if(x<r.left||x>=r.right||y<r.top||y>=r.bottom||x<0||y<0||x>=innerWidth||y>=innerHeight)return false;
              const h=document.elementFromPoint(x,y);
              return h===board||h?.parentElement===board&&h.tagName==='DIV'&&
                h.classList.contains('kt-canvas-table-slot-wrap')&&h.childElementCount===0&&
                !h.hasAttribute('role')&&!h.hasAttribute('tabindex')&&!h.isContentEditable&&!h.onclick&&
                Array.from(h.childNodes).every(n=>n.nodeType===8||n.nodeType===3&&!n.textContent.trim());
            };
            if(point)return ok(point.x,point.y)?point:null;
            for(const yf of [0.25,0.5,0.75,0.1])for(const xf of [0.25,0.5,0.75,0.1,0.9]){
              const x=r.left+r.width*xf,y=r.top+r.height*yf;
              if(ok(x,y))return {x,y};
            }
            return null;
          },point);
          try{await handle.hover({timeout:1500});}
          catch{
            wheelPoint=await hitPoint(null);
            if(!wheelPoint)return done('BLOCKED','WHEEL_HIT_UNCONFIRMED',{actions});
            if(!await state())return done('BLOCKED','BINDING_OR_PAGE_CHANGED',{actions});
            await page.mouse.move(wheelPoint.x,wheelPoint.y);
            if(!await hitPoint(wheelPoint))return done('BLOCKED','WHEEL_HIT_UNCONFIRMED',{actions});
          }
          if(!await state())return done('BLOCKED','BINDING_OR_PAGE_CHANGED');
          const current=await read();
          const stable=(v)=>v?.wheelOwner&&['viewport','extent','maxX','maxY','fixedLeft','fixedRight','headerHeight','rowHeight','bodyHeight',other].every(k=>v[k]===a[k]);
          if(current.status!=='READY'||!stable(current.rendered)||current.rendered[key]!==a[key])return done('BLOCKED','SCROLL_STATE_CHANGED');
          if(wheelPoint&&!await hitPoint(wheelPoint))return done('BLOCKED','WHEEL_HIT_UNCONFIRMED',{actions});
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
module.exports={inspectCanvas,inspectCanvasElement,inspectHeaderTool};
