'use strict';
const path=require('node:path');
const cp=require('node:child_process');
const readline=require('node:readline');
const {createSession,runLines}=require('./session.cjs');
function resolveChromium(){
  const candidates=[process.env.PLAYWRIGHT_CORE,'playwright-core','playwright'].filter(Boolean);
  try{const root=cp.execSync('npm root -g',{encoding:'utf8',timeout:10000,stdio:['ignore','pipe','ignore']}).trim();candidates.push(path.join(root,'playwright-core'),path.join(root,'@playwright/cli/node_modules/playwright-core'));}catch{}
  for(const p of candidates){try{const m=require(p);if(m.chromium)return m.chromium}catch{}}
  throw Error('PLAYWRIGHT_UNAVAILABLE');
}
if(require.main===module){
  // Only start after the caller has verified scope and obtained authorization.
  // No port fallback, retry, new profile or login injection.
  const session=createSession({connect:()=>resolveChromium().connectOverCDP('chrome',{timeout:60000})});
  const input=readline.createInterface({input:process.stdin,terminal:false});
  runLines(session,input,r=>console.log(JSON.stringify(r))).then(ok=>{if(!ok)process.exitCode=1;}).catch(()=>{console.error('SESSION_FAILED');process.exitCode=1;}).finally(()=>input.close());
}
module.exports={resolveChromium};
