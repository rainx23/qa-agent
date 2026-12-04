'use strict';

// Local task receipt journal. Stores only explicit non-sensitive references and
// bounded outcome codes; never command arguments, business values or raw DOM.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const id=s=>typeof s==='string'&&/^[A-Za-z0-9][A-Za-z0-9_.-]{0,119}$/.test(s);
const code=s=>typeof s==='string'&&/^[A-Z][A-Z0-9_]{0,95}$/.test(s);
const canonical=v=>Array.isArray(v)?v.map(canonical):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).filter(k=>v[k]!==undefined).sort().map(k=>[k,canonical(v[k])])):v;
const digest=v=>crypto.createHash('sha256').update(JSON.stringify(canonical(v))??'undefined').digest('hex');
const timingOnly=new Set(['timeoutMs','waitMs','waitForMs','waitAfterMs','waitIntervalMs','pollMs','pollIntervalMs','delayMs','settleMs','settleDelayMs','sleepMs']);
// v4 identifies the operation, not the verification contract. Preserve ordered
// action sequences and target/value parameters. Earlier digests cannot be
// translated without the original command, so unresolved legacy writes fail closed.
const verificationOnly=new Set(['expected','absent','before','pageMarkers','observationScope','busy','notice','beforeCount','beforeState','expectedState','filterExpected','popupOwner','remaining','markers']);
const actionIdentity=v=>Array.isArray(v)?v.map(actionIdentity):v&&typeof v==='object'?Object.fromEntries(Object.keys(v).filter(k=>!timingOnly.has(k)&&!verificationOnly.has(k)&&v[k]!==undefined).sort().map(k=>[k,actionIdentity(v[k])])):v;
const pick=(v,keys)=>Object.fromEntries(keys.filter(k=>v?.[k]!==undefined).map(k=>[k,v[k]]));
// Match the actual controls.visible locator contract: value is only used by
// state checks, not for choosing a click target. Normalize exact-text whitespace.
const locator=v=>({...pick(v,['selector']),...(typeof v?.text==='string'?{text:v.text.trim().replace(/\s+/g,' ')}:{})});
const popupState=v=>({...locator(v),...pick(v,['value'])});
function operationIdentity(c){
  const p=c.plan??{};
  if(c.action==='interact'){
    const base={scope:p.scope,target:locator(p.target)};
    switch(p.kind){
      case 'activate':case 'notice':case 'query':case 'return':
        return {...base,kind:'click'};
      case 'close':
        return {...base,kind:'click',popup:popupState(p.popup),popupTitle:locator(p.popupTitle)};
      case 'open':return {...base,kind:p.triggerMode??'click'};
      case 'fill':case 'date':return {...base,kind:'fill',value:p.value,commit:p.commit};
      case 'select':case 'toggle':return {...base,kind:'option',popup:locator(p.popup),option:locator(p.option),selected:p.selected,triggerMode:p.triggerMode??'click'};
      case 'check':return {...base,kind:'check',selected:p.selected};
      case 'reorder':return {...base,kind:'reorder',list:p.list,itemSelector:p.itemSelector,direction:p.direction};
      case 'calendar':return {...base,kind:'calendar',calendar:pick(p.calendar,['mode','month','toMonth','day','dayTextSelector'])};
      default:return actionIdentity(p);
    }
  }
  if(c.action==='navigate'){
    const step=x=>({...pick(x,['scope','level']),target:locator(x?.target),parentScope:x?.parentReady?.scope});
    const s=p.search;
    return {origin:p.origin,search:s?{...step(s),...pick(s,['input','inputScope','keyword']),open:s.open?{scope:s.open.scope,target:locator(s.open.target),popup:locator(s.open.popup)}:undefined}:undefined,
      workspaceReset:p.workspaceReset?pick(p.workspaceReset,['tabSelector','closeSelector']):undefined,steps:Array.isArray(p.steps)?p.steps.map(step):undefined,reuseOnly:p.reuseOnly===true};
  }
  return actionIdentity(p);
}
const evidence=s=>typeof s==='string'&&s.length<=240&&/^[A-Za-z0-9_.\/-]+$/.test(s)&&!s.startsWith('/')&&!s.split('/').includes('..');
const {projectReceipt}=require('./receipt-evidence.cjs');
const statuses=new Set(['PASS','FAIL','BLOCKED','MANUAL','PENDING','UNCONFIRMED','IGNORE']);
const sha=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
function validPlan(p){
  return p&&sha(p.manifest_sha256)&&/^\d{8}-v[1-9]\d*$/.test(p.case_version)&&
    Array.isArray(p.cases)&&p.cases.length>0&&p.cases.length<=1000&&new Set(p.cases.map(c=>c?.case_id)).size===p.cases.length&&
    p.cases.every(c=>c&&id(c.case_id)&&id(c.revision)&&Array.isArray(c.assertions)&&c.assertions.length>0&&c.assertions.length<=100&&
      new Set(c.assertions).size===c.assertions.length&&c.assertions.every(a=>id(a)&&a!=='case-final'));
}
function expectedProjection(v){
  if(!v||typeof v!=='object'||Array.isArray(v))return false;
  const projected=projectReceipt(v);
  if(JSON.stringify(canonical(v))!==JSON.stringify(canonical(projected)))return false;
  if(Object.keys(projected).length===1&&projected.interaction&&Object.keys(projected.interaction).length===1&&projected.interaction.matches===true)return true;
  const selection=projected.canvas?.selection;
  return Object.keys(projected).length===1&&projected.canvas&&Object.keys(projected.canvas).length===1&&selection&&
    Object.keys(selection).length>0&&Object.keys(selection).every(k=>['count','rowCount','all'].includes(k))&&
    (!Object.hasOwn(selection,'count')||Number.isInteger(selection.count)&&selection.count>=0&&selection.count<=1000)&&
    (!Object.hasOwn(selection,'rowCount')||Number.isInteger(selection.rowCount)&&selection.rowCount>=0&&selection.rowCount<=1000)&&
    (!Object.hasOwn(selection,'all')||typeof selection.all==='boolean');
}
function resultEvidenceKind(c){
  if(!c||mutates(c))return null;
  const p=c?.plan;

  if(c?.action==='interact'&&p?.kind==='assert'&&['local','page'].includes(p.observationScope))return 'scoped-dom-assert';
  if(c?.action==='interact'&&p?.kind==='options'&&p.scope===p.popup?.selector&&Array.isArray(p.popupOwner)&&p.popupOwner.length>0&&Array.isArray(p.options)&&p.options.length>0)return 'scoped-dom-assert';
  if(c?.action==='canvas-probe'&&p?.op==='rendered'&&p.scan===false&&p.selection?.mode==='state'&&p.selection.click===false&&
     Object.keys(p.selection).every(k=>['mode','click'].includes(k))&&typeof p.wheelSelector==='string'&&p.wheelSelector.length>0)return 'scoped-canvas-selection';
  return null;
}
function readOnlyReceipt(c,r){
  const kind=resultEvidenceKind(c);
  const inner=kind==='scoped-canvas-selection'?r?.canvas:r?.interaction;
  const reason=kind==='scoped-canvas-selection'?'SELECTION_STATE_OBSERVED':c.plan.kind==='options'?'OPTION_STATES_CONFIRMED':'ASSERTION_MATCHED';
  const zeroActions=v=>!v||typeof v!=='object'||Object.entries(v).every(([k,x])=>k==='actions'?x===0:zeroActions(x));
  return !!kind&&r?.status==='READY'&&r.reason===reason&&inner?.actions===0&&
    (inner.reason===undefined||inner.reason===reason)&&zeroActions(r)&&
    r.operation_id===undefined&&r.operation_state===undefined&&
    (kind==='scoped-canvas-selection'?!!inner.selection:inner.matches===true);
}
function scopeValid(scope,plan){
  if(!scope||!['action','result','shared'].includes(scope.role))return false;
  if(scope.role==='shared')return Object.keys(scope).length===1;
  const c=plan.cases.find(c=>c.case_id===scope.case_id);
  return !!c&&c.revision===scope.revision&&c.assertions.includes(scope.assertion_id)&&
    Object.keys(scope).every(k=>['role','case_id','revision','assertion_id','expected_receipt'].includes(k))&&
    (scope.role==='result'?expectedProjection(scope.expected_receipt):scope.expected_receipt===undefined);
}

