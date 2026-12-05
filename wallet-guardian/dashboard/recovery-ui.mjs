import {makeAllowanceRecoveryPlan,reviewRecoveryAction,submitRecoveryAction,recoveryReceipt,switchRecoveryNetwork,verifyRecoveryGuardian,verifyRecoveryEngine} from './allowance-recovery.mjs';
import {RECOVERY_STEPS,loadRecoveryJournal,saveRecoveryJournal,recoveryJournalKey,validateJournal,addRecoveryInstance,importRecoveryJournal,recoverySteps,recoveryReadiness,readRecoverySnapshot,readRecoveryEvents,mergeRecoveryEvents} from './recovery-workspace.mjs';
import {formatTokenAmount} from './personal.mjs';
import {tokenByAddress} from './tokens.mjs';
const $=id=>document.getElementById(id);
const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
const assetName=p=>p.tokenName||tokenByAddress(p.chainId,p.token)?.symbol||'tokens';
const ZERO='0x'+'0'.repeat(40);
const titles={'test-approval':'Trigger a bounded test approval','revoke-test':'Clear test self-allowance',pause:'Pause Lasna monitoring',revoke:'Revoke token allowance',disarm:'Permanently disable Guardian','fund-engine':'Fund Lasna execution','fund-guardian':'Fund Sepolia callbacks','retry-callback':'Retry callback request','retry-guardian':'Retry accepted recovery'};
const isSource=action=>['deploy-guardian','approve','arm','revoke','disarm','fund-guardian','retry-guardian','test-approval','revoke-test'].includes(action);
const fundingAction=action=>['deploy-engine','deploy-guardian','fund-engine','fund-guardian'].includes(action);
const link=(label,chain,hash)=>{const a=node('a',label);a.href=(chain===5318007?'https://lasna.reactscan.net/tx/':'https://sepolia.etherscan.io/tx/')+hash;a.target='_blank';a.rel='noopener noreferrer';return a;};
const stable=x=>JSON.stringify(x);

