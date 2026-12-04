'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {openJournal,mutates}=require('./task-journal.cjs');
function fixture(t){
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'ui-task-'));const journals=[];t.after(()=>{for(const j of journals.reverse())j.close();fs.rmSync(root,{recursive:true,force:true});});
 let calls=0,binding='test-binding',fail=false;
  const session={bindingFingerprint:async()=>binding,command:async c=>{if(mutates(c)){calls++;if(fail)throw Error('interrupted');}return {status:'READY',reason:c.plan?.kind==='assert'?'ASSERTION_MATCHED':c.plan?.kind==='options'?'OPTION_STATES_CONFIRMED':c.plan?.selection?.mode==='state'?'SELECTION_STATE_OBSERVED':'CONFIRMED',actions:mutates(c)?1:0,...(c.action==='interact'&&['assert','options'].includes(c.plan?.kind)?{interaction:{matches:true,actions:0}}:{}),...(c.action==='canvas-probe'&&c.plan?.selection?.mode==='state'?{canvas:{actions:0,selection:{count:0,rowCount:2,all:false}}}:{})};}};
  return {root,session,journals,calls:()=>calls,change:()=>binding='other-binding',fail:()=>fail=true};
}
const action={action:'interact',operation_id:'op-1',plan:{secret:'DO_NOT_PERSIST'}};

test('persist case checkpoints and prevent completed operation replay across resume',async t=>{
 const f=fixture(t);let j=openJournal(f.root,'task-v1');
 await j.dispatch(f.session,{action:'bind'});await j.dispatch(f.session,action);
 await j.dispatch(f.session,{action:'checkpoint',case_id:'TC01',revision:'v1',assertion_id:'a1',status:'PASS',evidence_ref:'evidence/one.md'});
 j.close();j=openJournal(f.root,'task-v1',{resume:true});f.journals.push(j);
 assert.equal(j.state().cases[0].status,'PASS');
 assert.equal((await j.dispatch(f.session,action)).reason,'OPERATION_ALREADY_RECORDED');assert.equal(f.calls(),1);
 assert.ok(!fs.readFileSync(path.join(f.root,'task-v1','events.jsonl'),'utf8').includes('DO_NOT_PERSIST'));
});
test('interrupted action retains unknown intent, readback and explicit reconciliation required',async t=>{
 const f=fixture(t);let j=openJournal(f.root,'task-v1');await j.dispatch(f.session,{action:'bind'});f.fail();
 await assert.rejects(j.dispatch(f.session,action));j.close();j=openJournal(f.root,'task-v1',{resume:true});f.journals.push(j);
 assert.equal(j.state().unknown_operations.length,1);
 assert.equal((await j.dispatch(f.session,{...action,operation_id:'op-2'})).reason,'RECONCILE_UNKNOWN_OPERATION_FIRST');
 const rec={action:'reconcile',operation_id:'op-1',outcome:'UNRESOLVED_SKIP',reason:'UNVERIFIED_STATE'};
 assert.equal((await j.dispatch(f.session,{...rec,evidence_ref:'missing.md'})).reason,'INVALID_RECONCILIATION');
 const unrelated=await j.dispatch(f.session,{action:'control-probe',selectors:['#unrelated']});
 assert.equal((await j.dispatch(f.session,{...rec,outcome:'CONFIRMED_NOT_APPLIED',observation_id:unrelated.observation_id})).reason,'RECONCILIATION_REQUIRES_TARGET_READBACK');
 assert.equal((await j.dispatch(f.session,rec)).reason,'RECONCILIATION_SAVED');
 assert.equal((await j.dispatch(f.session,{...action,operation_id:'op-new'})).reason,'UNRESOLVED_OPERATION_REPLAY');
 assert.equal((await j.dispatch(f.session,action)).reason,'OPERATION_ALREADY_RECORDED');assert.equal(f.calls(),1);
});
test('task identity change and duplicate live owner fail closed',async t=>{
 const f=fixture(t);const j=openJournal(f.root,'task-v1');f.journals.push(j);await j.dispatch(f.session,{action:'bind'});
 assert.throws(()=>openJournal(f.root,'task-v1',{resume:true}),/TASK_OWNER_ALIVE/);
 f.change();assert.equal((await j.dispatch(f.session,{action:'bind'})).reason,'TASK_BINDING_MISMATCH');
 assert.equal((await j.dispatch(f.session,action)).reason,'TASK_BINDING_NOT_VERIFIED');assert.equal(f.calls(),0);
});
test('torn final receipt leaves intent unknown',async t=>{
 const f=fixture(t);let j=openJournal(f.root,'task-v1');await j.dispatch(f.session,{action:'bind'});f.fail();await assert.rejects(j.dispatch(f.session,action));j.close();
 fs.appendFileSync(path.join(f.root,'task-v1','events.jsonl'),'{"type":"receipt"');
 j=openJournal(f.root,'task-v1',{resume:true});f.journals.push(j);assert.equal(j.state().unknown_operations.length,1);
});

