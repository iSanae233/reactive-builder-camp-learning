import { open, readFile, rename, unlink, mkdir } from 'node:fs/promises';
import { dirname } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { freshState,validateState } from './engine.mjs';
export const recipientFingerprint=(token,chatId)=>createHash('sha256').update(token.split(':')[0]+':'+chatId).digest('hex');
export async function acquireStateLock(path){
  await mkdir(dirname(path),{recursive:true,mode:0o700});
  const lock=path+'.lock';
  let fd;
  try{fd=await open(lock,'wx',0o600);}catch(error){if(error.code==='EEXIST')throw Error('Notifier state is locked. Stop the other worker before retrying.');throw error;}
  try{
    await fd.writeFile(String(process.pid)+'\n');
    await fd.close();
  }catch(error){await fd.close().catch(()=>{});await unlink(lock).catch(()=>{});throw error;}
  return async()=>{await unlink(lock);};
}
export async function loadNotifierState(path,recipient){
  try{
    const text=await readFile(path,'utf8');
    if(text.length>2_000_000)throw Error('Notifier state exceeds size limit');
    return validateState(JSON.parse(text),recipient);
  }catch(error){if(error.code==='ENOENT')return freshState(recipient);throw error;}
}
export async function saveNotifierState(path,state){
  validateState(state,state.recipient);
  const temp=path+'.'+randomUUID()+'.tmp';
  let file;
  try{
    file=await open(temp,'wx',0o600);
    await file.writeFile(JSON.stringify(state,null,2)+'\n');
    await file.sync();
    await file.close();file=null;
    await rename(temp,path);
  }finally{if(file)await file.close().catch(()=>{});await unlink(temp).catch(()=>{});}
}
