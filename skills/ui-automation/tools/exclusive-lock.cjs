'use strict';
const fs=require('node:fs'),crypto=require('node:crypto');
// A short exclusive acquisition guard prevents competing stale-owner recovery.
// A crash while holding the guard fails closed; an operator must confirm the
// guard owner has terminated before clearing it. Never guess a stale PID.
function acquireLock(file,{recover=false,kind='TASK'}={}){
 const guard=file+'.guard',token=crypto.randomUUID(),owner=JSON.stringify({pid:process.pid,token});
 const busy=()=>Error(kind+'_OWNER_BUSY');
 let fd;
 try{fd=fs.openSync(guard,'wx');}catch(e){if(e.code==='EEXIST')throw busy();throw e;}
 try{
  fs.writeFileSync(fd,owner);fs.fsyncSync(fd);fs.closeSync(fd);fd=undefined;
  if(fs.existsSync(file)){
   if(!recover)throw Error(kind+'_OWNER_EXISTS');
   const raw=fs.readFileSync(file,'utf8');let pid;
   try{const p=JSON.parse(raw);pid=typeof p==='number'?p:p.pid;}catch{throw Error(kind+'_OWNER_UNKNOWN');}
   if(!Number.isSafeInteger(pid)||pid<=0)throw Error(kind+'_OWNER_UNKNOWN');
   try{process.kill(pid,0);throw Error(kind+'_OWNER_ALIVE');}catch(e){if(e.code!=='ESRCH')throw e;}
   fs.unlinkSync(file);
  }
  const f=fs.openSync(file,'wx');try{fs.writeFileSync(f,owner);fs.fsyncSync(f);}finally{fs.closeSync(f);}
 }finally{if(fd!==undefined)fs.closeSync(fd);fs.unlinkSync(guard);}
 let released=false;
 return ()=>{
  if(released)return;released=true;
  if(fs.readFileSync(file,'utf8')!==owner)throw Error(kind+'_OWNER_CHANGED');
  fs.unlinkSync(file);
 };
}
module.exports={acquireLock};