test('real process exit leaves fsynced intent and stale owner recoverable',async t=>{
 const {spawnSync}=require('node:child_process'),f=fixture(t);
 const child=spawnSync(process.execPath,['-e',
   "const {openJournal}=require(process.argv[1]);const j=openJournal(process.argv[2],'crash-task');const s={bindingFingerprint:async()=> 'test-binding',command:async c=>{if(c.action==='interact')process.exit(93);return {status:'READY',reason:'BOUND'};}};(async()=>{await j.dispatch(s,{action:'bind'});await j.dispatch(s,{action:'interact',operation_id:'crash-op',plan:{}})})();",
   require.resolve('./task-journal.cjs'),f.root],{timeout:5000});
 assert.equal(child.status,93);
 const j=openJournal(f.root,'crash-task',{resume:true});try{
   assert.deepEqual(j.state().unknown_operations.map(x=>x.id),['crash-op']);
   assert.equal((await j.dispatch(f.session,{action:'interact',operation_id:'crash-op',plan:{}})).reason,'OPERATION_RESULT_UNKNOWN');
   assert.equal(f.calls(),0);
 }finally{j.close();}
});
test('selection click and hover are journaled; read-only selection is not a mutation',async t=>{
 const f=fixture(t),j=openJournal(f.root,'selection-task');f.journals.push(j);await j.dispatch(f.session,{action:'bind'});
 const read={action:'canvas-probe',plan:{selection:{mode:'state',click:false}}};
 assert.equal(mutates(read),false);assert.equal(mutates({action:'canvas-probe',plan:{cellTooltip:{sample:true,hover:true}}}),true);assert.equal(mutates({action:'canvas-probe',plan:{cellCondition:{label:'Metric'}}}),true);
 const c={action:'canvas-probe',operation_id:'selection-op',plan:{selection:{mode:'row',sample:true,click:true,selected:true,beforeCount:0}}};
 assert.equal(mutates(c),true);assert.equal((await j.dispatch(f.session,c)).operation_state,'RECORDED');
 assert.equal((await j.dispatch(f.session,c)).reason,'OPERATION_ALREADY_RECORDED');assert.equal(f.calls(),1);
});

