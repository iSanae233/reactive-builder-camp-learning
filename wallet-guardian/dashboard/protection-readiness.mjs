import { assessObserverHealth,estimateBudget,DEFAULT_REACTION_GAS } from './fee-budget.mjs';

// This summarizes a verified snapshot; it must never claim an EOA is protected.
// Current lock state remains independent of whether future observations are possible.
export function protectionReadiness(snapshot,quote=null,assumedGas=DEFAULT_REACTION_GAS){
  if(!snapshot)return {code:'unverified',title:'Awaiting verification',tone:'unknown',detail:'Link and refresh an observer to verify its chain state.',monitor:'Unverified',assets:'No verified test vault'};
  let health;
  try{health=assessObserverHealth(snapshot,quote,{assumedGas});}
  catch{health=assessObserverHealth(snapshot,null);quote=null;}
  let budget=null;
  if(quote)try{budget=estimateBudget(snapshot,quote,assumedGas);}catch{}
  const stopped=['debt','stopped','empty','cleanup-pending'].includes(health.code);
  const low=['funding-low','quota-low'].includes(health.code);
  const monitor=stopped?'Unavailable':low?'Limited capacity':'Active flag verified';
  const vault=snapshot.vault;
  if(vault?.locked)return {code:'held',title:'Protective hold active',tone:'high',detail:'Verified isolated test vault withdrawals are held. Owner review is required before release. '+health.text,monitor,assets:BigInt(vault.balance)>0n?'Funded test vault held':'Empty test vault held',budget};
  if(stopped)return {code:health.code,title:'Monitoring requires attention',tone:'high',detail:health.text,monitor,assets:vault?'Test vault not held':'Alert-only observer',budget};
  if(!vault)return {code:'alert-only',title:'Reactive risk monitoring',tone:low?'review':'info',detail:'Reactive records risk decisions only. '+health.text,monitor,assets:'Monitored wallet · no asset authority',budget};
  if(BigInt(vault.balance)===0n)return {code:'unfunded',title:'Vault is empty',tone:'review',detail:'Monitoring is configured, but no isolated test assets are deposited. '+health.text,monitor,assets:'Empty test vault',budget};
  if(!budget||low||BigInt(budget.estimatedQuotaShortfallWei??'0')>0n)return {code:'limited',title:'Protection capacity limited',tone:'review',detail:'The test vault is funded, but future High decisions require successful Reactive execution. '+health.text,monitor,assets:'Funded test vault available',budget};
  return {code:'armed',title:'Test vault guard configured',tone:'info',detail:'Funded test vault; active flag, no debt and estimated budget checked. Future delivery is not guaranteed.',monitor,assets:'Funded test vault available',budget};
}
