'use strict';
const path=require('node:path');
const cp=require('node:child_process');
const readline=require('node:readline');
const {createSession,runLines}=require('./session.cjs');
function resolveChromium(){
  const candidates=[process.env.PLAYWRIGHT_CORE,'playwright-core','playwright'].filter(Boolean);
  const find=paths=>{for(const p of paths){try{const m=require(p);if(m.chromium)return m.chromium}catch{}}};
  const local=find(candidates);if(local)return local;
  try{const root=cp.execSync('npm root -g',{encoding:'utf8',timeout:10000,stdio:['ignore','pipe','ignore']}).trim();
    const global=find([path.join(root,'playwright-core'),path.join(root,'@playwright/cli/node_modules/playwright-core')]);if(global)return global;}catch{}
  throw Error('PLAYWRIGHT_UNAVAILABLE');
}
if(require.main===module){
  // Only start after the caller has verified scope and obtained authorization.
  // No port fallback, retry, new profile or login injection.
  const args=process.argv.slice(2);
  let journal;
  if(args.length){
    if(args[0]!=='--task-id'||!args[1]||!(args.length===2||args.length===3&&args[2]==='--resume'))throw Error('INVALID_TASK_ARGS');
    journal=require('./task-journal.cjs').openJournal(path.resolve(__dirname,'../../../.qa-work/ui-execution'),args[1],{resume:args[2]==='--resume'});
  }
  const session=createSession({connect:()=>resolveChromium().connectOverCDP('chrome',{timeout:60000}),leaseRoot:path.resolve(__dirname,'../../../.qa-work/ui-page-leases')});
  const input=readline.createInterface({input:process.stdin,terminal:false});
  runLines(session,input,r=>console.log(JSON.stringify(r)),journal).then(ok=>{if(!ok)process.exitCode=1;}).catch(()=>{console.error('SESSION_FAILED');process.exitCode=1;}).finally(()=>{input.close();journal?.close();});
}
module.exports={resolveChromium};
