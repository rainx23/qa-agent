'use strict';

// Project-owned receipt projection: only structural fields explicitly known
// from navigation, control and canvas adapters. No command values, selectors,
// DOM, labels, URLs, credentials, arbitrary nested fields or screenshots.
const enums=new Set(['none','other','asc','desc','closed','open','left','center','right']);
const nums=['left','right','top','bottom','min','max','delta','columnIndex','verticalCount','horizontalCount','nodes','click','clickStop','matchedCount','actions','elapsed_ms','count','rowCount','leafCount','width','beforeWidth','index','fromIndex','toIndex','parentIndex','configuredCount','visibleCount','rowIndex','beforeCount','afterCount','offsetX','offsetY','maxX','maxY','fixedLeftWidth','fixedRightWidth','columnMatches','columnWidth','columnLeft','visibleLeft','visibleRight','scrollX','scrollY','maxScrollWidth','maxScrollHeight','selectionColumns','x','y','height','viewport','extent','fixedLeft','fixedRight','headerHeight','rowHeight','bodyHeight','scaleX','scaleY'];
const bools=['expectedMatches','surfaceChanged','stateChanged','errorVisible','stayed','tooltipVisible','matchedTarget','atEdge','truncated','handlerMatches','hasListener','masked','columnPointer','originAligned','inViewport','hitBoard','hitCanvas','withinBoard','passiveSlot','noticeSeen','checked','indeterminate','disabled','before','all','available','uniqueChildren','membership','adjacent','otherItemsUnchanged','filterMatches','empty','matches','semanticMatch','wheelOwner','selected','readonly','expanded','pointer'];
const objects=['columnBox','rowBox','cellBox','rowMatch','grid','allowedDelta','linkFacts','navigation','interaction','canvas','columns','rendered','group','selection','filterResult','point','scroll','geometry','capabilities','before','after','headerTool'];
const arrayObjects=['trace','matches','hits','structures'];
const arrayNums=['vertical','horizontal','childIndices','requestedTooltipColumns'];
const num=v=>typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<=1e9;
function project(v,depth=0){
  if(!v||typeof v!=='object'||Array.isArray(v)||depth>5)return {};
  const out={};
  for(const k of nums)if(num(v[k])||k==='width'&&v[k]===null)out[k]=v[k];
  for(const k of bools)if(typeof v[k]==='boolean')out[k]=v[k];
  for(const k of ['pointer','disabled'])if(num(v[k]))out[k]=v[k];
  if(typeof v.observedColor==='string'&&/^#[0-9a-f]{6}$/i.test(v.observedColor))out.observedColor=v.observedColor.toLowerCase();
  for(const k of ['toolState','beforeState','group'])if(enums.has(v[k]))out[k]=v[k];
  const fixed={semanticMatch:['TOOLTIP','SORT_METADATA','FILTER_METADATA','COLLAPSE_METADATA'],mode:['local_sample','explicit'],
    phase:['validate','operate','verify','search','steps','final','workspace-reset','reuse'],
    state:['READY','REUSED','ABSENT','CLOSED'],level:['module-search','workspace-tab','business-tab','page-menu','detail-tab'],
    step:['final','module','workspace-tab']};
  for(const [k,values] of Object.entries(fixed))if(values.includes(v[k]))out[k]=v[k];
  if(Number.isSafeInteger(v.step)&&v.step>=0&&v.step<=1000)out.step=v.step;

  for(const k of objects){const child=project(v[k],depth+1);if(Object.keys(child).length)out[k]=child;}
  for(const k of arrayObjects)if(Array.isArray(v[k]))out[k]=v[k].slice(0,32).map(x=>project(x,depth+1));
  for(const k of arrayNums)if(Array.isArray(v[k])&&v[k].length<=(['vertical','horizontal'].includes(k)?128:32)&&v[k].every(num))out[k]=v[k];
  // Only adapter-generated reason/status codes; never include arbitrary strings
  // from page data. The producer is the fixed trusted session implementation.
  for(const k of ['status','reason'])if(typeof v[k]==='string'&&/^[A-Z][A-Z0-9_]{0,95}$/.test(v[k]))out[k]=v[k];
  return out;
}
module.exports={projectReceipt:project};