function mutates(c){
  return c?.action==='navigate'||c?.action==='interact'&&!['assert','options'].includes(c.plan?.kind)||
    c?.action==='canvas-probe'&&(c.plan?.scroll!==undefined||c.plan?.click!==undefined||c.plan?.headerTool?.click===true||c.plan?.selection?.click===true||c.plan?.cellCondition!==undefined||c.plan?.cellTooltip?.hover===true||c.plan?.op==='scroll');
}
function openJournal(root,taskId,{resume=false}={}){
  if(!id(taskId))throw Error('INVALID_TASK_ID');
  const dir=path.join(root,taskId);fs.mkdirSync(dir,{recursive:true});
  const file=path.join(dir,'events.jsonl'),lock=path.join(dir,'owner.lock');
  const unlock=require('./exclusive-lock.cjs').acquireLock(lock,{recover:resume,kind:'TASK'});
  let stream,closed=false;
  const release=()=>{if(closed)return;closed=true;try{if(stream!==undefined)fs.closeSync(stream);}finally{unlock();}};
  try{
    if(fs.existsSync(file)!==resume)throw Error(resume?'TASK_NOT_FOUND':'TASK_ALREADY_EXISTS');
    const ops=new Map(),cases=new Map(),observations=new Map();let binding,executionPlan;
    const apply=e=>{
      if(e.type==='execution-plan'){if(executionPlan||!validPlan(e.plan)||ops.size||observations.size||cases.size)throw Error('JOURNAL_INVALID');executionPlan=e.plan;}
      else if(e.type==='binding')binding=e.hash;
      else if(e.type==='intent'){
        const scope=e.scope??{};
        const version=e.action_hash_version;
        if(version!==undefined&&version!==2&&version!==3&&version!==4)throw Error('JOURNAL_INVALID');
        if(e.scope!==undefined&&(!executionPlan||!scopeValid(scope,executionPlan)||scope.role==='result'))throw Error('JOURNAL_INVALID');
        if((version===3||version===4)&&executionPlan&&e.scope===undefined)throw Error('JOURNAL_INVALID');
        if(version!==undefined){
          const expectedScope=e.scope===undefined?undefined:scope.role==='shared'?'shared':`${scope.case_id}:${scope.revision}:${scope.assertion_id}`;
          if(!sha(e.action_hash)||e.action_scope!==expectedScope)throw Error('JOURNAL_INVALID');
        }
        if(ops.has(e.id)||[...ops.values()].some(o=>o.state==='UNRESOLVED_SKIP'&&
          (o.actionHashVersion!==4||version!==4||o.actionHash===e.action_hash||
          o.scope?.role==='action'&&scope.role==='action'&&o.scope.case_id===scope.case_id&&o.scope.assertion_id===scope.assertion_id)))throw Error('JOURNAL_INVALID');
        ops.set(e.id,{id:e.id,hash:e.hash,state:'UNKNOWN',recovery:e.recovery,actionHash:e.action_hash,actionHashVersion:e.action_hash_version,actionScope:e.action_scope,scope:e.scope});
      }
      else if(e.type==='receipt'){const o=ops.get(e.id);if(!o)throw Error('JOURNAL_INVALID');Object.assign(o,{state:e.state,status:e.status,reason:e.reason,actions:e.actions});}

      else if(e.type==='reconcile'){const o=ops.get(e.id);if(!o||o.state!=='UNKNOWN')throw Error('JOURNAL_INVALID');Object.assign(o,{state:e.outcome,evidence_ref:e.evidence_ref});}
      else if(e.type==='journal-version'){if(e.version!==2)throw Error('JOURNAL_INVALID');}
      else if(e.type==='observation'){if(observations.has(e.id))throw Error('JOURNAL_INVALID');observations.set(e.id,e);}
      else if(e.type==='case')cases.set(e.case_id+'|'+e.revision+'|'+e.assertion_id,e);
      else throw Error('JOURNAL_INVALID');
    };
    if(resume){
      const raw=fs.readFileSync(file);
      // A crash can tear only the final append. Preserve preceding fsynced
      // intents; a torn receipt leaves the operation UNKNOWN, never replayed.
      const end=raw.lastIndexOf(10)+1;
      for(const line of raw.subarray(0,end).toString('utf8').split('\n').filter(Boolean))apply(JSON.parse(line));
      if(end!==raw.length)fs.truncateSync(file,end);
    }
    stream=fs.openSync(file,'a');
    const append=e=>{const event={...e,at:new Date().toISOString()};fs.writeFileSync(stream,JSON.stringify(event)+'\n');fs.fsyncSync(stream);apply(event);};
    if(!resume)append({type:'journal-version',version:2});
    const result=(status,reason,extra={})=>({status,reason,...extra});
    const capture=(c,r,started,recovery)=>{
      const observation_id='obs-'+(observations.size+1);
      const kind=['navigate','interact','canvas-probe','control-probe'].includes(c.action)?c.action:'other';
      const source=c.evidence_scope?.role==='result'?resultEvidenceKind(c):null;
      append({type:'observation',id:observation_id,action:kind,...(id(c.operation_id)?{operation_id:c.operation_id}:{}),command_sha256:digest(c),elapsed_ms:Date.now()-started,...recovery,...(executionPlan&&c.evidence_scope?{scope:c.evidence_scope}:{}),...(source?{result_source:source}:{}),receipt:projectReceipt(r)});
      return {...r,observation_id};
    };

    const state=()=>({cases:[...cases.values()].map(({at,type,...v})=>v),unknown_operations:[...ops.values()].filter(o=>o.state==='UNKNOWN').map(({hash,...v})=>v),operation_count:ops.size,observation_count:observations.size});
    async function dispatch(session,c){
      if(c?.action==='resume-state')return result('READY','TASK_STATE',state());
      if(c?.action==='freeze-plan'){
        if(executionPlan||ops.size||observations.size||cases.size||!validPlan(c.plan))return result('BLOCKED','INVALID_OR_LATE_EXECUTION_PLAN');
        // Keep only the formal baseline and assertion identifiers, not business values.
        const plan={manifest_sha256:c.plan.manifest_sha256,case_version:c.plan.case_version,cases:c.plan.cases.map(x=>({case_id:x.case_id,revision:x.revision,assertions:x.assertions}))};
        append({type:'execution-plan',plan});return result('READY','EXECUTION_PLAN_FROZEN');
      }
      if(c?.action==='checkpoint'){
        if(!id(c.case_id)||!id(c.revision)||!id(c.assertion_id)||!statuses.has(c.status)||!evidence(c.evidence_ref)||c.reason!==undefined&&!code(c.reason))
          return result('BLOCKED','INVALID_CHECKPOINT');
        if(c.observation_ids!==undefined&&(!Array.isArray(c.observation_ids)||c.observation_ids.length>64||new Set(c.observation_ids).size!==c.observation_ids.length||!c.observation_ids.every(v=>observations.has(v))))return result('BLOCKED','INVALID_OBSERVATION_REFERENCES');
        if(executionPlan){
          const planned=executionPlan.cases.find(x=>x.case_id===c.case_id);
          if(!planned||planned.revision!==c.revision||c.assertion_id!=='case-final'&&!planned.assertions.includes(c.assertion_id))return result('BLOCKED','UNPLANNED_ASSERTION');
          if(c.status==='IGNORE'&&c.reason!=='USER_EXCLUDED')return result('BLOCKED','IGNORE_REQUIRES_USER_EXCLUSION');
          for(const oid of c.observation_ids??[]){
            const sc=observations.get(oid).scope;
            if(!sc||sc.role!=='shared'&&(sc.case_id!==c.case_id||sc.revision!==c.revision||c.assertion_id!=='case-final'&&sc.assertion_id!==c.assertion_id))
              return result('BLOCKED','OBSERVATION_SCOPE_MISMATCH');
          }
        }
        append({type:'case',case_id:c.case_id,revision:c.revision,assertion_id:c.assertion_id,status:c.status,evidence_ref:c.evidence_ref,...(c.reason?{reason:c.reason}:{}),...(c.observation_ids?{observation_ids:c.observation_ids}:{})});
        return result('READY','CHECKPOINT_SAVED');
      }
      if(['bind','bind-environment'].includes(c?.action)){
        const r=await session.command(c);
        if(r.status!=='READY')return r;
        const hash=await session.bindingFingerprint();
        if(!hash||binding&&hash!==binding)return result('BLOCKED','TASK_BINDING_MISMATCH');
        if(!binding)append({type:'binding',hash});
        return r;
      }
      if(c?.action==='reconcile'){
        const o=ops.get(c.operation_id);
        if(!o||o.state!=='UNKNOWN'||!['CONFIRMED_APPLIED','CONFIRMED_NOT_APPLIED','UNRESOLVED_SKIP'].includes(c.outcome)||
           c.evidence_ref!==undefined&&c.evidence_ref!=='events.jsonl')
          return result('BLOCKED','INVALID_RECONCILIATION');
        if(!binding||await session.bindingFingerprint()!==binding)return result('BLOCKED','TASK_BINDING_NOT_VERIFIED');
        if(c.outcome==='UNRESOLVED_SKIP'){
          if(!code(c.reason))return result('BLOCKED','SKIP_REASON_REQUIRED');
        }else{
          const ob=observations.get(c.observation_id),opposite=observations.get(c.opposite_observation_id);
          const latest=outcome=>[...observations.values()].filter(x=>x.recovery_for===o.id&&x.recovery_outcome===outcome).at(-1);
          if(latest(c.outcome)!==ob||latest(c.outcome==='CONFIRMED_APPLIED'?'CONFIRMED_NOT_APPLIED':'CONFIRMED_APPLIED')!==opposite)
            return result('BLOCKED','RECONCILIATION_REQUIRES_TARGET_READBACK');

          if(!ob||ob.recovery_for!==o.id||ob.recovery_outcome!==c.outcome||ob.receipt.status!=='READY'||
             ob.receipt.interaction?.matches!==true||!o.recovery||
             !opposite||opposite.recovery_for!==o.id||opposite.recovery_outcome===c.outcome||
             opposite.receipt.reason!=='ASSERTION_MISMATCH'||opposite.receipt.interaction?.matches!==false)
            return result('BLOCKED','RECONCILIATION_REQUIRES_TARGET_READBACK');
        }
        append({type:'reconcile',id:c.operation_id,outcome:c.outcome,evidence_ref:'events.jsonl',
          ...(c.outcome==='UNRESOLVED_SKIP'?{reason:c.reason}:{observation_id:c.observation_id,opposite_observation_id:c.opposite_observation_id})});
        return result('READY','RECONCILIATION_SAVED');
      }
      if(c?.evidence_scope?.role==='result'&&(!resultEvidenceKind(c)||c.operation_id!==undefined))
        return result('BLOCKED','RESULT_EVIDENCE_REQUIRES_SCOPED_ASSERTION');
      if(c?.evidence_scope!==undefined&&(!executionPlan||!scopeValid(c.evidence_scope,executionPlan)))return result('BLOCKED','INVALID_EVIDENCE_SCOPE');

      const action=mutates(c);
      if(action&&executionPlan&&!c.evidence_scope)return result('BLOCKED','ACTION_SCOPE_REQUIRED');
      if(['control-probe','canvas-probe','interact','navigate','reload-capability'].includes(c?.action)&&(!binding||await session.bindingFingerprint()!==binding))
        return result('BLOCKED','TASK_BINDING_NOT_VERIFIED');
      if(!action){
        let recovery;
        if(c.reconcile_operation_id!==undefined){
          const o=ops.get(c.reconcile_operation_id),outcome=c.reconcile_outcome;
          const expected=outcome==='CONFIRMED_APPLIED'?o?.recovery?.after:outcome==='CONFIRMED_NOT_APPLIED'?o?.recovery?.before:null;
          if(!o||o.state!=='UNKNOWN'||!expected||expected!==digest({action:c.action,plan:c.plan}))
            return result('BLOCKED','RECOVERY_READBACK_MISMATCH');
          recovery={recovery_for:o.id,recovery_outcome:outcome};
        }
        const started=Date.now(),r=await session.command(c);
        const readback=['control-probe','canvas-probe'].includes(c?.action)||
          c?.action==='interact'&&['assert','options'].includes(c.plan?.kind);
        if(c.evidence_scope?.role==='result'&&r.status==='READY'&&!readOnlyReceipt(c,r))return result('BLOCKED','INVALID_READ_ONLY_RECEIPT');
        return readback?capture(c,r,started,recovery):r;
      }
      if(!id(c.operation_id))return result('BLOCKED','OPERATION_ID_REQUIRED');
      const hash=digest(c),previous=ops.get(c.operation_id);
      if(previous)return result('BLOCKED',previous.hash!==hash?'OPERATION_ID_CONFLICT':previous.state==='UNKNOWN'?'OPERATION_RESULT_UNKNOWN':'OPERATION_ALREADY_RECORDED',{operation_state:previous.state,recorded_status:previous.status,recorded_reason:previous.reason});
      if([...ops.values()].some(o=>o.state==='UNKNOWN'))return result('BLOCKED','RECONCILE_UNKNOWN_OPERATION_FIRST');
      const actionHash=digest({action:c.action,plan:operationIdentity(c)});
      const actionScope=c.evidence_scope?.role==='shared'?'shared':c.evidence_scope?.role==='action'?
        `${c.evidence_scope.case_id}:${c.evidence_scope.revision}:${c.evidence_scope.assertion_id}`:undefined;
      if([...ops.values()].some(o=>o.state==='UNRESOLVED_SKIP'&&(o.actionHashVersion!==4||o.actionHash===actionHash||
          o.scope?.role==='action'&&o.scope.case_id===c.evidence_scope?.case_id&&o.scope.assertion_id===c.evidence_scope?.assertion_id)))
        return result('BLOCKED','UNRESOLVED_OPERATION_REPLAY');
      let recovery;
      if(c.recovery!==undefined){
        const b=c.recovery?.before,a=c.recovery?.after,plan=c.plan;
        const validRead=x=>c.action==='interact'&&x?.action==='interact'&&x.plan?.kind==='assert'&&x.plan.observationScope==='local'&&
          x.plan.scope===plan.scope&&digest(x.plan.target)===digest(plan.target)&&digest(x.plan.pageMarkers)===digest(plan.pageMarkers);
        if(!validRead(b)||!validRead(a)||digest(b)===digest(a))return result('BLOCKED','INVALID_RECOVERY_PLAN');
        // A confirmed transition requires a proven prior state and a distinct
        // after state that is not already present. Readbacks are local and read-only.
        let started=Date.now();const before=await session.command(b);
        const prior=capture(b,before,started,{recovery_preflight_for:c.operation_id,recovery_state:'before'});
        started=Date.now();const after=await session.command(a);
        const alternative=capture(a,after,started,{recovery_preflight_for:c.operation_id,recovery_state:'after'});
        if(before.status!=='READY'||before.interaction?.matches!==true||
          after.reason!=='ASSERTION_MISMATCH'||after.interaction?.matches!==false)
          return result('BLOCKED','RECOVERY_PRECONDITION_NOT_CONFIRMED');
        recovery={before:digest({action:b.action,plan:b.plan}),after:digest({action:a.action,plan:a.plan}),before_observation:prior.observation_id,after_observation:alternative.observation_id};
      }
      append({type:'intent',id:c.operation_id,hash,action_hash:actionHash,action_hash_version:4,...(actionScope?{action_scope:actionScope}:{}),...(recovery?{recovery}:{}),...(executionPlan&&c.evidence_scope?{scope:c.evidence_scope}:{})});
      const started=Date.now(),r=await session.command(c);
      const actions=r.actions??r.navigation?.actions??r.interaction?.actions??r.canvas?.actions;
      const uncertain=r.status!=='READY'&&(actions!==0);
      append({type:'receipt',id:c.operation_id,state:uncertain?'UNKNOWN':'RECORDED',status:code(r.status)?r.status:'BLOCKED',reason:code(r.reason)?r.reason:'UNCLASSIFIED',...(Number.isSafeInteger(actions)&&actions>=0?{actions}:{})});
      return capture(c,{...r,operation_id:c.operation_id,operation_state:uncertain?'UNKNOWN':'RECORDED'},started);
    }
    let busy=false;
    return {dispatch:async(session,c)=>{if(busy)return result('BLOCKED','COMMAND_IN_PROGRESS');busy=true;try{return await dispatch(session,c);}finally{busy=false;}},state,close:release};
  }catch(e){release();throw e;}
}
module.exports={openJournal,mutates};
