// A deterministic presentation replay. No wallet, storage, or chain RPC calls.
import {makeProfile,formatTokenAmount} from './personal.mjs';
import {makeAllowanceRecoveryPlan,validateRecoveryPlan} from './allowance-recovery.mjs';
import {recoveryReadiness,recoverySteps} from './recovery-workspace.mjs';
import {normalizeAddress} from './model.mjs';
const address=n=>'0x'+BigInt(n).toString(16).padStart(40,'0');
const hash=n=>'0x'+BigInt(n).toString(16).padStart(64,'0');
export const RECOVERY_DEMO_SCENARIOS=[
 {id:'ready',label:'Ready'}, {id:'callback',label:'Callback pending'}, {id:'recovered',label:'Recovered'},
 {id:'revoked',label:'Allowance revoked'}, {id:'expired',label:'Expired'}, {id:'unavailable',label:'RPC unavailable'},
 {id:'replacement',label:'Replacement blocked'}
];
export function recoveryDemoState(scenario='ready',now=Date.now()){
 if(!RECOVERY_DEMO_SCENARIOS.some(s=>s.id===scenario))throw Error('Unknown replay scenario');
 const profile=makeProfile({name:'Demo Hot Wallet',address:address(1),chainId:11155111,token:address(2),tokenName:'DEMO',decimals:18,transferLimit:'1',allowanceLimit:'1',unfamiliarSpenderHigh:true,trustedRecipients:'',trustedSpenders:'',autoSync:false});
 const plan=makeAllowanceRecoveryPlan(profile,{kind:'cold',address:address(3),chainId:11155111},{maxAmount:'5',hours:24,now:Math.floor(now/1000)});
 const source={guardian:address(5),armed:true,activated:true,cancelled:false,recovered:false,allowance:'5000000000000000000',ownerBalance:'12000000000000000000',coldBalance:'0',protectedAmount:'0',policyHash:hash(7),debt:'0',reserves:'0',balance:'20000000000000000',sourceBlock:'512'};
 const engine={address:address(4),guardian:address(5),active:true,remaining:'1',policyHash:hash(7),debt:'0',reserves:'0',balance:'150000000000000000',block:'512'};
 const snapshot={checkedAt:now,source,engine,errors:{}};
 const timeline=[{stage:'Source',title:'Configured Transfer / Approval signal',detail:'Synthetic token event; no real transaction',state:'waiting'},{stage:'Reactive',title:'Rule and callback request',detail:'onlySystem, filtering, deduplication and quota',state:'waiting'},{stage:'Guardian',title:'Fixed Cold Wallet recovery',detail:'Both callback identities, expiry and cap are checked',state:'waiting'}];
 if(['callback','recovered'].includes(scenario)){
  timeline[0].state='complete';timeline[0].title='Approval above the configured limit';timeline[1].state='complete';timeline[1].title='Callback request accepted';timeline[1].detail='A request is not proof that tokens moved';
  engine.active=false;engine.remaining='0';
 }
 if(scenario==='recovered'){
  source.recovered=true;source.armed=false;source.protectedAmount='5000000000000000000';source.allowance='0';source.ownerBalance='7000000000000000000';source.coldBalance=source.protectedAmount;
  timeline[2].state='complete';timeline[2].title='5 DEMO recovered to the fixed Cold Wallet';timeline[2].detail='7 DEMO remain outside this instance’s cap; one successful recovery closes it';
 }
 if(scenario==='revoked')source.allowance='0';
 if(scenario==='expired')plan.config.expiresAt=String(Math.floor(now/1000)-1);
 if(scenario==='unavailable'){snapshot.engine=null;snapshot.errors.engine='Simulated Lasna RPC outage';}
 const readiness=recoveryReadiness(plan,snapshot,{now});
 if(scenario==='callback')Object.assign(readiness,{code:'pending',title:'Awaiting callback result',detail:'The request was accepted. No successful recovery result has been observed in this replay.'});
 if(scenario==='replacement')Object.assign(readiness,{code:'blocked',title:'Replacement needs cleanup',detail:'The previous Guardian is still armed with 5 DEMO allowance. Close it and revoke its permission before the next instance can be authorized.'});
 return {scenario,profile,plan,snapshot,readiness,timeline,steps:recoverySteps({plan,reactive:address(4),guardian:address(5)},snapshot),synthetic:true};
}
const TX=/^0x[0-9a-f]{64}$/i;
export function recoveryRunSummary(data){
 if(!['wallet-guardian.recovery-testnet-run.v1','wallet-guardian.recovery-testnet-run.v2'].includes(data?.schema)||data.sourceChainId!==11155111||data.reactiveChainId!==5318007||!Array.isArray(data.transactions)||data.transactions.length>30)throw Error('Invalid testnet preparation record');
 if(data.schema==='wallet-guardian.recovery-testnet-run.v2'&&(data.engineVersion!=='AllowanceGuardianReactiveV2'||!Number.isInteger(data.quota)||data.quota<1||data.quota>100||!Number.isInteger(data.eventBudget)||data.eventBudget<data.quota||data.eventBudget>1000))throw Error('Invalid V2 version or budgets');
 const plan=validateRecoveryPlan(data.plan,{allowExpired:true});
 if(plan.config.watched!==normalizeAddress(data.owner)||plan.config.token!==normalizeAddress(data.token)||plan.config.coldWallet!==normalizeAddress(data.coldWallet))throw Error('Deployment identity mismatch');
 if(!Number.isFinite(Date.parse(data.preparedAt)))throw Error('Invalid preparation time');
 const transactions=data.transactions.map(t=>{
  if(!TX.test(t.hash)||![11155111,5318007].includes(t.chainId)||typeof t.action!=='string'||t.action.length>60)throw Error('Invalid deployment transaction');
  return {hash:t.hash.toLowerCase(),chainId:t.chainId,action:t.action,receiptStatus:t.receiptStatus};
 });
 let title='Prepared · awaiting wallet confirmations',stage='prepared';
 const engine=transactions.find(t=>t.action==='deploy-engine'&&t.chainId===5318007&&t.receiptStatus==='0x1');
 const guardian=transactions.find(t=>t.action==='deploy-guardian'&&t.chainId===11155111&&t.receiptStatus==='0x1');
 if(engine&&data.engine?.runtimeVerified===true){title='Lasna engine deployed · setup incomplete';stage='engine-deployed';}
 if(guardian&&engine&&data.guardian?.runtimeVerified===true){title='Both contracts deployed · activation not established';stage='contracts-deployed';}
 if(data.status==='verified'){
  const actions=[['trigger',11155111],['react',5318007],['recover',11155111]];
  if(data.verification?.matchedSource!==true||data.verification?.recovered!==true||!/^\d+$/.test(data.verification?.protectedAmount??'')||(BigInt(data.verification.protectedAmount)===0n||BigInt(data.verification.protectedAmount)>BigInt(plan.config.maxRecovery))||!actions.every(([action,chain])=>transactions.some(t=>t.action===action&&t.chainId===chain&&t.receiptStatus==='0x1'))||stage!=='contracts-deployed')throw Error('A completed run requires matching successful source, Reactive and target evidence');
  stage='verified';title='Recorded testnet recovery verified';
 }
 return {title,stage,engineVersion:data.engineVersion??'AllowanceGuardianReactive',eventBudget:data.eventBudget,plan,transactions,preparedAt:data.preparedAt,owner:plan.config.watched,coldWallet:plan.config.coldWallet,token:plan.config.token,quota:data.quota,verification:data.verification,cleanup:data.cleanup,timing:data.timing,engineEstimate:data.deploymentEstimates?.engine??null,guardianEstimate:data.deploymentEstimates?.guardian??null};
}
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
export function mountRecoveryDemo(){
 const controls=document.getElementById('demo-recovery-scenarios');if(!controls)return {reset(){}};
 const health=document.getElementById('demo-recovery-health'),timeline=document.getElementById('demo-recovery-timeline'),setup=document.getElementById('demo-recovery-setup');
 let scenario='ready';
 function render(){
  const model=recoveryDemoState(scenario),s=model.snapshot.source,fmt=n=>n===null||n===undefined?'Unknown':formatTokenAmount(n,18)+' DEMO';
  for(const b of controls.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.scenario===scenario));
  health.dataset.state=model.readiness.code;health.replaceChildren(el('span','Synthetic replay · no funds or wallet permissions','demo-recovery-kind'),el('h3',model.readiness.title),el('p',model.readiness.detail));
  const metrics=el('dl',undefined,'recovery-metrics');
  const values=scenario==='recovered'?[['Recovered in this replay',fmt(s.protectedAmount)],['Still in Hot Wallet',fmt(s.ownerBalance)],['Remaining observations',model.snapshot.engine?.remaining??'Unknown']]:[['Within current permission',fmt(model.readiness.coverage)],['Outside current coverage',fmt(model.readiness.remaining)],['Remaining observations',model.snapshot.engine?.remaining??'Unknown']];
  for(const [label,value]of values){const d=el('div');d.append(el('dt',label),el('dd',value));metrics.append(d);}health.append(metrics);
  timeline.replaceChildren();for(const x of model.timeline){const row=el('div',undefined,'demo-recovery-stage');row.dataset.state=x.state;row.append(el('span',x.state==='complete'?'✓':'○','recovery-step-number'),el('small',x.stage),el('strong',x.title),el('p',x.detail));timeline.append(row);}
  setup.replaceChildren();for(const [i,step]of model.steps.entries()){const row=el('li');row.append(el('span',step.complete?'✓':String(i+1)),el('strong',step.label),el('small',step.complete?'Replay: complete':'Replay: not active'));setup.append(row);}
 }
 for(const item of RECOVERY_DEMO_SCENARIOS){const button=el('button',item.label);button.type='button';button.dataset.scenario=item.id;button.setAttribute('aria-pressed','false');button.onclick=()=>{scenario=item.id;render();};controls.append(button);}
 async function refreshRecord(){
  const box=document.getElementById('demo-recovery-testnet-record');box.replaceChildren(el('p','Reading the saved deployment record…'));
  try{
   const response=await fetch('../recovery-testnet-run.json',{cache:'no-store'});if(!response.ok)throw Error('No preparation record');const data=recoveryRunSummary(await response.json());
   box.replaceChildren(el('span','Actual testnet run · '+(data.engineVersion==='AllowanceGuardianReactiveV2'?'V2':'V1')+' saved record','demo-recovery-kind'),el('h3',data.title),el('p','Prepared '+new Date(data.preparedAt).toLocaleString()+'. The replay above is synthetic and does not change this deployment status.'));
   if(data.stage==='verified'){
    const proof=el('div',undefined,'recovery-proof-result');proof.append(el('h4',formatTokenAmount(data.verification.protectedAmount,18)+' CAMP recovered'),el('p','One successful recovery completed. This deployment is no longer protecting new activity.'));
    if(/^\d+$/.test(data.verification.coldBalanceBefore??'')&&/^\d+$/.test(data.verification.coldBalanceAfter??''))proof.append(el('p','Cold Wallet: '+formatTokenAmount(data.verification.coldBalanceBefore,18)+' → '+formatTokenAmount(data.verification.coldBalanceAfter,18)+' CAMP'));
    if(Number.isInteger(data.timing?.sourceToRecoverySeconds)&&data.timing.sourceToRecoverySeconds>=0)proof.append(el('p','Source → recovery: '+data.timing.sourceToRecoverySeconds+' seconds by block timestamps in this run; not a latency guarantee.'));
    if(data.engineVersion==='AllowanceGuardianReactiveV2'&&data.verification.totalBudgetAutoStopVerified===true)proof.append(el('p','V2 total event budget: '+data.verification.eventsRemainingAfterStop+'. Risk decisions remaining: '+data.verification.riskRemainingAfterStop+'. Monitoring stopped; subscriptions cleaned up.'));
    proof.append(el('p',data.cleanup?.selfRevocation==='verified'?'Test self-allowance cleared. Guardian allowance was consumed by recovery.':'Test cleanup not verified in this record.'));box.append(proof);
   }
   const primaryActions=['trigger','react','recover'];
   const appendTx=(container,tx)=>{const a=el('a',tx.action+' · '+(tx.receiptStatus==='0x1'?'successful receipt recorded':'not confirmed'));a.href=(tx.chainId===5318007?'https://lasna.reactscan.net/tx/':'https://sepolia.etherscan.io/tx/')+tx.hash;a.target='_blank';a.rel='noopener noreferrer';container.append(a);};
   for(const action of primaryActions){const tx=data.transactions.find(t=>t.action===action);if(tx)appendTx(box,tx);}
   const scope=el('dl',undefined,'recovery-policy-grid');for(const [label,value]of [['Owner',data.owner],['CAMP token',data.token],['Fixed Cold Wallet',data.coldWallet],['Recovery cap',formatTokenAmount(data.plan.config.maxRecovery,18)+' CAMP'],['Expires',new Date(Number(data.plan.config.expiresAt)*1000).toLocaleString()],[data.engineVersion==='AllowanceGuardianReactiveV2'?'Initial risk quota':'Observation quota',String(data.quota)],...(data.engineVersion==='AllowanceGuardianReactiveV2'?[['Initial event budget',String(data.eventBudget)]]:[])]){const d=el('div');d.append(el('dt',label),el('dd',value));scope.append(d);}box.append(scope);
   for(const [name,quote] of [['Lasna engine',data.engineEstimate],['Sepolia Guardian',data.guardianEstimate]])if(quote&&/^\d+$/.test(quote.gasPlusFundingWei??''))box.append(el('p',name+': estimated deployment gas + initial funding '+formatTokenAmount(quote.gasPlusFundingWei,18)+' '+(name==='Lasna engine'?'lREACT':'Sepolia ETH')+'. Wallet gas costs may change.'));
   const history=el('details',undefined,'demo-recovery-history');history.append(el('summary','Deployment, setup and cleanup receipts'));for(const tx of data.transactions.filter(t=>!primaryActions.includes(t.action)))appendTx(history,tx);box.append(history);
   if(data.stage!=='verified')box.append(el('p','No completed recovery is claimed for this new run. Predicted addresses and gas simulations do not prove deployment.','recovery-notice'));
  }catch{box.replaceChildren(el('h3','New testnet run not established'),el('p','No complete preparation or verification record could be loaded. Historical evidence below belongs to previous versions.'));}
 }
 document.getElementById('demo-recovery-record-refresh').onclick=refreshRecord;
 render();refreshRecord();return {reset(){scenario='ready';render();}};
}