test('runtime evidence is generated by the dispatcher, linked and recovered without raw page data',async t=>{
 const f=fixture(t);
 f.session.command=async c=>c.action==='bind'?{status:'READY',reason:'BOUND'}:
  c.action==='interact'?{status:'READY',reason:'CHECKBOX_STATE_CONFIRMED',interaction:{before:false,checked:true,actions:1,secret:'PRIVATE_CANARY',value:'PRIVATE_VALUE'}}:
  {status:'READY',reason:'GEOMETRY_CONFIRMED',canvas:{columns:{leafCount:3,matches:[{count:1,width:120,label:'PRIVATE_LABEL'}]},selection:{count:1,all:false},pointer:true,observedColor:'#8B60F0',secret:42}};
 let j=openJournal(f.root,'runtime-task');await j.dispatch(f.session,{action:'bind'});
 const a=await j.dispatch(f.session,{action:'interact',operation_id:'check-01',plan:{value:'PRIVATE_COMMAND'}});
 const b=await j.dispatch(f.session,{action:'canvas-probe',plan:{labels:['PRIVATE_LABEL']}});
 assert.equal(a.observation_id,'obs-1');assert.equal(b.observation_id,'obs-2');
 const cp={action:'checkpoint',case_id:'QA-1-a',revision:'1',assertion_id:'a1',status:'PASS',evidence_ref:'evidence/one.md'};
 assert.equal((await j.dispatch(f.session,{...cp,observation_ids:['obs-99']})).reason,'INVALID_OBSERVATION_REFERENCES');
 assert.equal((await j.dispatch(f.session,{...cp,observation_ids:['obs-1','obs-2']})).reason,'CHECKPOINT_SAVED');
 j.close();j=openJournal(f.root,'runtime-task',{resume:true});f.journals.push(j);
 const state=j.state();assert.equal(state.observation_count,2);assert.deepEqual(state.cases[0].observation_ids,['obs-1','obs-2']);
 await j.dispatch(f.session,{action:'bind'});
 assert.equal((await j.dispatch(f.session,{action:'control-probe',selectors:['#private']})).observation_id,'obs-3');
 const text=fs.readFileSync(path.join(f.root,'runtime-task','events.jsonl'),'utf8');
 assert.ok(!text.includes('PRIVATE_'));assert.ok(!text.includes('#private'));
 const events=text.trim().split('\n').map(JSON.parse);
 assert.equal(events[0].type,'journal-version');
 const obs=events.filter(e=>e.type==='observation');
 assert.equal(obs[0].operation_id,'check-01');
 assert.deepEqual(obs[0].receipt.interaction,{actions:1,checked:true,before:false});
 assert.equal(obs[1].receipt.canvas.columns.matches[0].width,120);
 assert.equal(obs[1].receipt.canvas.selection.count,1);
 assert.equal(obs[1].receipt.canvas.pointer,true);
 assert.equal(obs[1].receipt.canvas.observedColor,'#8b60f0');
 const {projectReceipt}=require('./receipt-evidence.cjs');
 assert.deepEqual(projectReceipt({canvas:{pointer:false,observedColor:'PRIVATE_COLOR',raw:'PRIVATE_RAW'}}),{canvas:{pointer:false}});
 assert.ok(obs.every(e=>Number.isSafeInteger(e.elapsed_ms)&&e.elapsed_ms>=0&&/^[a-f0-9]{64}$/.test(e.command_sha256)));
});

test('OPT read-only checks survive unknown operation and preserve new receipt fields without raw text',async t=>{
 const f=fixture(t),j=openJournal(f.root,'opt-readback');f.journals.push(j);
 f.session.command=async c=>{
  if(c.action==='bind')return {status:'READY',reason:'BOUND'};
  if(c.plan.kind==='notice')return {status:'BLOCKED',reason:'NOTICE_NOT_CONFIRMED',interaction:{actions:1,noticeSeen:true,matches:false,actualText:'PRIVATE_NOTICE_CANARY'}};
  if(c.plan.kind==='options')return {status:'READY',reason:'OPTION_STATES_CONFIRMED',interaction:{actions:0,count:2,matchedCount:2,matches:true,labels:['PRIVATE_LABEL']}};
  if(c.plan.kind==='assert')return {status:'READY',reason:'ASSERTION_MATCHED',interaction:{actions:0,matches:true,value:'PRIVATE_VALUE'}};
  throw Error('unexpected fixture command');
 };
 await j.dispatch(f.session,{action:'bind'});
 const n=await j.dispatch(f.session,{action:'interact',operation_id:'notice-1',plan:{kind:'notice',notice:{text:'PRIVATE_EXPECTED'}}});
 assert.equal(n.operation_state,'UNKNOWN');assert.equal(j.state().unknown_operations.length,1);
 for(const kind of ['options','assert']){
  const command={action:'interact',plan:{kind}};
  assert.equal(mutates(command),false);
  const r=await j.dispatch(f.session,command);assert.equal(r.status,'READY');assert.ok(r.observation_id);
  assert.equal(j.state().operation_count,1);
 }
 assert.equal((await j.dispatch(f.session,{action:'reconcile',operation_id:'notice-1',outcome:'UNRESOLVED_SKIP',reason:'UNVERIFIED_STATE'})).reason,'RECONCILIATION_SAVED');
 assert.equal(j.state().unknown_operations.length,0);
 assert.equal((await j.dispatch(f.session,{action:'interact',operation_id:'notice-1',plan:{kind:'notice',notice:{text:'PRIVATE_EXPECTED'}}})).reason,'OPERATION_ALREADY_RECORDED');
 const raw=fs.readFileSync(path.join(f.root,'opt-readback','events.jsonl'),'utf8');assert.ok(!raw.includes('PRIVATE_'));
 const obs=raw.trim().split('\n').map(JSON.parse).filter(e=>e.type==='observation');
 assert.equal(obs.length,3);
 assert.deepEqual(obs[0].receipt.interaction,{actions:1,noticeSeen:true,matches:false});
 assert.deepEqual(obs[1].receipt.interaction,{matchedCount:2,actions:0,count:2,matches:true});
 assert.equal(obs[2].receipt.interaction.matches,true);
 assert.ok(obs.slice(1).every(o=>o.operation_id===undefined));
});