export function createRecoveryUI({getProfile,getEnvironment,getDestination,getProvider,isBusy,setBusy,storage,legacyStorage,download,isStorageBlocked=()=>false}){
 const journals=new Map(),sessions=new Map(),snapshots=new Map(),events=new Map(),refreshing=new Set(),messages=new Map(),errors=new Map();
 let activeScope=null,busy=false,walletWait=null;
 const connectedProviders=new WeakSet(),providerHandlers=[];
 function observeProvider(provider){
  if(!provider.on||connectedProviders.has(provider))return;connectedProviders.add(provider);
  const changed=()=>{for(const s of sessions.values())s.review=null;$('recovery-wallet-status').textContent='Wallet account or network changed. Review the selected action again.';render(getProfile());};
  provider.on('accountsChanged',changed);provider.on('chainChanged',changed);providerHandlers.push([provider,changed]);
 }
 const wallet=()=>{const provider=getProvider();observeProvider(provider);return provider;};
 const panel=$('allowance-recovery-panel');
 const supported=p=>getEnvironment()==='development'&&p?.chainId===11155111&&p.assetKind==='erc20'&&p.type!=='cold';
 const key=(p,id)=>p.id+'::'+id;
 const current=p=>{const j=journals.get(p.id);return j?.instances.find(r=>r.id===j.selectedId)??null;};
 const session=(p,r)=>{const k=key(p,r.id);if(!sessions.has(k))sessions.set(k,{action:'deploy-engine',review:null});return sessions.get(k);};
 function journal(p){
  if(journals.has(p.id))return journals.get(p.id);
  try{
   let j=loadRecoveryJournal(storage,p,legacyStorage);
   const unsaved=legacyStorage?.getItem('wallet-guardian.recovery-unsaved.v1:'+p.id);
   if(unsaved){
    const backup=validateJournal(JSON.parse(unsaved),p),pending=backup.instances.find(x=>x.pending);
    if(pending){
     const old=j.instances.find(x=>x.id===pending.id);
     if(old&&(stable(old.plan)!==stable(pending.plan)||old.guardian!==pending.guardian||old.reactive!==pending.reactive))throw Error('Unrecorded transaction conflicts with changed contract addresses; preserve the session backup and inspect the wallet');
     if(old?.pending&&old.pending.hash!==pending.pending.hash)throw Error('Two different pending transactions need wallet inspection');
     j=validateJournal({...j,selectedId:pending.id,instances:old?j.instances.map(x=>x.id===pending.id?{...pending}:x):[...j.instances,pending]},p);
     say(p,'Recovered a submitted transaction from the same-tab safety backup. Verify its receipt; do not resend.');
    }
   }
   journals.set(p.id,j);return j;
  }
  catch(e){errors.set(p.id,'Saved deployment history is unavailable: '+e.message+'. Existing storage has not been overwritten. Restore a valid backup or use your trusted wallet directly for emergency revocation.');return null;}
 }
 function persist(p,j){const saved=saveRecoveryJournal(storage,p,j);journals.set(p.id,saved);return saved;}
 function update(p,id,change){const j=journals.get(p.id);if(!j?.instances.some(r=>r.id===id))throw Error('Saved deployment no longer exists');return persist(p,{...j,instances:j.instances.map(r=>r.id===id?{...r,...change}:r)});}
 const say=(p,text)=>messages.set(p.id,text);
 function choose(p,r,action,{focus=false}={}){
  const s=session(p,r);s.action=action;s.review=null;
  $('allowance-action-form').elements.funding.value=isSource(action)?'0.02':'0.15';
  render(p);if(focus){$('recovery-step-title').scrollIntoView({block:'nearest',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'auto':'smooth'});$('recovery-step-title').focus({preventScroll:true});}
 }
 async function withWallet(p,work,{signature=false}={}){
  if(busy||isBusy())return;
  busy=true;walletWait={profile:p.id,signature,started:Date.now()};setBusy(true);render(getProfile());
  const reminder=setTimeout(()=>render(getProfile()),30000);
  try{await work();}catch(e){
   if(Number(e?.code)===4001)say(p,'Wallet request declined. No new request will be sent automatically. Review the step again when ready.');
   else say(p,(e?.message??String(e))+' Check wallet history before retrying a transaction.');
  }
  finally{clearTimeout(reminder);walletWait=null;busy=false;setBusy(false);render(getProfile());}
 }
 async function refresh(p,id){
  const k=key(p,id),r=journals.get(p.id)?.instances.find(r=>r.id===id);if(!r||refreshing.has(k))return;
  refreshing.add(k);render(getProfile());
  try{
   const captured=stable({plan:r.plan,reactive:r.reactive,guardian:r.guardian});
   const snapshot=await readRecoverySnapshot(r);
   const latest=journals.get(p.id)?.instances.find(r=>r.id===id);
   if(!latest||stable({plan:latest.plan,reactive:latest.reactive,guardian:latest.guardian})!==captured)return;
   snapshots.set(k,snapshot);
   const rounds=await readRecoveryEvents(r,snapshot);
   events.set(k,{records:mergeRecoveryEvents(events.get(k)?.records??[],rounds),status:rounds.filter(x=>x.error).map(x=>(x.chainId===5318007?'Lasna':'Sepolia')+': '+x.error).join(' ')});
   if(current(p)?.id===id){const ss=session(p,r);if(!ss.review&&!r.pending){const next=recoverySteps(r,snapshot).find(x=>!x.complete);const action=next?.action??'start';if(ss.action!==action){ss.action=action;$('allowance-action-form').elements.funding.value=isSource(action)?'0.02':'0.15';}}}
  }catch(e){snapshots.set(k,{checkedAt:Date.now(),source:null,engine:null,errors:{source:e.message,engine:e.message}});}
  finally{refreshing.delete(k);render(getProfile());}
 }
 async function ensureReplacement(p,record){
  for(const old of journals.get(p.id).instances){
   if(old.id===record.id)continue;
   if(old.guardian){
    const s=await verifyRecoveryGuardian(old.plan,old.guardian,{reactive:old.reactive});
    if(!(s.cancelled||s.recovered)||BigInt(s.allowance)!==0n)throw Error('Close and revoke previous instance '+old.id.slice(0,8)+' before authorizing or activating a replacement');
   }else if(old.reactive){const e=await verifyRecoveryEngine(old.plan,old.reactive);if(e.guardian!==ZERO)throw Error('Restore the previous Guardian address and revoke its permission before replacing protection');}
  }
 }
 function clearSafetyBackup(p,hash){try{const value=JSON.parse(legacyStorage?.getItem('wallet-guardian.recovery-unsaved.v1:'+p.id)??'null');if(value?.instances?.some(r=>r.pending?.hash===hash))legacyStorage.removeItem('wallet-guardian.recovery-unsaved.v1:'+p.id);}catch{}}
 function renderHealth(p,r){
  const box=$('recovery-health');box.replaceChildren();
  if(!r){box.append(node('h3','Your protection starts with a policy'),node('p','Save a Cold Wallet preference, set a finite cap, then complete the verified setup steps.'));box.dataset.state='setup';return;}
  const snap=snapshots.get(key(p,r.id)),status=recoveryReadiness(r.plan,snap),fmt=n=>n===undefined||n===null?'Not verified':formatTokenAmount(n,p.decimals)+' '+assetName(p);
  box.dataset.state=status.code;
  const title=node('div',undefined,'recovery-health-title');title.append(node('span',undefined,'recovery-status-dot'),node('h3',status.title));box.append(title,node('p',status.detail));
  const metrics=node('dl',undefined,'recovery-metrics');
  for(const [label,value] of status.code==='completed'?[['Recovered to Cold Wallet',fmt(snap.source.protectedAmount)],['Still in Hot Wallet',fmt(snap.source.ownerBalance)],[snap?.engine?.budgetMode==='risk-and-events'?'Risk decisions remaining':'Positive events remaining (legacy)',snap?.engine?.remaining??'Not verified']]:[['Can recover now',fmt(status.coverage)],['Outside current coverage',fmt(status.remaining)],[snap?.engine?.budgetMode==='risk-and-events'?'Risk decisions remaining':'Positive events remaining (legacy)',snap?.engine?.remaining??'Not verified']]){const d=node('div');d.append(node('dt',label),node('dd',value));metrics.append(d);}box.append(metrics);
  if(snap?.engine?.budgetMode==='risk-and-events')box.append(node('p','Total valid events remaining: '+snap.engine.eventsRemaining+'. Normal and zero-value events use only this total budget; risk events use both budgets.'));
  if(snap){box.append(node('small','Checked '+new Date(snap.checkedAt).toLocaleTimeString()+' · Sepolia block '+(snap.source?.sourceBlock??'unavailable')+' · Lasna block '+(snap.engine?.block??'unavailable')));
   for(const [name,x] of [['Lasna',snap.engine],['Sepolia callbacks',snap.source]]){if(x?.balance!==undefined)box.append(node('small',name+': balance '+formatTokenAmount(x.balance,18)+', reserves '+formatTokenAmount(x.reserves,18)+', debt '+formatTokenAmount(x.debt,18)+' '+(name==='Lasna'?'lREACT':'ETH')));}
   for(const [name,error] of Object.entries(snap.errors??{}))box.append(node('small',(name==='engine'?'Lasna':'Sepolia')+': '+error,'recovery-error'));
   if(snap.source?.allowance&&BigInt(snap.source.allowance)>0n&&['completed','disabled','expired'].includes(status.code))box.append(node('p','Residual allowance: '+fmt(snap.source.allowance)+'. Revoke it in the emergency controls.','recovery-error'));
  }
 }
 function renderPolicy(p,r){
  const box=$('allowance-policy-summary');box.replaceChildren();if(!r)return;
  const c=r.plan.config,heading=node('div',undefined,'recovery-subhead');heading.append(node('h3','This instance’s fixed policy'),node('span','Cannot be changed in place','tag'));box.append(heading);
  const data=node('dl',undefined,'recovery-policy-grid');
  const fmt=n=>formatTokenAmount(n,p.decimals)+' '+assetName(p);
  for(const [label,value] of [['Hot Wallet',c.watched],['Cold Wallet',c.coldWallet],['Token',c.token],['Recovery cap',fmt(c.maxRecovery)],['Expires',new Date(Number(c.expiresAt)*1000).toLocaleString()],['Transfer rule','Unfamiliar recipient, above '+fmt(c.transferLimit)],['Approval rule','Above '+fmt(c.approvalLimit)+(c.strictSpender?', or any positive unfamiliar spender':'' )],['Trusted lists',c.knownRecipients.length+' recipients; '+c.trustedSpenders.length+' spenders']]){const d=node('div');d.append(node('dt',label),node('dd',value));data.append(d);}box.append(data);
  const lists=node('details',undefined,'recovery-trusted-lists');lists.append(node('summary','Review the fixed trusted addresses'));for(const [label,addresses] of [['Known recipients',c.knownRecipients],['Trusted spenders',c.trustedSpenders]]){lists.append(node('strong',label));for(const address of addresses)lists.append(node('code',address));if(!addresses.length)lists.append(node('small','No addresses configured'));}lists.append(node('p','An approval above the approval limit still triggers for a trusted spender. The Guardian’s own approval is exempt.'));box.append(lists);
  box.append(node('p','Transfer: an unfamiliar recipient must receive more than '+fmt(c.transferLimit)+'. Self-transfers and the fixed Cold Wallet are excluded. Approval: unlimited or above '+fmt(c.approvalLimit)+' triggers even for a trusted spender. '+(c.strictSpender?'Strict mode also triggers on any positive approval to an unfamiliar spender.':'Below-limit unfamiliar approvals do not trigger.')+' Zero amounts and approvals to this Guardian are excluded.','recovery-rule-examples'));
  const matches=stable(c.knownRecipients)===stable(p.trustedRecipients)&&stable(c.trustedSpenders)===stable(p.trustedSpenders)&&c.transferLimit===p.transferLimit&&c.approvalLimit===p.allowanceLimit&&c.strictSpender===p.unfamiliarSpenderHigh&&getDestination(p)?.address===c.coldWallet;
  box.append(node('p',matches?'Saved monitoring rules and Cold Wallet match this policy. Local edits still require a new instance.':'Local settings differ from this fixed policy. Saving local rules or a new recovery preference does not update this deployed instance.','recovery-notice'));
 }
 function renderEvents(p,r){
  const box=$('recovery-events');box.replaceChildren();const v=r?events.get(key(p,r.id)):null;
  if(!v?.records.length)box.append(node('p','No confirmed recovery events in the recent query window. This is not proof that no events occurred.','recovery-empty'));
  else{
   const grouped=new Map();for(const e of v.records){if(!grouped.has(e.id))grouped.set(e.id,[]);grouped.get(e.id).push(e);}
   for(const [id,items] of [...grouped].slice(-20).reverse()){
    const card=node('article',undefined,'recovery-event');card.append(node('strong','Risk '+id.slice(0,10)+'…'+id.slice(-6)));
    for(const e of items){const line=node('div',undefined,'recovery-event-line');let label;
     if(e.kind==='observed')label=e.risk?'Reactive rule matched':'Reactive observed a normal event';
     if(e.kind==='callback')label=e.requested?'Callback requested · result not yet established':'Callback request failed';
     if(e.kind==='accepted')label='Guardian authenticated the risk';
     if(e.kind==='result')label=e.success?'Recovered '+formatTokenAmount(e.amount,p.decimals)+' '+assetName(p):'Recovery did not move tokens: '+e.reason;
     line.append(node('span',label),link(e.chainId===5318007?'Lasna transaction':'Sepolia transaction',e.chainId,e.tx));if(e.sourceTx)line.append(link('Source token event',11155111,e.sourceTx));if(e.sourceReferenceUnavailable)line.append(node('small','Source reference unavailable in this read.'));card.append(line);
    }
    if(items.some(e=>e.kind==='callback'&&!e.requested)){const b=node('button','Review callback retry','secondary');b.type='button';b.onclick=()=>{choose(p,r,'retry-callback',{focus:true});$('allowance-action-form').elements.eventId.value=id;};card.append(b);}
    if(items.some(e=>e.kind==='accepted')&&items.some(e=>e.kind==='result'&&!e.success)){const b=node('button','Review recovery retry','secondary');b.type='button';b.onclick=()=>{choose(p,r,'retry-guardian',{focus:true});$('allowance-action-form').elements.eventId.value=id;};card.append(b);}
    box.append(card);
   }
  }
  $('recovery-event-status').textContent=v?.status||'Recent 2,048 confirmed blocks per network; at most 100 cached entries this session. Twelve confirmations reduce reorg exposure but do not guarantee finality. Missing requests or results are shown as unknown.';
 }
 function selectInstance(p,id){
  persist(p,{...journals.get(p.id),selectedId:id});activeScope=null;const r=current(p);if(r){const s=session(p,r);s.review=null;if(!r.pending)s.action=recoverySteps(r,snapshots.get(key(p,r.id))).find(x=>!x.complete)?.action??'start';$('allowance-action-form').elements.funding.value=isSource(s.action)?'0.02':'0.15';}render(p);
 }
 function renderHistory(p,j){
  const box=$('recovery-instance-history');box.replaceChildren();
  for(const r of [...j.instances].reverse()){
   const item=node('article',undefined,'recovery-history-row'),head=node('div');head.append(node('strong',(r.id===j.selectedId?'Selected instance':'Previous instance')+' · '+r.id.slice(0,8)),node('small','Created '+new Date(r.createdAt).toLocaleString()),node('code','Guardian: '+(r.guardian??'not deployed')));
   const pick=node('button','Manage this instance','secondary');pick.type='button';pick.disabled=busy;pick.onclick=()=>{selectInstance(p,r.id);};head.append(pick);item.append(head);
   const txs=node('div',undefined,'recovery-history-transactions');for(const t of r.transactions.slice(-12)){const row=node('div');row.append(node('span',t.action+' · '+t.state+' (saved reference)'),link('Inspect receipt',t.chainId,t.hash));txs.append(row);}item.append(txs);box.append(item);
  }
  if(!j.instances.length)box.append(node('p','No protection instances saved. Preparing a new policy will keep all previous deployments here.','recovery-empty'));
 }
 function render(p=getProfile()){
  panel.hidden=!supported(p);if(panel.hidden){activeScope=null;return;}
  const j=journal(p),r=j?.instances.find(x=>x.id===j.selectedId)??null,s=r?session(p,r):null,k=r?key(p,r.id):p.id;
  const locked=busy||isBusy()||!!errors.get(p.id)||isStorageBlocked();
  $('recovery-storage-message').textContent=errors.get(p.id)||'Deployment history is saved in this browser. Export a backup before clearing site data. Imported records and stored receipts must be reverified.';
  const select=$('recovery-instance-select');select.replaceChildren();for(const [i,x] of (j?.instances??[]).entries()){const o=node('option','Instance '+(i+1)+' · '+x.id.slice(0,8)+(x.guardian?' · deployed':''));o.value=x.id;select.append(o);}if(r)select.value=r.id;select.disabled=locked;
  const scopeKey=k;if(activeScope!==scopeKey){activeScope=scopeKey;$('allowance-address-form').elements.reactive.value=r?.reactive??'';$('allowance-address-form').elements.guardian.value=r?.guardian??'';if(r)$('recovery-draft').open=false;}
  renderHealth(p,r);renderPolicy(p,r);renderHistory(p,j??{instances:[]});renderEvents(p,r);
  const migration=$('recovery-migration'),previous=j?.instances.filter(x=>x.id!==r?.id&&(x.guardian||x.reactive))??[];migration.hidden=!previous.length;migration.textContent=previous.length+' other instance(s) remain in history. Before a replacement can approve, activate or start, each previous Guardian must be closed and its allowance zero. Select an old instance below to clean it up. Preparing a draft does not stop it.';
  const steps=$('recovery-steps');steps.replaceChildren();
  const snap=r?snapshots.get(k):null;
  for(const [i,step] of (r?recoverySteps(r,snap):RECOVERY_STEPS).entries()){
   const li=node('li'),b=node('button');b.type='button';b.dataset.action=step.action;b.setAttribute('aria-current',s?.action===step.action?'step':'false');b.disabled=!r||locked||!!r.pending;
   b.append(node('span',step.complete?'✓':String(i+1),'recovery-step-number'),node('strong',step.label),node('small',step.complete?'Verified on chain':step.chain===5318007?'Lasna':'Sepolia'));b.onclick=()=>choose(p,r,step.action,{focus:true});li.append(b);steps.append(li);
  }
  const action=s?.action??'deploy-engine',step=RECOVERY_STEPS.find(x=>x.action===action),chain=isSource(action)?11155111:5318007;
  $('allowance-action-form').elements.action.value=action;
  $('recovery-step-title').textContent=step?.label??titles[action]??'Review action';$('recovery-step-description').textContent=step?.description??(action==='test-approval'?'Create a bounded approval to your own address on Sepolia. A live Guardian may automatically recover tokens.':action==='revoke-test'?'Clear the separate test self-allowance. This does not disable or revoke the Guardian.':action==='disarm'?'Permanent owner action on Sepolia; the Lasna RPC is not required.':action==='revoke'?'Set this Guardian’s allowance to zero on the token contract. Lasna is not queried.':action==='pause'?'Stop and clean up Lasna subscriptions. Sepolia is not queried.':action.startsWith('fund')?'Deposit native test tokens to the verified service provider for this exact contract.':'Only a previously recorded risk can be retried; its fixed destination and limits still apply.');
  $('recovery-step-network').textContent=chain===5318007?'Reactive Lasna · 5318007':'Sepolia · 11155111';
  $('recovery-funding-field').hidden=!fundingAction(action);$('recovery-quota-field').hidden=action!=='start';$('recovery-event-field').hidden=!action.startsWith('retry');$('recovery-total-budget-field').hidden=action!=='start'||snap?.engine?.budgetMode!=='risk-and-events';
  $('recovery-quota-label').textContent=snap?.engine?.budgetMode==='risk-and-events'?'Risk decisions budget':'Positive event budget (legacy)';
  for(const f of [$('allowance-policy-form'),$('allowance-address-form'),$('allowance-action-form')])for(const field of f.querySelectorAll('input,select,button'))field.disabled=locked||!!r?.pending||(f!==$('allowance-policy-form')&&!r);
  for(const b of panel.querySelectorAll('[data-recovery-action]'))b.disabled=locked||!r||!!r.pending||(isSource(b.dataset.recoveryAction)?!r.guardian:!r.reactive);
  $('allowance-submit').disabled=locked||!s?.review||!!r?.pending;$('allowance-receipt').disabled=locked||!r?.pending;
  $('allowance-plan-export').disabled=!j?.instances.length;$('recovery-import').disabled=locked||!!r?.pending;
  $('recovery-refresh').disabled=!r||refreshing.has(k);$('recovery-switch-network').disabled=locked||!r;
  $('recovery-emergency-scope').textContent=r?'Token: '+r.plan.config.token+' · Guardian: '+(r.guardian??'not deployed'):'Choose the instance whose permission you want to revoke.';
  const reviewBox=$('allowance-review-summary');reviewBox.replaceChildren();
  if(s?.review){const q=s.review,c=r.plan.config;reviewBox.append(node('h4','Check before confirming'),node('p',q.action+' · '+(q.chainId===5318007?'Lasna':'Sepolia')),node('code','From '+q.tx.from),node('code','To '+(q.tx.to??'new contract')),node('p','Fixed Cold Wallet '+c.coldWallet),node('p','Maximum '+formatTokenAmount(c.maxRecovery,p.decimals)+' '+assetName(p)+' · expires '+new Date(Number(c.expiresAt)*1000).toLocaleString()),node('p','Network value '+formatTokenAmount(BigInt(q.tx.value).toString(),18)+' '+(q.chainId===5318007?'lREACT':'ETH')+' · estimated gas '+q.gas+' units · gas limit '+BigInt(q.tx.gas).toString()+' (20% headroom). Final gas cost is shown by your wallet.'));if(q.warning)reviewBox.append(node('strong',q.warning));if(q.action==='approve')reviewBox.append(node('strong','This grants a finite token-spending allowance to the verified Guardian.'));}
  if(r?.pending)reviewBox.append(link('Inspect pending '+r.pending.review.action,r.pending.review.chainId,r.pending.hash));
  const status=$('automatic-recovery-status'),waiting=walletWait?.profile===p.id?walletWait:null;
  status.dataset.state=waiting?'waiting':'idle';
  status.textContent=waiting?(waiting.signature?'Waiting for the wallet response. Open your wallet extension and confirm or explicitly reject the original request. Closing the popup may leave it pending.':'Waiting for the wallet or network response. Check the wallet extension for any connection or network prompt.')+(Date.now()-waiting.started>=30000?' Still waiting. A timeout does not cancel a wallet request. Check wallet activity and resolve the original request before refreshing or trying again.':''):messages.get(p.id)??'Prepare, review, confirm, then check the receipt. No automatic signing or automatic transaction resubmission.';
  const pair=$('allowance-pair-summary');pair.replaceChildren();if(snap?.source)pair.append(node('p','Guardian verified at Sepolia block '+snap.source.sourceBlock+'; remaining allowance '+formatTokenAmount(snap.source.allowance,p.decimals)+'.','recovery-notice'));if(snap?.engine)pair.append(node('p','Engine verified at Lasna block '+snap.engine.block+'; policy digest '+snap.engine.policyHash,'recovery-notice'));
  if(r&&(r.reactive||r.guardian)&&!snap&&!refreshing.has(k))queueMicrotask(()=>refresh(p,r.id));
 }
 $('allowance-policy-form').onsubmit=event=>{event.preventDefault();const p=getProfile();if(!supported(p)||busy||isBusy())return;try{const j=journal(p);if(!j||isStorageBlocked())throw Error('Restore valid local storage first');const f=event.target.elements,plan=makeAllowanceRecoveryPlan(p,getDestination(p),{maxAmount:f.maxAmount.value,hours:Number(f.hours.value)});persist(p,addRecoveryInstance(j,plan,p));activeScope=null;say(p,'New instance prepared. Previous deployments and allowances were not changed.');render(p);}catch(e){say(p,e.message);render(p);}};
 $('recovery-instance-select').onchange=()=>{const p=getProfile();try{selectInstance(p,$('recovery-instance-select').value);}catch(e){say(p,e.message);render(p);}};
 $('recovery-refresh').onclick=()=>{const p=getProfile(),r=current(p);if(r)refresh(p,r.id);};
 $('allowance-address-form').onsubmit=async event=>{event.preventDefault();const p=getProfile(),r=current(p);if(!r||busy||r.pending)return;try{const f=event.target.elements,a=f.reactive.value.trim().toLowerCase(),b=f.guardian.value.trim().toLowerCase();if(a&&!/^0x[0-9a-f]{40}$/.test(a)||b&&!/^0x[0-9a-f]{40}$/.test(b))throw Error('Use valid public contract addresses');if(journal(p).instances.some(x=>x.id!==r.id&&b&&x.guardian===b))throw Error('This Guardian is already saved; manage its existing instance');update(p,r.id,{reactive:a||null,guardian:b||null});snapshots.delete(key(p,r.id));await refresh(p,r.id);say(p,'Saved public addresses. Only successful chain checks establish their identity.');}catch(e){say(p,e.message);}render(p);};
 $('recovery-switch-network').onclick=()=>{const p=getProfile(),r=current(p);if(!r)return;withWallet(p,async()=>{const chain=isSource(session(p,r).action)?11155111:5318007;await switchRecoveryNetwork(wallet(),chain);const accounts=await wallet().request({method:'eth_accounts'});$('recovery-wallet-status').textContent=(accounts?.[0]??'No account returned')+' · '+(chain===5318007?'Lasna':'Sepolia')+'. The monitored owner is checked before any transaction.';});};
 for(const b of panel.querySelectorAll('[data-recovery-action]'))b.onclick=()=>{const p=getProfile(),r=current(p);if(r)choose(p,r,b.dataset.recoveryAction,{focus:true});};
 for(const f of [$('allowance-address-form'),$('allowance-action-form')])f.addEventListener('input',()=>{const p=getProfile(),r=current(p);if(r){session(p,r).review=null;render(p);}});
 $('allowance-action-form').onsubmit=event=>{event.preventDefault();const p=getProfile(),r=current(p);if(!r)return;withWallet(p,async()=>{
  if(r.pending)throw Error('Check the pending receipt first');persist(p,journal(p));const s=session(p,r),f=event.target.elements;
  if(s.action==='deploy-engine'&&r.reactive||s.action==='deploy-guardian'&&r.guardian)throw Error('Deployment address already saved. Verify it instead of deploying again.');
  if(['approve','arm','start'].includes(s.action))await ensureReplacement(p,r);
  s.review=await reviewRecoveryAction(wallet(),r.plan,s.action,{reactive:r.reactive??undefined,guardian:r.guardian??undefined,funding:f.funding.value,quota:Number(f.quota.value),eventBudget:Number(f.eventBudget.value),eventId:f.eventId.value.trim()});$('recovery-wallet-status').textContent='Verified owner '+s.review.tx.from+' · '+(s.review.chainId===5318007?'Lasna':'Sepolia');say(p,'Review ready. Confirm in wallet is the only step that requests this transaction.');
 });};
 $('allowance-submit').onclick=()=>{const p=getProfile(),r=current(p);if(!r)return;withWallet(p,async()=>{
  const s=session(p,r),q=s.review;if(!q||r.pending)throw Error('Review this exact step first');s.review=null;
  persist(p,journal(p));if(['approve','arm','start'].includes(q.action))await ensureReplacement(p,r);
  const hash=await submitRecoveryAction(wallet(),q);
  const patch={pending:{hash,review:{chainId:q.chainId,tx:q.tx,action:q.action}},transactions:[...r.transactions,{hash,chainId:q.chainId,action:q.action,state:'submitted'}].slice(-60)};
  try{update(p,r.id,patch);}catch(error){
   // A successful send must never become an invitation to send again when storage fails.
   const j=journals.get(p.id),backup={...j,instances:j.instances.map(x=>x.id===r.id?{...x,...patch}:x)};journals.set(p.id,backup);
   try{legacyStorage?.setItem('wallet-guardian.recovery-unsaved.v1:'+p.id,JSON.stringify(backup));}catch{}
   throw Error('Transaction '+hash+' was submitted but history could not be saved. Keep this tab open, export a backup and verify the original receipt. '+error.message);
  }
  say(p,'Submitted once. Check its receipt before the next step; refreshing never resends it.');
 },{signature:true});};
 $('allowance-receipt').onclick=()=>{const p=getProfile(),r=current(p);if(!r?.pending)return;withWallet(p,async()=>{
  const pending=r.pending;let receipt;
  try{receipt=await recoveryReceipt(pending.review,pending.hash);}catch(e){if(e.message==='Recovery action failed'){update(p,r.id,{pending:null,transactions:r.transactions.map(t=>t.hash===pending.hash?{...t,state:'failed'}:t)});clearSafetyBackup(p,pending.hash);}throw e;}
  if(!receipt){say(p,'Still pending. Check the original wallet transaction; do not resend.');return;}
  const addresses={};if(pending.review.action==='deploy-engine'&&receipt.contractAddress)addresses.reactive=receipt.contractAddress;if(pending.review.action==='deploy-guardian'&&receipt.contractAddress)addresses.guardian=receipt.contractAddress;
  update(p,r.id,{...addresses,pending:null,transactions:r.transactions.map(t=>t.hash===pending.hash?{...t,state:'confirmed'}:t)});clearSafetyBackup(p,pending.hash);activeScope=null;snapshots.delete(key(p,r.id));say(p,'Receipt confirmed. Reading the actual contract state before continuing.');await refresh(p,r.id);
 });};
 $('allowance-plan-export').onclick=()=>{const p=getProfile(),j=journal(p);if(j)download(j,'wallet-guardian-recovery-history.json');};
 $('recovery-import').onchange=async event=>{const p=getProfile(),file=event.target.files?.[0];if(!file)return;try{if(file.size>4000000)throw Error('Maximum import size is 4 MB');const imported=importRecoveryJournal(journal(p)??{schema:'wallet-guardian.recovery-journal.v2',selectedId:null,instances:[]},await file.text(),p);if(errors.has(p.id)){if(!confirm('Saved history cannot be read. Download its raw backup and replace it with this validated import?'))return;download({raw:storage.getItem(recoveryJournalKey(p))},'wallet-guardian-unreadable-history-backup.json');const restored={...imported,revision:1};storage.setItem(recoveryJournalKey(p),JSON.stringify(restored));journals.set(p.id,restored);}else persist(p,imported);errors.delete(p.id);activeScope=null;say(p,'Public history imported without wallet requests. Reverify chain state before continuing.');}catch(e){say(p,e.message);}finally{event.target.value='';render(p);}};
 window.addEventListener('storage',event=>{if(event.key?.startsWith('wallet-guardian.recovery-journal.')){const p=getProfile();if(supported(p)&&!busy){journals.delete(p.id);errors.delete(p.id);sessions.clear();snapshots.clear();activeScope=null;render(p);}}});
 const timer=setInterval(()=>{const p=getProfile();if(!supported(p)||document.visibilityState!=='visible'||panel.getClientRects().length===0)return;const r=current(p);if(r){render(p);if(!busy&&!isBusy()&&p.autoSync!==false)refresh(p,r.id);}},30000);
 return {render,destroy:()=>{clearInterval(timer);for(const [provider,changed] of providerHandlers){provider.removeListener?.('accountsChanged',changed);provider.removeListener?.('chainChanged',changed);}}};
}
