import { normalizeAddress } from './model.mjs';
export const accountKey=p=>`${p.chainId}:${normalizeAddress(p.address)}`;
const BLOCK=/^(0|[1-9]\d{0,77})$/;
function valid(check){
  return check&&typeof check.block==='string'&&BLOCK.test(check.block)&&
    (check.kind==='delegated'?/^0x[0-9a-f]{40}$/.test(check.target):['empty','other-code'].includes(check.kind)&&check.target===undefined);
}
export function validateAccountChecks(checks,profiles){
  if(checks===undefined)return [];
  if(!Array.isArray(checks)||checks.length>50)throw new Error('Invalid local account snapshots');
  const keys=new Set(profiles.filter(p=>[1,11155111].includes(p.chainId)).map(accountKey));
  const seen=new Set();
  for(const entry of checks){
    if(!entry||!keys.has(entry.key)||seen.has(entry.key)||!valid(entry.latest)||!Array.isArray(entry.changes)||entry.changes.length>20||
       entry.changes.some(c=>!valid(c)||BigInt(c.block)>BigInt(entry.latest.block)))throw new Error('Invalid account snapshot history');
    seen.add(entry.key);
  }
  return checks;
}
const same=(a,b)=>a?.kind===b.kind&&a?.target===b.target;
export function mergeAccountCheck(state,profile,check){
  const checks=validateAccountChecks(state.accountChecks,state.profiles);
  if(![1,11155111].includes(profile.chainId)||!valid(check))throw new Error('Invalid account snapshot');
  const key=accountKey(profile);
  if(!state.profiles.some(p=>accountKey(p)===key))throw new Error('Unknown wallet');
  const old=checks.find(c=>c.key===key);
  if(old&&BigInt(check.block)<BigInt(old.latest.block))throw new Error('Account snapshot block moved backwards');
  const changed=!old||!same(old.latest,check);
  const next={key,latest:check,changes:(changed?[check,...(old?.changes??[])]:old.changes).slice(0,20)};
  return {state:{...state,accountChecks:[next,...checks.filter(c=>c.key!==key)]},newDelegation:!!old&&changed&&check.kind==='delegated'};
}
