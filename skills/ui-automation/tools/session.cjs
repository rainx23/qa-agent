'use strict';

// Task-scoped connection owner. No implicit reconnect; only EOF/stop releases it.
const { navigate } = require('../candidates/navigation.cjs');
const { interact } = require('../candidates/controls.cjs');
const { inspectCanvas } = require('../candidates/canvas.cjs');
const fs=require('node:fs'),crypto=require('node:crypto');
const {projectReceipt}=require('./receipt-evidence.cjs');
// Only explicit, tested revisions of these project-owned modules can be loaded.
const modulePaths=Object.freeze({
 navigation:['../candidates/navigation.cjs','navigate'],
 controls:['../candidates/controls.cjs','interact'],
 canvas:['../candidates/canvas.cjs','inspectCanvas']
});
function reloadCapability(name,expectedSha){
  if(!Object.hasOwn(modulePaths,name)||!/^([a-f0-9]{64})$/.test(expectedSha||''))return null;
  const [relative,exportName]=modulePaths[name],file=require.resolve(relative);
  const sha=crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  if(sha!==expectedSha)return null;
  const old=require.cache[file];
  delete require.cache[file];
  try{
    const fn=require(file)[exportName];
    if(typeof fn!=='function')throw Error('INVALID_EXPORT');
    return fn;
  }catch(e){delete require.cache[file];if(old)require.cache[file]=old;throw e;}
}
const exact = s => new RegExp('^\\s*' + s.trim().split(/\s+/).map(x=>x.replace(/[.*+?^\x24{}()|[\]\\]/g,'\\$&')).join('\\s+') + '\\s*$');
const str = (s,n=300) => typeof s==='string' && s.trim().length>0 && s.length<=n;
const marker = m => m && str(m.selector) && ((str(m.text,120)&&m.value===undefined)||(str(m.value,120)&&m.text===undefined));
const envMarkers = b => Array.isArray(b.environment)?b.environment:[b.environment];
const originOK = s => {try{return str(s)&&['https:','http:'].includes(new URL(s).protocol)&&new URL(s).origin===s}catch{return false}};
// Exact, public structural vocabulary. Format/regex filtering of arbitrary
// page-derived class names or custom tag names is not a privacy boundary.
const structureVocabulary=Object.freeze({
  tags:['a','article','aside','button','canvas','div','fieldset','form','h1','h2','h3','header','i','img','input','label','li','main','nav','ol','option','p','section','select','span','table','tbody','td','textarea','th','thead','tr','ul'],
  classes:['el-button','el-input','el-input__inner','el-input__suffix','el-select','el-select-dropdown','el-select-dropdown__item','el-select__caret','el-checkbox','el-checkbox__input','el-checkbox__label','el-radio','el-radio__input','el-radio__label','el-dialog','el-dialog__wrapper','el-dialog__title','el-message-box','el-message','el-message--success','el-message--error','el-message--warning','el-popover','el-dropdown','el-dropdown-menu','el-dropdown-menu__item','el-tabs','el-tabs__item','el-form','el-form-item','el-form-item__label','el-date-editor','el-date-picker','el-date-range-picker','el-date-table','el-range-input','el-picker-panel','el-pagination','el-table','el-tag','el-tooltip','is-active','is-selected','selected','is-disabled','is-checked','is-indeterminate','is-expanded','is-opened','is-start','is-end','available','disabled','prev-month','next-month','start-date','end-date','active','readonly']
});
function createSession({connect, runNavigation=navigate, loadCapability=reloadCapability, leaseRoot}) {
  const capabilities={navigation:runNavigation,controls:interact,canvas:inspectCanvas};
  let lease,leaseId;
  let browser, page, binding, attempts=0, seq=0, stopped=false, started=false, detachVerified=false;
  const alive=()=>!!browser && browser.isConnected();
  const state=()=>({seq:++seq,connect_attempts:attempts,connected:alive(),bound:alive()&&!!binding&&!!page&&!page.isClosed(),pid:process.pid});
  const reply=(status,reason,extra={})=>({...state(),status,reason,...extra});
  async function start(){
    if(started||stopped)return reply('BLOCKED','START_ALREADY_USED');
    started=true;attempts++;
    try{browser=await connect();return alive()?reply('READY','CONNECTED'):reply('BLOCKED','CONNECT_FAILED');}
    catch(e){
      const message=String(e?.message??'');
      const category=e?.name==='TimeoutError'||/timeout|timed out/i.test(message)?'TIMEOUT':
        /ECONNREFUSED/i.test(message)?'REFUSED':
        /denied|unauthorized|403|user rejected/i.test(message)?'DENIED':
        /PLAYWRIGHT_UNAVAILABLE/.test(message)?'DEPENDENCY_UNAVAILABLE':'UNKNOWN';
      return reply('BLOCKED','CONNECT_FAILED',{category});
    }
  }
  const valueCount=async(p,m)=>p.locator(m.selector).filter({visible:true}).evaluateAll((es,v)=>es.filter(e=>e.tagName==='INPUT'&&['text','search'].includes(e.type)&&e.value===v).length,m.value);
  const matches=async(p,m)=>m.value!==undefined?(await valueCount(p,m))===1:await p.locator(m.selector).filter({visible:true,hasText:exact(m.text)}).count()===1;
  async function valid(p,b){
    if(!p||p.isClosed()||new URL(p.url()).origin!==b.origin)return false;
    for(const m of envMarkers(b))if(!await matches(p,m))return false;
    return await matches(p,b.identity);
  }
  async function acquirePage(p){
    if(!leaseRoot)return true; // isolated programmatic fixtures; CLI always supplies a root
    if(lease)return page===p;
    let cdp;
    try{
      cdp=await p.context().newCDPSession(p);
      const info=await cdp.send('Target.getTargetInfo');
      const target=info?.targetInfo?.targetId;
      if(typeof target!=='string'||!target.length)return false;
      const fs=require('node:fs'),path=require('node:path');
      fs.mkdirSync(leaseRoot,{recursive:true});
      const hash=crypto.createHash('sha256').update(target).digest('hex');
      lease=require('./exclusive-lock.cjs').acquireLock(path.join(leaseRoot,hash+'.lock'),{recover:true,kind:'PAGE'});
      leaseId=hash;return true;
    }catch{return false;}
    finally{if(cdp)await cdp.detach().catch(()=>{});}
  }
  async function command(c){
    try{
      if(stopped)return reply('BLOCKED','STOPPED');
      if(!c||typeof c!=='object')return reply('BLOCKED','INVALID_COMMAND');
      if(c.action==='status')return reply(alive()?'READY':'BLOCKED',alive()?'SESSION_STATE':'CONNECTION_LOST');
      if(!alive())return reply('BLOCKED','CONNECTION_LOST');
      if(c.action==='probe'){
        // Bounded, read-only discovery at an explicitly authorized origin.
        // Only compare caller-supplied values; never return page text, URL, raw input values or DOM.
        const labels=c.labels??[],values=c.values??[];
        if(!originOK(c.origin)||!Array.isArray(labels)||!Array.isArray(values)||labels.length+values.length<1||labels.length+values.length>24||!labels.every(x=>str(x,120))||!values.every(x=>marker(x)&&x.value!==undefined))return reply('BLOCKED','INVALID_PROBE');
        if(binding&&c.origin!==binding.origin)return reply('BLOCKED','PROBE_ORIGIN_MISMATCH');
        if(binding&&!await valid(page,binding))return reply('BLOCKED','BINDING_CHANGED');
        const found=[];
        for(const ctx of browser.contexts())for(const p of ctx.pages()){
          if(page&&p!==page)continue;
          if(p.isClosed()||new URL(p.url()).origin!==c.origin)continue;
          if(found.length>=8)return reply('BLOCKED','TOO_MANY_CANDIDATES');
          const hits=[];
          for(const label of labels){
            const l=p.getByText(label,{exact:true}).filter({visible:true});
            const n=await l.count();
            const structures=n>0&&n<=3?await l.evaluateAll((es,v)=>es.map(e=>{
              const chain=[];for(let i=0;e&&i<4;i++,e=e.parentElement){
                const tag=e.tagName.toLowerCase();
                chain.push({tag:v.tags.includes(tag)?tag:'other',classes:v.classes.filter(x=>e.classList.contains(x)).slice(0,5),selected:e.getAttribute('aria-selected')==='true'||e.getAttribute('aria-checked')==='true'});
              }return chain;
            }),structureVocabulary):[];hits.push({count:n,structures});
          }
          const valueHits=[];for(const m of values)valueHits.push({count:await valueCount(p,m)});
          found.push({hits,valueHits});
        }
        return reply('READY','PROBE_COMPLETE',{candidates:found});
      }
      if(c.action==='bind-environment'){
        // Bind the authorized ERP browser page independently of its current business module.
        // Optional pageMarkers may disambiguate multiple pages, but must not require the target module to be open.
        // The origin and identity text remain inside this process and are never returned.
        binding=undefined;
        const environment=c.environment, pageMarkers=c.pageMarkers??[], identitySelector=c.identitySelector;
        if(c.origin!==undefined&&!originOK(c.origin))return reply('BLOCKED','INVALID_BINDING');
        if(!Array.isArray(environment)||environment.length<1||environment.length>4||
          !environment.every(m=>m&&str(m.selector)&&m.value!==undefined&&str(m.value,120))||
          !Array.isArray(pageMarkers)||pageMarkers.length>4||
          !pageMarkers.every(marker)||!str(identitySelector))return reply('BLOCKED','INVALID_BINDING');
        const eligible=[];let scanned=0;
        for(const ctx of browser.contexts())for(const p of ctx.pages()){
          if(page&&p!==page)continue;
          if(++scanned>32)return reply('BLOCKED','TOO_MANY_CANDIDATES',{scanned_pages:scanned});
          if(p.isClosed())continue;
          let origin;try{origin=new URL(p.url()).origin}catch{continue}
          if(!originOK(origin)||(c.origin!==undefined&&origin!==c.origin))continue;
          let ok=true;
          for(const m of environment)if(await valueCount(p,m)!==1){ok=false;break}
          if(!ok)continue;
          for(const m of pageMarkers)if(!await matches(p,m)){ok=false;break}
          if(!ok)continue;
          const identity=p.locator(identitySelector).filter({visible:true});
          if(await identity.count()!==1)continue;
          const identityText=(await identity.innerText({timeout:1000})).trim();
          if(!str(identityText,120))continue;
          eligible.push({page:p,origin,identity:{selector:identitySelector,text:identityText}});
          if(eligible.length>1)break;
        }
        if(eligible.length!==1)return reply('BLOCKED',eligible.length?'TARGET_NOT_UNIQUE':'TARGET_NOT_FOUND',{matches:eligible.length});
        if(!await acquirePage(eligible[0].page))return reply('BLOCKED','PAGE_LEASE_UNAVAILABLE');
        page=eligible[0].page;
        binding={origin:eligible[0].origin,environment,identity:eligible[0].identity};
        return reply('READY','TARGET_BOUND',{matches:1,environment_markers:environment.length,page_markers:pageMarkers.length,identity_matches:1});
      }
      if(c.action==='bind'){
        // A failed re-check must not permit operations with the old binding.
        binding=undefined;
        const b=c.binding;
        if(!b||!originOK(b.origin)||envMarkers(b).length<1||envMarkers(b).length>4||!envMarkers(b).every(marker)||!marker(b.identity)||b.identity.value!==undefined)return reply('BLOCKED','INVALID_BINDING');
        const eligible=[];
        for(const ctx of browser.contexts())for(const p of ctx.pages()){
          if(page&&p!==page)continue;
          if(await valid(p,b))eligible.push(p);
        }
        if(eligible.length!==1)return reply('BLOCKED','TARGET_NOT_UNIQUE',{matches:eligible.length});
        if(!await acquirePage(eligible[0]))return reply('BLOCKED','PAGE_LEASE_UNAVAILABLE');
        page=eligible[0];binding=b;
        return reply('READY','TARGET_BOUND',{matches:1});
      }
      if(c.action==='reload-capability'){
        if(!page||!binding||!await valid(page,binding))return reply('BLOCKED','TARGET_NOT_BOUND_OR_CHANGED');
        if(typeof c.name!=='string'||!Object.hasOwn(capabilities,c.name)||typeof c.sha256!=='string'||!/^[a-f0-9]{64}$/.test(c.sha256))return reply('BLOCKED','INVALID_CAPABILITY_REVISION');
        const fn=await loadCapability(c.name,c.sha256);
        if(typeof fn!=='function')return reply('BLOCKED','CAPABILITY_REVISION_MISMATCH');
        capabilities[c.name]=fn;
        return reply('READY','CAPABILITY_RELOADED',{capability:c.name,sha256:c.sha256});
      }
      if(c.action==='navigate'){
        if(!page||!binding)return reply('BLOCKED','TARGET_NOT_BOUND');
        if(!await valid(page,binding))return reply('BLOCKED','BINDING_CHANGED');
        if(!c.plan||typeof c.plan!=='object')return reply('BLOCKED','INVALID_PLAN');
        const r=await capabilities.navigation(page,{...c.plan,origin:binding.origin,identity:binding.identity},()=>valid(page,binding));
        if(!await valid(page,binding))return reply('BLOCKED','BINDING_CHANGED_AFTER_ACTION',{actions:r.actions});
        return reply(r.status,r.reason,{navigation:projectReceipt(r)});
      }
      if(c.action==='control-probe'){
        if(!page||!binding)return reply('BLOCKED','TARGET_NOT_BOUND');
        if(!await valid(page,binding))return reply('BLOCKED','BINDING_CHANGED');
        if(!Array.isArray(c.selectors)||!c.selectors.length||c.selectors.length>16||!c.selectors.every(x=>str(x)))return reply('BLOCKED','INVALID_PROBE');
        const hits=[];
        for(const selector of c.selectors){
          const l=page.locator(selector).filter({visible:true});
          const count=await l.count();
          const structures=count>0&&count<=8?await l.evaluateAll((es,v)=>es.map(e=>({
            tag:v.tags.includes(e.tagName.toLowerCase())?e.tagName.toLowerCase():'other',
            classes:v.classes.filter(x=>e.classList.contains(x)).slice(0,6),
            readonly:e.hasAttribute('readonly'),
            disabled:!!e.closest('[disabled],.is-disabled,[aria-disabled="true"]'),
            expanded:e.getAttribute('aria-expanded')==='true'
          })),structureVocabulary):[];
          hits.push({count,structures});
        }
        if(!await valid(page,binding))return reply('BLOCKED','BINDING_CHANGED');
        return reply('READY','CONTROL_PROBE_COMPLETE',{hits});
      }
      if(c.action==='canvas-probe'){
        if(!page||!binding)return reply('BLOCKED','TARGET_NOT_BOUND');
        if(!await valid(page,binding))return reply('BLOCKED','BINDING_CHANGED');
        const r=await capabilities.canvas(page,c.plan,()=>valid(page,binding));
        return reply(r.status,r.reason,{canvas:projectReceipt(r)});
      }
      if(c.action==='interact'){
        if(!page||!binding)return reply('BLOCKED','TARGET_NOT_BOUND');
        if(!await valid(page,binding))return reply('BLOCKED','BINDING_CHANGED');
        const r=await capabilities.controls(page,c.plan,()=>valid(page,binding));
        if(!await valid(page,binding))return reply('BLOCKED','BINDING_CHANGED_AFTER_ACTION',{actions:r.actions});
        return reply(r.status,r.reason,{interaction:projectReceipt(r)});
      }
      return reply('BLOCKED','UNKNOWN_COMMAND');
    }catch{return reply('BLOCKED','ACTION_OR_STATE_ERROR');}
  }
  async function stop(){
    if(stopped)return detachVerified?reply('READY','ALREADY_STOPPED'):reply('BLOCKED','DETACH_UNVERIFIED');
    stopped=true;
    binding=undefined;
    if(browser){try{await browser.close()}catch{return reply('BLOCKED','DETACH_UNVERIFIED')}}
    if(alive())return reply('BLOCKED','DETACH_UNVERIFIED');
    if(lease){try{lease();lease=undefined;}catch{return reply('BLOCKED','PAGE_LEASE_RELEASE_UNVERIFIED');}}
    detachVerified=true;
    return reply('READY','STOPPED');
  }
  const bindingFingerprint=async()=>{try{return binding&&await valid(page,binding)?crypto.createHash('sha256').update(JSON.stringify(leaseId?{binding,leaseId}:binding)).digest('hex'):null;}catch{return null;}};
  return {start,command,stop,bindingFingerprint,localReceipt:r=>reply(r.status,r.reason,r)};
}
async function runLines(session,input,emit,journal){
  let ok=false, final;
  try{
    const initial=await session.start();emit(initial);
    if(initial.status==='READY'){
      for await(const line of input){
        let c;try{c=JSON.parse(line)}catch{emit(await session.command(null));continue}
        if(c?.action==='stop')break;
        const r=await (journal?journal.dispatch(session,c):session.command(c));
        emit(r.seq===undefined?session.localReceipt(r):r);
      }
      ok=true;
    }
  }finally{final=await session.stop();emit(final)}
  return ok&&final.status==='READY';
}
module.exports={createSession,runLines};