test('frozen plan and scoped observations prevent cross-case reuse and locator-only PASS',async t=>{
 const f=fixture(t),j=openJournal(f.root,'planned');f.journals.push(j);
 const plan={action:'freeze-plan',plan:{manifest_sha256:'a'.repeat(64),case_version:'20261203-v1',cases:[
  {case_id:'A',revision:'1',assertions:['a1','a2','a3']},{case_id:'B',revision:'1',assertions:['b1']}]}};
 assert.equal((await j.dispatch(f.session,plan)).reason,'EXECUTION_PLAN_FROZEN');
 assert.equal((await j.dispatch(f.session,plan)).reason,'INVALID_OR_LATE_EXECUTION_PLAN');
 await j.dispatch(f.session,{action:'bind'});
 const scope={role:'result',case_id:'A',revision:'1',assertion_id:'a1',expected_receipt:{interaction:{matches:true}}};
 const probe=await j.dispatch(f.session,{action:'control-probe',selectors:['#target'],evidence_scope:scope});
 assert.equal(probe.reason,'RESULT_EVIDENCE_REQUIRES_SCOPED_ASSERTION');assert.equal(probe.observation_id,undefined);
 const weak=await j.dispatch(f.session,{action:'interact',plan:{kind:'assert',observationScope:'local'},evidence_scope:{...scope,expected_receipt:{hits:[{count:1}]}}});
 assert.equal(weak.reason,'INVALID_EVIDENCE_SCOPE');
 const r=await j.dispatch(f.session,{action:'interact',plan:{kind:'assert',observationScope:'local'},evidence_scope:scope});
 assert.ok(r.observation_id);
  const raw=fs.readFileSync(path.join(f.root,'planned','events.jsonl'),'utf8').trim().split('\n').map(JSON.parse);

  const observation=raw.find(e=>e.type==='observation'&&e.id===r.observation_id);
  assert.equal(observation.action,'interact');assert.equal(observation.result_source,'scoped-dom-assert');assert.equal(observation.receipt.interaction.matches,true);
  const optionsScope={role:'result',case_id:'A',revision:'1',assertion_id:'a2',expected_receipt:{interaction:{matches:true}}};

 const optionResult=await j.dispatch(f.session,{action:'interact',plan:{kind:'options',scope:'#popup',popup:{selector:'#popup'},popupOwner:[{selector:'#owner'}],options:[{selector:'.option',text:'Choice',selected:true,disabled:false}]},evidence_scope:optionsScope});
 assert.ok(optionResult.observation_id);
 const canvasScope={role:'result',case_id:'A',revision:'1',assertion_id:'a3',expected_receipt:{canvas:{selection:{count:0,rowCount:2,all:false}}}};
  const unsafeCanvas=await j.dispatch(f.session,{action:'canvas-probe',plan:{op:'rendered',scope:'#table',canvas:'canvas',pageMarkers:[{selector:'#page',text:'Module'}],labels:[],scan:false,wheelSelector:'#board',selection:{mode:'state',click:false},scroll:{x:20}},evidence_scope:canvasScope});
  assert.equal(unsafeCanvas.reason,'RESULT_EVIDENCE_REQUIRES_SCOPED_ASSERTION');
  const canvasResult=await j.dispatch(f.session,{action:'canvas-probe',plan:{op:'rendered',scope:'#table',canvas:'canvas',pageMarkers:[{selector:'#page',text:'Module'}],labels:[],scan:false,wheelSelector:'#board',selection:{mode:'state',click:false}},evidence_scope:canvasScope});

 assert.ok(canvasResult.observation_id);
 assert.equal((await j.dispatch(f.session,{action:'checkpoint',case_id:'A',revision:'1',assertion_id:'a2',status:'PASS',evidence_ref:'evidence/events.jsonl',observation_ids:[optionResult.observation_id]})).reason,'CHECKPOINT_SAVED');
 assert.equal((await j.dispatch(f.session,{action:'checkpoint',case_id:'A',revision:'1',assertion_id:'a3',status:'PASS',evidence_ref:'evidence/events.jsonl',observation_ids:[canvasResult.observation_id]})).reason,'CHECKPOINT_SAVED');
 const cp={action:'checkpoint',case_id:'B',revision:'1',assertion_id:'b1',status:'PASS',evidence_ref:'evidence/events.jsonl',observation_ids:[r.observation_id]};
 assert.equal((await j.dispatch(f.session,cp)).reason,'OBSERVATION_SCOPE_MISMATCH');
 assert.equal((await j.dispatch(f.session,{...cp,case_id:'A',assertion_id:'a1'})).reason,'CHECKPOINT_SAVED');
 assert.equal((await j.dispatch(f.session,{...cp,case_id:'A',assertion_id:'extra'})).reason,'UNPLANNED_ASSERTION');
});
test('canonical shared action fingerprint prevents replay after unresolved skip',async t=>{
 const f=fixture(t),j=openJournal(f.root,'canonical-shared');f.journals.push(j);
 const freeze={action:'freeze-plan',plan:{manifest_sha256:'b'.repeat(64),case_version:'20261203-v1',cases:[{case_id:'A',revision:'1',assertions:['a1']}]}};
 assert.equal((await j.dispatch(f.session,freeze)).reason,'EXECUTION_PLAN_FROZEN');
 let attempts=0;
 f.session.command=async c=>{if(c.action==='bind')return {status:'READY',reason:'BOUND'};if(mutates(c)){attempts++;if(attempts===1)throw Error('lost response');}return {status:'READY',reason:'DONE',actions:mutates(c)?1:0};};
 await j.dispatch(f.session,{action:'bind'});
 const first={action:'interact',operation_id:'shared-1',evidence_scope:{role:'shared'},plan:{kind:'activate',scope:'#toolbar',target:{selector:'#refresh',text:'Refresh'},options:{left:1,right:2},expected:[{selector:'#a'},{selector:'#b'}],timeoutMs:1000,waitMs:50,pollIntervalMs:10}};
 await assert.rejects(j.dispatch(f.session,first));
 assert.equal((await j.dispatch(f.session,{action:'reconcile',operation_id:'shared-1',outcome:'UNRESOLVED_SKIP',reason:'UNVERIFIED_STATE'})).reason,'RECONCILIATION_SAVED');
 const events=fs.readFileSync(path.join(f.root,'canonical-shared','events.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
 const intent=events.find(e=>e.type==='intent');assert.equal(intent.action_hash_version,4);assert.equal(intent.action_scope,'shared');assert.match(intent.action_hash,/^[a-f0-9]{64}$/);
  const reordered={action:'interact',operation_id:'shared-2',evidence_scope:{role:'shared'},plan:{pollIntervalMs:999,waitMs:999,timeoutMs:5000,options:{right:2,left:1},target:{text:'Refresh',selector:'#refresh'},scope:'#toolbar',kind:'activate'}};
  assert.equal((await j.dispatch(f.session,reordered)).reason,'UNRESOLVED_OPERATION_REPLAY'); const waitOnly={...first,operation_id:'shared-3',plan:{...first.plan,timeoutMs:9000,waitMs:5000,pollIntervalMs:2000}};
 assert.equal((await j.dispatch(f.session,waitOnly)).reason,'UNRESOLVED_OPERATION_REPLAY');
 assert.equal((await j.dispatch(f.session,{...first,operation_id:'shared-4',plan:{...first.plan,expected:[...first.plan.expected].reverse()}})).reason,'UNRESOLVED_OPERATION_REPLAY');
 assert.equal((await j.dispatch(f.session,{...first,operation_id:'shared-5',evidence_scope:undefined})).reason,'ACTION_SCOPE_REQUIRED');
 assert.equal(attempts,1);
 const independent={action:'interact',operation_id:'independent-1',evidence_scope:{role:'shared'},plan:{kind:'activate',scope:'#toolbar',target:{selector:'#other',text:'Other'}}};
 assert.equal((await j.dispatch(f.session,independent)).reason,'DONE');assert.equal(attempts,2);
});
test('resume rejects malformed versioned action ownership',t=>{
 const f=fixture(t),dir=path.join(f.root,'bad-scope');fs.mkdirSync(dir);
 const plan={manifest_sha256:'c'.repeat(64),case_version:'20261203-v1',cases:[{case_id:'A',revision:'1',assertions:['a1']}]};
 const events=[{type:'journal-version',version:2},{type:'execution-plan',plan},{type:'intent',id:'bad-scope',action_hash:'a'.repeat(64),action_hash_version:2,action_scope:'not-shared',scope:{role:'shared'}}];
  fs.writeFileSync(path.join(dir,'events.jsonl'),events.map(JSON.stringify).join('\n')+'\n');

 assert.throws(()=>openJournal(f.root,'bad-scope',{resume:true}),/JOURNAL_INVALID/);
});

test('read-only result refuses action id, wrong reason and nonzero action receipts',async t=>{
 const f=fixture(t),j=openJournal(f.root,'read-only');f.journals.push(j);
 await j.dispatch(f.session,{action:'freeze-plan',plan:{manifest_sha256:'a'.repeat(64),case_version:'20261203-v1',cases:[{case_id:'A',revision:'1',assertions:['a1']}]}});
 await j.dispatch(f.session,{action:'bind'});
 const c={action:'interact',plan:{kind:'assert',observationScope:'local'},evidence_scope:{role:'result',case_id:'A',revision:'1',assertion_id:'a1',expected_receipt:{interaction:{matches:true}}}};
 assert.equal((await j.dispatch(f.session,{...c,operation_id:'action'})).reason,'RESULT_EVIDENCE_REQUIRES_SCOPED_ASSERTION');
 for(const r of [
  {status:'READY',reason:'NOTICE_CONFIRMED',interaction:{matches:true,actions:1}},
  {status:'READY',reason:'ASSERTION_MATCHED',interaction:{matches:true,actions:1}},
  {status:'READY',reason:'ASSERTION_MATCHED',interaction:{matches:true,actions:0},operation_id:'action'},
  {status:'READY',reason:'ASSERTION_MATCHED',interaction:{matches:true}},
 ]){
  f.session.command=async()=>r;
  const out=await j.dispatch(f.session,c);assert.equal(out.reason,'INVALID_READ_ONLY_RECEIPT');assert.equal(out.observation_id,undefined);
 }
});

test('resume rejects unknown hash versions and out of inventory ownership; legacy unknown allows only reads',async t=>{
 const f=fixture(t),plan={manifest_sha256:'c'.repeat(64),case_version:'20261203-v1',cases:[{case_id:'A',revision:'1',assertions:['a1']}]};
 const base=[{type:'journal-version',version:2},{type:'execution-plan',plan},{type:'binding',hash:'test-binding'}];
 const intent={type:'intent',id:'old',action_hash:'a'.repeat(64),action_hash_version:4,action_scope:'shared',scope:{role:'shared'}};
 const write=(name,events)=>{const dir=path.join(f.root,name);fs.mkdirSync(dir);fs.writeFileSync(path.join(dir,'events.jsonl'),events.map(JSON.stringify).join('\n')+'\n');};
 for(const [i,invalid] of [
  {...intent,action_hash_version:42},
  {...intent,action_scope:'X:1:a1',scope:{role:'action',case_id:'X',revision:'1',assertion_id:'a1'}},
  {...intent,scope:undefined,action_scope:undefined},
 ].entries()){
  const name='invalid-'+i;write(name,[...base,invalid]);assert.throws(()=>openJournal(f.root,name,{resume:true}),/JOURNAL_INVALID/);
 }
 for(const [i,old] of [{type:'intent',id:'old'},{...intent,action_hash_version:2},{...intent,action_hash_version:3}].entries()){
  const name='legacy-'+i;write(name,[...base,old,{type:'reconcile',id:'old',outcome:'UNRESOLVED_SKIP'}]);
  const j=openJournal(f.root,name,{resume:true});f.journals.push(j);
  assert.equal((await j.dispatch(f.session,{action:'control-probe',selectors:['#read']})).status,'READY');
  assert.equal((await j.dispatch(f.session,{action:'interact',operation_id:'new',plan:{kind:'activate',scope:'#scope',target:{selector:'#other'}},evidence_scope:{role:'shared'}})).reason,'UNRESOLVED_OPERATION_REPLAY');
  assert.equal((await j.dispatch(f.session,{action:'interact',operation_id:'no-scope',plan:{}})).reason,'ACTION_SCOPE_REQUIRED');
 }
 assert.equal(f.calls(),0);
});

test('predeclared local before/after observations alone can confirm unknown transition',async t=>{
 const f=fixture(t),j=openJournal(f.root,'recovery');f.journals.push(j);
 let applied=false,clicks=0;
 const target={selector:'#action'},scope='#scope',pageMarkers=[{selector:'#page',text:'Module'}];
 const read=text=>({action:'interact',plan:{kind:'assert',observationScope:'local',scope,target,pageMarkers,expected:[{selector:'#result',text}]}});
 const before=read('Before'),after=read('After');
 f.session.command=async c=>{
   if(c.action==='bind')return {status:'READY',reason:'BOUND'};
   if(c.plan?.kind==='assert'){
     const matches=c.plan.expected[0].text===(applied?'After':'Before');
     return {status:matches?'READY':'BLOCKED',reason:matches?'ASSERTION_MATCHED':'ASSERTION_MISMATCH',interaction:{actions:0,matches}};
   }
   clicks++;applied=true;throw Error('lost response');
 };
 await j.dispatch(f.session,{action:'bind'});
 await assert.rejects(j.dispatch(f.session,{action:'interact',operation_id:'write',plan:{kind:'activate',scope,target,pageMarkers},recovery:{before,after}}));
 assert.equal(clicks,1);
 const wrong=await j.dispatch(f.session,{...after,plan:{...after.plan,scope:'#other'},reconcile_operation_id:'write',reconcile_outcome:'CONFIRMED_APPLIED'});
 assert.equal(wrong.reason,'RECOVERY_READBACK_MISMATCH');
 const a=await j.dispatch(f.session,{...after,reconcile_operation_id:'write',reconcile_outcome:'CONFIRMED_APPLIED'});
 const b=await j.dispatch(f.session,{...before,reconcile_operation_id:'write',reconcile_outcome:'CONFIRMED_NOT_APPLIED'});
 const confirm={action:'reconcile',operation_id:'write',outcome:'CONFIRMED_APPLIED',observation_id:a.observation_id,opposite_observation_id:b.observation_id};
 assert.equal((await j.dispatch(f.session,{...confirm,opposite_observation_id:a.observation_id})).reason,'RECONCILIATION_REQUIRES_TARGET_READBACK');
 assert.equal((await j.dispatch(f.session,confirm)).reason,'RECONCILIATION_SAVED');
 assert.equal(j.state().unknown_operations.length,0);
 assert.equal(clicks,1);
});
test('stale recovery guard prevents competing owner reclamation',t=>{
 const f=fixture(t),{spawnSync}=require('node:child_process'),{acquireLock}=require('./exclusive-lock.cjs');
 const file=path.join(f.root,'stale.lock');
 const child=spawnSync(process.execPath,['-e',"require(process.argv[1]).acquireLock(process.argv[2]);process.exit(0)",require.resolve('./exclusive-lock.cjs'),file],{timeout:5000});
 assert.equal(child.status,0);
 // Inject a competing acquisition precisely while the first one inspects a dead owner.
 const original=fs.readFileSync;let competing=false;
 fs.readFileSync=function(p,...args){if(String(p)===file&&!competing){competing=true;assert.throws(()=>acquireLock(file,{recover:true}),/TASK_OWNER_BUSY/);}return original.call(fs,p,...args);};
 let release;
 try{release=acquireLock(file,{recover:true});assert.equal(competing,true);}
 finally{fs.readFileSync=original;release?.();}
 assert.equal(fs.existsSync(file),false);
});
