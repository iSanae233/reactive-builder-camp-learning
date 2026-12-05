import {mountRecoveryDemo} from './recovery-demo.mjs';
import {createRecoveryUI} from './recovery-ui.mjs';
import { protectionReadiness } from './protection-readiness.mjs';
import { reviewDeployment,submitDeployment,verifyDeployment,reviewOwnerOperation,submitStart,reviewVaultAction,reviewPolicyUpdate,makePendingPolicyUpdate,verifyPolicyUpdate,readPolicyUpdateReceipt } from './observer-deploy.mjs';
import { WORKSPACE_VIEWS,workspaceView,viewIncludes,matchesRiskFilter } from './workspace-nav.mjs';
import { readFeeQuote,estimateBudget,estimateReactionFee,assessObserverHealth,DEFAULT_REACTION_GAS,validateReactionGas } from './fee-budget.mjs';
import { makeNotifierConfig } from './notifier-config.mjs';
import { prepareObserver, prepareOwnerOperation } from './observer-plan.mjs';
import { accountKey, mergeAccountCheck } from './account-history.mjs';
import { mergeObserverHistory, lifecycle, reviewObserverEvent } from './observer-archive.mjs';
import { readObserverSnapshot, supportedObserverProfile,readLasnaRpc } from './reactive-reader.mjs';
import { ReviewLedger, UINT256_MAX, describeCode, formatCampAmount, classifyEvent, normalizeAddress } from './model.mjs';
import { emptyState, makeProfile, makeObservation, readWorkspace, writeWorkspace, ENVIRONMENT_KEY, mergeObservations, addProfile, addObservation, formatTokenAmount, exportAlertPolicy, approvalSummary, editPolicy, addRecoveryDestination, removeRecoveryDestination, recoveryDestinationFor, setRecoveryPreference } from './personal.mjs';

import { networksFor, networkById, supportsNativeEth } from './chains.mjs';
import { readRecentEvents, readAllowance, readTokenDecimals, readAllowances, readAccountState, readAssetBalance } from './chain-reader.mjs';
import { tokensFor, tokenByAddress } from './tokens.mjs';
import { mergeAddresses, MAX_FILE_BYTES } from './address-list.mjs';

const $ = id => document.getElementById(id);
const el = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
};
const assetLabel = p => p.assetKind==='native'?'ETH':p.tokenName||tokenByAddress(p.chainId,p.token)?.symbol||'ERC-20';
const short = address => `${address.slice(0, 8)}…${address.slice(-4)}`;
const label = { info: 'Info', review: 'Review', high: 'High risk', unknown: 'Unavailable' };
const kind = { transfer: 'Transfer', approval: 'Approval', delegation: 'EIP-7702' };
const status = { open: 'Open', recorded: 'Recorded', reviewed: 'Reviewed', 'follow-up': 'Follow-up' };
const mode = document.body.dataset.workspace;
if (!['demo','personal'].includes(mode)) throw new Error('Unknown workspace');
let ledger, personalState = emptyState(), personalLedger = new ReviewLedger([]), storageError = null;
let scope = 'all', selected = null, eventKind = 'all';
let currentView='overview';
const deploymentSessions=new Map(),ownerSessions=new Map(),vaultSessions=new Map(),policySessions=new Map();
let walletBusy=false;
let demoFixtures,recoveryDemo;
let environment = 'production', syncBusy = false, saveBusy = false;
const observerResults = new Map();
let observerScope = null, observerGeneration = 0, observerPending = false, observerRound = 0;
const observerAlerts=new Map();
let browserAlerts=false;
let feeResult=null,feeBusy=false,feeCheckedAt=0;
let policyEditorScope=null, recoveryPreferenceScope=null, allowanceScope=null, accountBusy=false, allowanceBusy=false, sourceRound=0;
const accountStates=new Map(), allowanceSnapshots=new Map(), accountAlerts=new Map(), recoveryBalanceSnapshots=new Map();
let recoveryBalanceBusy=false;
let recoveryUI=null;


function message(id, text, error = false) {
  $(id).textContent = text;
  $(id).dataset.error = String(error);
}

function persist(next) {
  if (storageError) throw new Error('Saved data could not be loaded; changes are disabled to avoid overwriting it.');
  const nextLedger = writeWorkspace(localStorage, environment, next);
  personalState = next;
  personalLedger = nextLedger;
  ledger = personalLedger;
}

function syncEventFormForProfile() {
  const profile=personalLedger.profiles.get($('event-profile').value);
  const native=profile?.assetKind==='native';
  const select=$('event-kind');
  const previous=select.value;select.replaceChildren();
  const transfer=el('option',native?'Native ETH transfer (outbound)':'ERC-20 Transfer (outbound)');transfer.value='transfer';select.append(transfer);
  if(!native){const approval=el('option','ERC-20 Approval');approval.value='approval';select.append(approval);select.value=previous==='approval'?'approval':'transfer';}
  $('log-index-field').hidden=!!native;
  $('log-index').disabled=!!native; $('log-index').required=!native;
  syncEventFields();
}
function syncEventFields() {
  const approval = $('event-kind').value === 'approval';
  $('counterparty-text').textContent = approval ? 'Spender address' : 'Recipient address';
  $('unlimited-label').hidden = !approval;
  if (!approval) $('unlimited').checked = false;
  $('event-amount').disabled = approval && $('unlimited').checked;
  $('event-amount').required = !$('event-amount').disabled;
}

function refreshEventProfiles() {
  const select = $('event-profile');
  const value = select.value;
  select.replaceChildren();
  for (const profile of personalState.profiles) {
    const option = el('option', profile.name + ' · ' + assetLabel(profile) + ' · ' + short(profile.address));
    option.value = profile.id; select.append(option);
  }
  if (personalState.profiles.some(p => p.id === value)) select.value = value;
  if (!personalState.profiles.length) {
    const option = el('option', 'Save a wallet profile first'); option.value = ''; select.append(option);
  }
  $('save-event').disabled = !!storageError || !personalState.profiles.length;
  syncEventFormForProfile();
}

function reset() {
  recoveryDemo?.reset();
  ledger = new ReviewLedger(demoFixtures.profiles);
  for (const event of demoFixtures.scenarios) ledger.ingest(event);
  selected = null;
  render();
}

function renderProfiles() {
  $('profiles').replaceChildren();
  const visibleProfiles = [...ledger.profiles.values()];
  const all = { id: 'all', name: 'All wallets', description: `${visibleProfiles.length} ${mode === 'personal' ? 'saved' : 'simulated'} profiles` };
  for (const profile of [all, ...visibleProfiles]) {
    const button = el('button', undefined, 'profile');
    button.type = 'button';
    button.setAttribute('aria-pressed', String(scope === profile.id));
    button.append(el('strong', profile.name), el('small', profile.address ? (mode==='personal'?assetLabel(profile)+' · ':'') + short(profile.address) : profile.description));
    button.addEventListener('click', () => {
      scope = profile.id;
      selected = null;
      render();
      $('profiles').querySelector('[aria-pressed="true"]')?.focus();
    });
    $('profiles').append(button);
  }
}


function renderWorkspaceContext(){
  const p=ledger.profiles.get(scope),profiles=[...ledger.profiles.values()];
  $('workspace-context-name').textContent=environment==='development'?'Dev Testing':'Production';
  $('workspace-context-scope').textContent=p?p.name+' · '+assetLabel(p):'All wallets';
  $('workspace-context-scope').title=p?p.name+' · '+assetLabel(p):'All wallets';
  $('overview-headline').textContent=profiles.length?'Your wallets, in view.':'Start with a wallet.';
  $('overview-description').textContent=profiles.length
    ? profiles.length+' saved profile'+(profiles.length===1?'':'s')+' in this '+(environment==='development'?'testnet':'mainnet')+' workspace. Review recent observations or configure your protection rules.'
    : 'Add a public wallet and choose an asset to start read-only risk monitoring.';
  $('wallet-profile-count').textContent=profiles.length+' profile'+(profiles.length===1?'':'s');
  const directory=$('wallet-directory-list');directory.replaceChildren();
  if(!profiles.length)directory.append(el('p','No wallets yet. Add a profile below to get started.','directory-empty'));
  for(const profile of profiles){
    const row=el('div',undefined,'directory-row');
    const ident=el('div',undefined,'directory-identity');
    ident.append(el('strong',profile.name),el('small',networkById(profile.chainId)?.name+' · '+assetLabel(profile)+' · '+short(profile.address)+(profile.type==='cold'?' · Legacy monitored cold wallet':'')));
    const btn=el('button','Manage protection','secondary');btn.type='button';
    btn.addEventListener('click',()=>{scope=profile.id;selected=null;openView('protection');});
    row.append(ident,btn);directory.append(row);
  }
  renderRecoveryDestinations();
  renderRecoveryPreference(p);
  renderAutomaticRecovery(p);
  $('protection-empty').hidden=!!p;
  $('reactive-unavailable').hidden=!p||(environment==='development'&&supportedObserverProfile(p));
  $('reactive-unavailable-text').textContent=environment==='production'
    ? 'Mainnet profiles currently use read-only RPC monitoring. Deploying a Reactive observer is available only in Dev Testing.'
    : 'Reactive observer linking currently supports Sepolia ERC-20 profiles. Other assets and networks use read-only RPC monitoring.';
  $('permission-empty').hidden=!p||p.assetKind!=='native'||[1,11155111].includes(p.chainId);
}
function renderRecoveryDestinations(){
  const entries=personalState.recoveryDestinations??[];
  $('recovery-count').textContent=entries.length+' destination'+(entries.length===1?'':'s');
  const list=$('recovery-list');list.replaceChildren();
  if(!entries.length)list.append(el('p','No recovery destinations saved. Add a verified receiving address below.','directory-empty'));
  for(const d of entries){
    const row=el('div',undefined,'directory-row recovery-row');
    const ident=el('div',undefined,'directory-identity');
    ident.append(el('strong',d.name),el('small',(d.kind==='cold'?'Cold Wallet':'CEX Deposit')+' · '+networkById(d.chainId).name),el('code',d.address));
    const remove=el('button','Remove','secondary');remove.type='button';remove.disabled=!!storageError;
    remove.addEventListener('click',()=>{
      if(!confirm('Remove this saved recovery destination and any associated local preferences? No on-chain action will occur.'))return;
      try{persist(removeRecoveryDestination(personalState,d.id));renderRecoveryDestinations();renderRecoveryPreference(ledger.profiles.get(scope));renderReactiveIncidents();message('recovery-message','Destination and associated preferences removed locally.');}
      catch(error){message('recovery-message',error.message,true);}
    });
    row.append(ident,remove);list.append(row);
  }
}
function renderRecoveryPreference(p){
  const panel=$('recovery-preference-panel');panel.hidden=!p||p.type==='cold';
  if(panel.hidden){recoveryPreferenceScope=null;return;}
  const select=$('recovery-preference-select'),saved=recoveryDestinationFor(personalState,p.id);
  const old=recoveryPreferenceScope===p.id?select.value:saved?.id??'';
  if(recoveryPreferenceScope!==p.id){$('recovery-preference-message').textContent='Choose a matching network destination. This stores a reference only; it never authorizes funds.';recoveryPreferenceScope=p.id;}
  const candidates=(personalState.recoveryDestinations??[]).filter(d=>d.chainId===p.chainId&&d.address!==p.address);
  select.replaceChildren();
  const none=el('option','No preferred destination');none.value='';select.append(none);
  for(const d of candidates){const option=el('option',d.name+' · '+(d.kind==='cold'?'Cold Wallet':'CEX Deposit')+' · '+short(d.address));option.value=d.id;select.append(option);}
  select.value=candidates.some(d=>d.id===old)?old:'';
  $('recovery-preference-form').querySelector('button[type=submit]').disabled=!!storageError;
  const area=$('recovery-preference-state');area.replaceChildren();
  area.append(el('p','Asset scope: '+assetLabel(p)+' · '+networkById(p.chainId).name,'approval-note'));
  if(saved){
    const block=el('div',undefined,'recovery-preference-card');block.append(el('strong',saved.name+' · '+(saved.kind==='cold'?'Cold Wallet':'CEX Deposit')),el('code',saved.address),el('small','Saved address reference, not independently verified.'));
    area.append(block);
  }else area.append(el('p',candidates.length?'No recovery destination selected for this asset.':'No eligible receiving address. Add a separate address for the same network.','approval-note'));
  renderRecoveryBalance(p);
}
function renderAutomaticRecovery(p){recoveryUI?.render(p);}
function renderRecoveryBalance(p){
  const box=$('recovery-balance-result');box.replaceChildren();
  const state=recoveryBalanceSnapshots.get(p.id);
  $('recovery-balance-refresh').disabled=recoveryBalanceBusy||!!storageError;
  const data=state?.data;
  if(data){
    const snapshot=el('div',undefined,'recovery-balance-value');
    snapshot.append(el('strong',formatTokenAmount(data.amount,p.decimals)+' '+assetLabel(p)),el('small','Source-chain block '+data.block+' · '+networkById(data.chainId).name));
    box.append(snapshot);
  }
  box.append(el('p',state?.message??'Not checked in this session. Read-only balance check; no wallet connection required.','approval-note'));
  if(data)box.append(el('small','Snapshot only; the balance can change. It is not an amount to transfer or evidence that funds are recoverable.'));
}
async function checkRecoveryBalance(p){
  if(recoveryBalanceBusy||!p||storageError)return;
  const generation=observerGeneration;
  recoveryBalanceBusy=true;
  recoveryBalanceSnapshots.set(p.id,{message:'Reading the selected asset at a named source-chain block…'});
  renderRecoveryBalance(p);
  try{
    const data=await readAssetBalance(p,environment);
    if(generation===observerGeneration)recoveryBalanceSnapshots.set(p.id,{data,message:'Balance returned by the configured public RPC.'});
  }catch(error){
    if(generation===observerGeneration)recoveryBalanceSnapshots.set(p.id,{message:'Balance unavailable: '+error.message+'. Unavailable is not zero.'});
  }finally{
    recoveryBalanceBusy=false;
    const current=ledger.profiles.get(scope);if(current)renderRecoveryBalance(current);
  }
}
function renderReactiveIncidents(){
  const panel=$('reactive-incidents');panel.hidden=environment!=='development';
  if(panel.hidden)return;
  const list=$('reactive-incident-list');list.replaceChildren();
  const incidents=[];
  for(const binding of personalState.observerArchive??[]){
    if(scope!=='all'&&scope!==binding.profileId)continue;
    const p=ledger.profiles.get(binding.profileId);
    if(!p)continue;
    for(const event of binding.events.filter(e=>e.risk==='High'))incidents.push({binding,p,event});
  }
  incidents.sort((a,b)=>BigInt(a.event.block)>BigInt(b.event.block)?-1:BigInt(a.event.block)<BigInt(b.event.block)?1:a.event.id.localeCompare(b.event.id));
  const pending=incidents.filter(x=>!x.event.review).length;
  $('reactive-incident-count').textContent=pending+' unreviewed / '+incidents.length+' cached';
  if(!incidents.length){list.append(el('p','No cached confirmed High Reactive decisions for the selected scope. Refresh a linked observer in Protection.','directory-empty'));return;}
  if(incidents.length>30)list.append(el('p','Showing 30 newest cached incidents. Open Protection for per-observer history.','approval-note'));
  for(const {binding,p,event} of incidents.slice(0,30)){
    const card=el('article',undefined,'reactive-incident-card');
    const heading=el('header',undefined,'incident-heading');
    heading.append(el('div',p.name+' · '+assetLabel(p),'incident-wallet'),el('small','Lasna block '+event.block+' · '+short(binding.observer)+(p.observerAddress===binding.observer?' · linked':' · historical binding')));
    card.append(heading,observerRow(event,p,true,binding.observer));
    const result=observerResults.get(p.id);
    const snapshot=p.observerAddress===binding.observer&&result?.snapshot?.observer===binding.observer?result.snapshot:null;
    const state=snapshot?currentProtectionStatus(result):null;
    const recovery=recoveryDestinationFor(personalState,p.id);
    const footer=el('div',undefined,'incident-action');
    const info=el('div');info.append(el('strong',state?state.title:'Current protection status requires verification'),el('small',recovery?'Saved recovery preference: '+recovery.name+' · '+networkById(recovery.chainId).name:'No recovery preference for this asset.'));
    const review=el('button','Review recovery','secondary');review.type='button';review.addEventListener('click',()=>{scope=p.id;selected=null;openView('protection');if(p.type!=='cold')$('recovery-preference-panel').scrollIntoView({block:'start'});});
    footer.append(info,review);card.append(footer);list.append(card);
  }
}
function renderDemoContext(){
  const p=ledger.profiles.get(scope);
  $('workspace-context-scope').textContent=p?p.name:'All wallets';
  const directory=$('demo-wallet-list');directory.replaceChildren();
  for(const profile of ledger.profiles.values()){
    const row=el('div',undefined,'demo-wallet-row');
    const identity=el('div',undefined,'directory-identity');
    identity.append(el('strong',profile.name),el('small',short(profile.address)+' · Sepolia sample'),el('p',profile.description??'Synthetic wallet profile'));
    const policy=el('div',undefined,'demo-wallet-policy');
    if(profile.id==='cold'){
      identity.lastElementChild.textContent='Illustrative cold-wallet account-state examples retained from the earlier demo.';
      policy.append(el('span','Role'),el('strong','Recovery destination'),el('span','Protection policy'),el('strong','Not configured'));
    }else policy.append(el('span','Transfer limit'),el('strong',formatCampAmount(profile.transferLimit)),el('span','Approval limit'),el('strong',formatCampAmount(profile.allowanceLimit)),el('span','Delegation'),el('strong',profile.allowDelegation?'Recognized delegates only':'Review changes'));
    const action=el('button','View sample activity','secondary');action.type='button';
    action.addEventListener('click',()=>{scope=profile.id;selected=null;openView('activity');});
    row.append(identity,policy,action);directory.append(row);
  }
  const cards=$('demo-permission-cards');cards.replaceChildren();
  for(const [type,title,description] of [['approval','ERC-20 approvals','Bounded, unfamiliar, unlimited and zero-allowance observations.'],['delegation','Account delegation','Recognized and unknown EIP-7702-style state samples.']]){
    const records=ledger.list(scope).filter(r=>r.event.kind===type);
    const card=el('div',undefined,'demo-permission-card');
    const button=el('button','Inspect '+(type==='approval'?'approvals':'delegation'),'secondary');button.type='button';
    button.addEventListener('click',()=>{openView('activity');setEventKind(type);});
    card.append(el('h3',title),el('strong',String(records.length),'permission-count'),el('p',description),el('p',records.filter(r=>r.risk.level==='high').length+' high-risk signals in this sample scope.'),button);
    cards.append(card);
  }
}
const DEMO_DESCRIPTIONS={
  overview:'Explore the testnet evidence and simulated wallet risk workflow.',
  wallets:'Inspect the two synthetic wallet policies used in the demonstration.',
  activity:'Browse synthetic transfer, approval and account delegation observations.',
  permissions:'Compare sample permission risks and real historical Approval evidence.',
  protection:'Follow the verified 5 CAMP recovery, then explore a separate synthetic replay and historical experiments.',
  alerts:'Review sample risk signals and inspect the independent notifier dry-run.',
  settings:'Understand how this presentation is isolated and reset.'
};
function applyWorkspaceView(view,{focus=false}={}){
  const changed=currentView!==view;
  currentView=view;
  const info=WORKSPACE_VIEWS[view];
  $('page-location').textContent=info.title;
  $('desk-title').textContent=info.title;
  $('desk-subtitle').textContent=mode==='demo'?DEMO_DESCRIPTIONS[view]:info.description;
  for(const panel of document.querySelectorAll('[data-view]'))panel.hidden=!viewIncludes(panel.dataset.view,view);
  for(const link of document.querySelectorAll('.workspace-nav [data-workspace-link]')){
    if(link.dataset.workspaceLink===view)link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  }
  $('observation-heading').textContent=view==='activity'?(mode==='demo'?'Sample observations':'Chain observations'):'Risk inbox';
  if(changed&&(view==='activity'||view==='alerts')){
    $('risk-filter').value=view==='alerts'?'attention':'all';
    eventKind='all';selected=null;
    for(const b of document.querySelectorAll('[data-kind]'))b.setAttribute('aria-pressed',String(b.dataset.kind==='all'));
  }
  if(ledger)render();
  if(focus){$('desk-title').focus({preventScroll:true});
    if(matchMedia('(max-width:650px)').matches)$('main-content').scrollIntoView({block:'start'});
    else window.scrollTo(0,0);
  }
}
function openView(view){
  if(location.hash!=='#'+view)history.pushState(null,'','#'+view);
  applyWorkspaceView(view,{focus:true});
}

function renderStats(records) {
  $('stats').replaceChildren();
  const stats = [
    [mode==='personal'?'Local observations':'Sample observations', records.length, ''],
    [mode==='personal'?'Local high-risk signals':'Sample high-risk signals', records.filter(r => r.risk.level === 'high').length, 'high'],
    ['Open for review', records.filter(r => r.status === 'open').length, 'review'],
    ['Reviewed / follow-up', records.filter(r => ['reviewed', 'follow-up'].includes(r.status)).length, 'done'],
  ];
  for (const [name, number, style] of stats) {
    const stat = el('div', undefined, `stat ${style}`);
    stat.append(el('small', name), el('strong', String(number)));
    $('stats').append(stat);
  }
}

function renderEvents(records) {
  $('events').replaceChildren();
  if (!records.length) { $('events').append(el('p', 'No observations match this filter.', 'empty')); selected = null; return; }
  if (!records.some(r => r.key === selected)) selected = records.find(r => r.risk.level === 'high')?.key ?? records[0].key;
  for (const r of records) {
    const profile = ledger.profiles.get(r.event.profileId);
    const button = el('button', undefined, 'event');
    button.type = 'button';
    button.setAttribute('aria-pressed', String(selected === r.key));
    button.append(el('span', mode === 'personal' && r.event.kind === 'approval' ? r.risk.reason : r.event.label, 'event-title'), el('span', label[r.risk.level], `risk ${r.risk.level}`), el('small', `${profile.name} · ${kind[r.event.kind]}`), el('span', status[r.status], 'state'));
    button.addEventListener('click', () => {
      selected = r.key;
      render();
      $('events').querySelector('[aria-pressed="true"]')?.focus();
    });
    $('events').append(button);
  }
}

function renderDetail() {
  const panel = $('detail'); panel.replaceChildren();
  const record = ledger.records.get(selected);
  if (!record) { panel.append(el('p', 'Choose an observation to inspect.')); return; }
  const { event, risk } = record;
  const profile = ledger.profiles.get(event.profileId);
  const heading = el('h2', risk.reason);
  heading.tabIndex = -1;
  panel.append(el('span', `${label[risk.level]} · ${kind[event.kind]}`, `risk ${risk.level}`), heading, el('p', risk.recommendation));
  const data = [['Wallet', profile.name], ['Source', event.source], ['Chain', networkById(event.chainId) ? `${networkById(event.chainId).name} (${event.chainId})` : `EVM chain ${event.chainId}`], ['Status', status[record.status]], ['Policy', profile.description]];
  if (event.kind === 'delegation') {
    const before = describeCode(event.before), after = describeCode(event.after);
    data.push(['Before', before.target ?? before.kind], ['After', after.target ?? after.kind]);
  } else {
    if (event.hash) {data.push(['Transaction hash',event.hash]);if(event.assetKind!=='native')data.push(['Log index',event.logIndex]);}
    if (event.origin === 'rpc') data.push(['Observed block', event.blockNumber]);
    if (mode === 'personal' && BigInt(event.amount) !== UINT256_MAX) data.push([event.assetKind==='native'?'ETH':'Token units',formatTokenAmount(event.amount, profile.decimals)]);
    data.push(['Token',event.assetKind==='native'?'Native ETH (no contract)':event.token], [event.kind === 'approval' ? 'Spender' : 'Recipient', event.counterparty], ['Amount (raw)', BigInt(event.amount) === UINT256_MAX ? 'Unlimited (uint256 max)' : event.amount]);
  }
  const dl = el('dl');
  for (const [term, value] of data) dl.append(el('dt', term), el('dd', String(value)));
  panel.append(dl);
  if (mode === 'personal' && event.kind === 'approval') {
    panel.append(el('p', 'Historical observations do not establish current allowance. Check the token contract directly before taking action.', 'approval-detail-note'));
    const current = el('p', 'Current allowance: not checked');
    current.setAttribute('role','status');
    const check = el('button','Check current on-chain allowance','secondary');
    check.type = 'button';
    check.addEventListener('click', async () => {
      check.disabled = true;
      current.textContent = 'Reading allowance from selected public RPC…';
      try {
        const result = await readAllowance(profile,event.counterparty,environment);
        const currentRisk = classifyEvent(profile,{...event, amount:result.amount});
        current.textContent = 'Current allowance at block ' + result.block + ': ' + (BigInt(result.amount) === UINT256_MAX ? 'Unlimited (uint256 max)' : formatTokenAmount(result.amount,profile.decimals) + ' token units') + ' · ' + currentRisk.reason;
      } catch (error) { current.textContent = 'Allowance unavailable: ' + error.message; }
      finally { check.disabled = false; }
    });
    panel.append(check,current);
  }
  if (record.status === 'open') {
    const group = el('div', undefined, 'review-actions');
    const row = el('div', undefined, 'action-row');
    for (const [action, caption, style] of [['acknowledge', 'Acknowledge', 'primary'], ['follow-up', 'Flag for follow-up', 'secondary']]) {
      const button = el('button', caption, style);
      button.type = 'button';
      button.addEventListener('click', () => {
        try {
          if (mode === 'personal') {
            const entries = personalState.entries.map(entry =>
              entry.event.id === record.event.id && entry.event.profileId === record.event.profileId ? { ...entry, decision: action } : entry);
            persist({ ...personalState, entries });
          } else ledger.review(record.key, action);
          render();
          $('detail').querySelector('h2')?.focus();
        }
        catch (error) { message.textContent = error.message; }
      });
      row.append(button);
    }
    const message = el('p', 'Personal review only. No transaction is created.');
    message.setAttribute('role', 'status');
    group.append(row, message);
    panel.append(group);
  } else panel.append(el('p', 'No further action for this record.'));
}

function renderAudit() {
  const container = $('audit-list'); container.replaceChildren();
  const items = ledger.audit.filter(item => scope === 'all' || ledger.records.get(item.key)?.event.profileId === scope).slice().reverse();
  if (!items.length) container.append(el('p', 'No review activity yet.', 'empty'));
  for (const item of items) {
    const row = el('div', undefined, 'audit-row');
    row.append(el('span', item.actor), el('span', item.action), el('span', `${ledger.records.get(item.key).event.label} · ${item.note}`));
    container.append(row);
  }
}

function renderSavedPolicy() {
  const panel = $('saved-policy');
  panel.replaceChildren();
  const profile = mode === 'personal' ? ledger.profiles.get(scope) : null;
  panel.hidden = !profile;
  if (!profile) return;
  panel.append(el('h2', 'Saved wallet policy'));
  const fields = [
    ['Wallet', profile.name], ['Type', profile.type === 'cold' ? 'Personal cold wallet' : 'Personal wallet'],
    ['Address', profile.address], ['Network', networkById(profile.chainId)?.name ?? String(profile.chainId)], ['Chain ID', profile.chainId], ...(profile.assetKind==='native'?[]:[['ERC-20 token',profile.token]]),
    ['Asset',profile.assetKind==='native'?'Native ETH':profile.tokenName||tokenByAddress(profile.chainId,profile.token)?.symbol||'Custom ERC-20'], ['Unfamiliar transfer limit', BigInt(profile.transferLimit)===UINT256_MAX ? 'Not configured (legacy policy)' : formatTokenAmount(profile.transferLimit, profile.decimals)], ...(profile.assetKind==='native'?[]:[['Approval limit',formatTokenAmount(profile.allowanceLimit,profile.decimals)],['Unfamiliar spender',profile.unfamiliarSpenderHigh?'High risk':'Review']]),
    ['Known recipients',profile.trustedRecipients],
    ...(profile.assetKind==='native'?[]:[['Trusted spenders',profile.trustedSpenders]])
  ];
  const dl = el('dl');
  for (const [term,value] of fields) {
    const dd=el('dd');
    if(Array.isArray(value)) {
      if(!value.length)dd.textContent='None';
      else {const list=el('ol',undefined,'saved-address-list');for(const address of value)list.append(el('li',address));dd.append(list);}
    } else dd.textContent=String(value);
    dl.append(el('dt',term),dd);
  }
  panel.append(dl);
  const actions = el('div', undefined, 'policy-actions');
  const exportButton = el('button', 'Export alert policy (JSON)', 'secondary');
  exportButton.type = 'button';
  exportButton.addEventListener('click', () => {
    const file = new Blob([JSON.stringify(exportAlertPolicy(profile), null, 2) + '\n'], { type: 'application/json' });
    const url = URL.createObjectURL(file);
    const link = el('a'); link.href = url; link.download = 'wallet-guardian-alert-policy.json';
    link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  actions.append(exportButton,el('p',profile.assetKind==='native'?'Native ETH uses transaction observations, not a standard Reactive log subscription. Policy draft only.':'Export for reviewing a future Reactive alert-only deployment. This does not deploy or enable a subscription.'));
  panel.append(actions);
}

function observerRow(event,p,cached=false,observer=null){
  const row=el('div',undefined,'observer-event');
  row.dataset.risk=event.risk.toLowerCase();
  const title=el('div',undefined,'observer-event-title');title.append(el('span',event.risk,'risk '+event.risk.toLowerCase()),el('strong',event.kind+' · '+event.reason));
  row.append(title,el('p',short(event.counterparty)+' · '+formatTokenAmount(event.amount,p.decimals)+' '+assetLabel(p)+' · source log #'+event.sourceIndex+(event.revision?' · policy revision '+event.revision:'')+(cached?' · cached':' · live query')));
  const links=el('div',undefined,'observer-links');
  for(const [title,url] of [['Source transaction','https://sepolia.etherscan.io/tx/'+event.sourceTx],['Reactive decision','https://lasna.reactscan.net/tx/'+event.reactiveTx]]){
    const link=el('a',title);link.href=url;link.target='_blank';link.rel='noopener noreferrer';links.append(link);
  }
  row.append(links);
  if(cached&&observer){
    const actions=el('div',undefined,'observer-actions');
    actions.append(el('span','Local review: '+(event.review??'unreviewed')));
    for(const [decision,title] of [['acknowledged','Acknowledge'],['follow-up','Flag for follow-up']]){
      const button=el('button',title,'secondary');button.type='button';button.disabled=!!storageError||event.review===decision;
      button.addEventListener('click',()=>{
        try{persist(reviewObserverEvent(personalState,p.id,observer,event.id,decision));renderReactivePanel();}
        catch(error){$('observer-status').textContent=error.message;}
      });actions.append(button);
    }
    row.append(actions);
  }
  return row;
}
function currentProtectionStatus(result){
  if(!result?.snapshot)return protectionReadiness(null);
  let gas=DEFAULT_REACTION_GAS;
  try{gas=currentAssumedGas();}catch{}
  const quote=Date.now()-feeCheckedAt<=120000?feeResult?.quote:null;
  const state=protectionReadiness(result.snapshot,quote,gas);
  if(!result.checkedAt||Date.now()-result.checkedAt>180000)return {...state,code:'stale',title:'Snapshot needs refresh',tone:'unknown',detail:'Previous snapshot at Lasna block '+result.snapshot.head+'. Refresh before relying on its status. '+state.detail};
  return state;
}
function renderProtectionSummary(p,result){
  const card=$('protection-readiness');card.replaceChildren();
  const state=currentProtectionStatus(result);
  const title=!p.observerAddress?'No linked observer':state.title;
  card.dataset.state=state.tone;
  const top=el('div',undefined,'readiness-heading');top.append(el('span','Reactive protection status','readiness-label'),el('h3',title));
  card.append(top,el('p',p.observerAddress?state.detail:'Deploy or link a testnet observer. No chain-side rule is active for this profile through this page.'));
  const steps=el('div',undefined,'readiness-steps');
  for(const [name,value] of [['Monitoring',state.monitor],['Asset scope',state.assets],['Snapshot',result?.snapshot?'Lasna block '+result.snapshot.head:'Not verified']]){
    const cell=el('div');cell.append(el('small',name),el('strong',value));steps.append(cell);
  }
  card.append(steps,el('small','Hot Wallet EOA balances are outside the guarded vault. This is not a guarantee of future event delivery.','readiness-foot'));
}
function renderVaultTransitions(snapshot){
  const panel=$('vault-transitions');panel.replaceChildren();
  const transitions=snapshot?.vault?.transitions??[];
  panel.append(el('h3','Protective hold evidence'));
  if(!transitions.length){panel.append(el('p','No hold transition in the current '+(snapshot?.from??'')+'–'+(snapshot?.head??'')+' block window. Current state is independently read from the contract.','approval-note'));return;}
  for(const event of transitions.slice(-10).reverse()){
    const row=el('div',undefined,'hold-evidence-row');
    const headline=el('strong',event.kind==='applied'?'Hold applied · Reactive decision':'Hold released · owner action');
    row.append(headline,el('small','Lasna block '+event.block+' · '+(BigInt(snapshot.head)-BigInt(event.block)>=12n?'12-block confirmed':'Awaiting confirmation')+(event.revision?' · rule revision '+event.revision:'')));
    if(event.reason)row.append(el('p',event.reason,'hold-reason'));
    const links=el('div',undefined,'observer-links');
    for(const [name,url] of [['Reactive transaction','https://lasna.reactscan.net/tx/'+event.reactiveTx],...(event.sourceTx?[['Source event','https://sepolia.etherscan.io/tx/'+event.sourceTx]]:[])]){
      const a=el('a',name+' ↗');a.href=url;a.target='_blank';a.rel='noopener noreferrer';links.append(a);
    }
    row.append(links);panel.append(row);
  }
}
function renderObserverOverview(){
  const panel=$('reactive-overview');
  const profiles=[...ledger.profiles.values()].filter(p=>supportedObserverProfile(p)&&p.observerAddress);
  panel.hidden=environment!=='development'||profiles.length===0;
  $('observer-total').textContent=profiles.length+' linked';
  const list=$('observer-overview-list');list.replaceChildren();
  const count=[...observerAlerts.values()].reduce((sum,n)=>sum+n,0);
  $('observer-alert-banner').textContent=count?count+' newly confirmed high-risk signal(s) in this session. Select a wallet policy to review.':'Newly confirmed high-risk decisions will appear here. Initial history does not trigger duplicate alerts.';
  for(const p of profiles){
    const result=observerResults.get(p.id);
    const status=currentProtectionStatus(result);
    const button=el('button',undefined,'coverage-row');button.dataset.state=result?.snapshot?status.tone:'unknown';
    const description=el('span',undefined,'coverage-identity');description.append(el('strong',p.name),el('small',assetLabel(p)+' · '+short(p.observerAddress)));
    button.append(description,el('span',result?.snapshot?status.title:result?.message??'Not checked','coverage-state'),el('span','→','coverage-arrow'));
    button.type='button';button.addEventListener('click',()=>{scope=p.id;selected=null;openView('protection');});
    list.append(button);
  }
}
function currentAssumedGas(){
  return validateReactionGas(Number($('fee-assumed-gas').value));
}
function renderFeeBudget(snapshot=null){
  $('fee-refresh').disabled=feeBusy;
  const area=$('fee-budget-results');area.replaceChildren();
  $('fee-status').textContent=feeBusy?'Reading Lasna system pricing…':feeResult?.message??'Fee quote not read yet.';
  $('fee-status').dataset.state=feeBusy?'loading':feeResult?.quote?'info':feeResult?'unknown':'empty';
  const quote=feeResult?.quote;
  $('observer-plan-estimate').textContent='Read a current fee quote to estimate the requested quota.';
  if(!quote)return;
  try{
    const gas=currentAssumedGas();
    const fee=estimateReactionFee(quote,gas);
    const rows=[['Estimated fee / execution',formatTokenAmount(fee,18)+' lREACT'],['Pricing block',quote.block],['Scenario gas price',formatTokenAmount(quote.priceWei,9)+' gwei'],['Coefficient / 1000',quote.coefficientPer1000],['Extra gas',quote.extraGas],['Payment gas cap',quote.maxChargeGas]];
    if(snapshot){
      const budget=estimateBudget(snapshot,quote,gas);
      rows.push(['Visible execution funds',formatTokenAmount(budget.visibleFundsWei,18)+' lREACT'],['Estimated execution capacity',budget.debtBlocked?'Blocked by debt':budget.estimatedExecutions],['Active quota covered',budget.debtBlocked?'Blocked':snapshot.active?budget.estimatedQuotaCoverage+'/'+snapshot.remaining:'Not active']);
      if(budget.estimatedQuotaShortfallWei!==null&&snapshot.active)rows.push(['Estimated quota shortfall',formatTokenAmount(budget.estimatedQuotaShortfallWei,18)+' lREACT']);
      area.append(el('p',assessObserverHealth(snapshot,quote,{assumedGas:gas}).text,'approval-note'));
    }
    const metrics=el('div',undefined,'observer-metrics fee-metrics');
    for(const [index,[key,value]] of rows.entries()){const box=el('div',undefined,index===0?'metric-feature':undefined);box.append(el('span',key),el('strong',String(value)));metrics.append(box);}
    area.append(metrics);
    const quota=Number($('observer-plan-form').elements.quota.value);
    if(Number.isInteger(quota)&&quota>=1&&quota<=100)$('observer-plan-estimate').textContent='Estimated execution budget for '+quota+' reactions: '+formatTokenAmount((BigInt(fee)*BigInt(quota)).toString(),18)+' lREACT (excludes deployment and owner transaction gas).';
  }catch(error){area.append(el('p',error.message,'approval-note'));}
}
async function refreshFeeQuote(force=false){
  if(environment!=='development'||feeBusy||(!force&&Date.now()-feeCheckedAt<60000))return;
  const generation=observerGeneration;feeBusy=true;
  renderReactivePanel();
  try{
    const quote=await readFeeQuote();
    if(generation===observerGeneration){feeResult={quote,message:'System parameters at Lasna block '+quote.block+'; gas price is a current RPC estimate.'};feeCheckedAt=Date.now();}
  }catch(error){if(generation===observerGeneration){feeResult={message:'Fee quote unavailable: '+error.message};feeCheckedAt=Date.now();}}
  finally{feeBusy=false;renderReactivePanel();}
}
function renderTelegramPanel(){
  const profiles=[...ledger.profiles.values()].filter(p=>p.observerAddress&&supportedObserverProfile(p));
  $('telegram-panel').hidden=environment!=='development';
  $('telegram-linked').textContent=profiles.length+' linked observer(s)';
  $('telegram-export').disabled=!profiles.length||profiles.length>10||!!storageError;
  if(profiles.length>10)$('telegram-status').textContent='Notifier supports up to 10 observers per configuration. Select fewer linked policies.';
}
function downloadJson(value,name){
  const url=URL.createObjectURL(new Blob([JSON.stringify(value,null,2)+'\n'],{type:'application/json'}));
  const a=el('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function selectedWalletProvider(){
  // Only an injected browser provider; never request secrets or a private key.
  const provider=globalThis.okxwallet??globalThis.ethereum;
  if(!provider||typeof provider.request!=='function')throw Error('Open Personal in a browser with an installed compatible wallet');
  return provider;
}
const policySessionKey=p=>'wallet-guardian.pending-policy.v1:'+p.id;
function pendingPolicy(p){
  if(policySessions.has(p.id))return policySessions.get(p.id);
  try{
    const record=JSON.parse(sessionStorage.getItem(policySessionKey(p))??'null');
    if(record?.pending?.hash&&/^0x[0-9a-f]{64}$/i.test(record.pending.hash)&&record.pending.observer===p.observerAddress){
      policySessions.set(p.id,record);return record;
    }
  }catch{}
  return null;
}
function storePolicySession(p,session){
  policySessions.set(p.id,session);
  try{if(session?.pending)sessionStorage.setItem(policySessionKey(p),JSON.stringify(session));else sessionStorage.removeItem(policySessionKey(p));}catch{}
}
function renderPolicyOperation(p,result){
  const state=p?pendingPolicy(p):null,snapshot=result?.snapshot;
  const supported=environment==='development'&&p?.observerAddress&&['v2','guarded'].includes(snapshot?.version)&&snapshot.observer===p.observerAddress;
  $('policy-update-wallet').disabled=walletBusy||!!storageError||!supported||!!state?.pending||!!ownerSessions.get(p?.id)?.hash||!!vaultSessions.get(p?.id)?.hash;
  $('policy-verify-wallet').disabled=walletBusy||!!storageError||!state?.pending;
  $('policy-reconcile-wallet').hidden=!state?.pending;
  $('policy-reconcile-wallet').disabled=walletBusy||!!storageError||!state?.pending;
  $('policy-local-save').disabled=walletBusy||!!storageError||!!state?.pending;
  $('policy-chain-message').textContent=state?.message??(supported?'Apply risk fields to the same linked observer. User wallet confirmation is required; local policy changes only after receipt verification.':'Link and verify a configurable Lasna observer to apply rules on-chain.');
}
function renderDeploymentPanel(p,snapshot){
  const state=deploymentSessions.get(p.id),ownerState=ownerSessions.get(p.id),vaultState=vaultSessions.get(p.id),policyState=pendingPolicy(p);
  const form=$('direct-deploy-form');
  for(const field of form.querySelectorAll('input,select'))field.disabled=walletBusy||!!state?.hash||!!p.observerAddress;
  $('deploy-review').disabled=walletBusy||!!state?.hash||!!p.observerAddress||!!storageError;
  $('deploy-submit').disabled=walletBusy||!state?.review||!!state?.hash||!!p.observerAddress||!!storageError;
  $('deploy-verify').disabled=walletBusy||!state?.hash||!!p.observerAddress||!!storageError;
  const summary=$('deploy-review-summary');summary.replaceChildren();
  if(state?.review){
    const r=state.review,box=el('div',undefined,'deployment-review');
    box.append(el('h3',r.variant==='guarded'?'Guarded test vault':'Alert-only observer'),el('p','Owner: '+r.owner),el('p','Network: Reactive Lasna (5318007)'),el('p','Monitored wallet: '+p.address),el('p','Execution funding: '+r.funding+' lREACT · estimated deployment gas: '+r.gas+' units'),el('p','Planned start quota: '+r.quota+' · starts only after separate confirmation.'));
    summary.append(box);
  }
  if(state?.hash){
    const a=el('a','View deployment transaction');a.href='https://lasna.reactscan.net/tx/'+state.hash;a.target='_blank';a.rel='noopener noreferrer';summary.append(a);
  }
  $('deploy-status').textContent=p.observerAddress?'Observer linked. Verify its state below; unlink locally before preparing a separate deployment.':state?.message??'Select Reactive Lasna in your wallet, then review. Guarded mode requires a separate owner; execution funding does not fund the vault.';
  const ownerAction=$('observer-operation-form').elements.action.value;
  $('owner-start-wallet').textContent=ownerAction==='pause'?(snapshot?.cleanupPending?'Retry cleanup with wallet':'Pause with wallet'):'Start with wallet';
  $('owner-start-wallet').disabled=walletBusy||!!storageError||!snapshot||!['v2','guarded'].includes(snapshot.version)||snapshot.observer!==p.observerAddress||!!ownerState?.hash||!!policyState?.pending||!!vaultState?.hash||(ownerAction==='start'?(snapshot.active||snapshot.cleanupPending):!snapshot.active&&!snapshot.cleanupPending);
  $('owner-verify-wallet').disabled=walletBusy||!ownerState?.hash;
  if(ownerState?.message)$('observer-operation-status').textContent=ownerState.message;
  const vault=snapshot?.vault,area=$('vault-summary');
  $('test-vault-panel').hidden=!vault;
  area.replaceChildren();
  if(vault){
    renderVaultTransitions(snapshot);
    $('vault-state').textContent=vault.locked?'Hold active':'Available';
    $('vault-state').dataset.state=vault.locked?'high':'info';
    area.append(el('p','Verified test vault: '+vault.address,'approval-note'),el('p','Owner: '+snapshot.owner,'approval-note'),el('p','Vault balance: '+formatTokenAmount(vault.balance,18)+' lREACT · '+(vault.locked?'Withdrawals held':'Owner withdrawals available'),'approval-note'));
    const action=$('vault-action-form').elements.action;
    for(const option of action.options)option.disabled=vault.locked?option.value!=='release':option.value==='release';
    if(action.selectedOptions[0]?.disabled)action.value=vault.locked?'release':'deposit';
    $('vault-action-form').elements.amount.disabled=walletBusy||action.value==='release';
    $('vault-action').disabled=walletBusy||!!storageError||!!vaultState?.hash||!!policyState?.pending||!!ownerState?.hash;
    $('vault-verify').disabled=walletBusy||!vaultState?.hash;
    $('vault-status').textContent=vaultState?.message??'Manual owner actions only. Confirm the testnet, amount and destination in your wallet.';
  }
}
function renderReactivePanel() {
  renderObserverOverview();renderTelegramPanel();renderReactiveIncidents();
  const p=ledger.profiles.get(scope);
  const panel=$('reactive-panel');
  const supported=environment==='development' && supportedObserverProfile(p);
  panel.hidden=!supported;
  if(!supported){observerScope=null;renderPolicyOperation(p,null);return;}
  if(observerScope!==p.id){
    observerScope=p.id;
    $('observer-address').value=p.observerAddress??'';
  }
  const result=observerResults.get(p.id);
  renderProtectionSummary(p,result);
  renderPolicyOperation(p,result);
  $('observer-link').disabled=observerPending||walletBusy||!!storageError||!!pendingPolicy(p)?.pending;
  $('observer-refresh').disabled=observerPending||!p.observerAddress;
  $('observer-unlink').disabled=observerPending||walletBusy||!p.observerAddress||!!storageError||!!pendingPolicy(p)?.pending;
  $('observer-status').textContent=result?.message??(p.observerAddress?'Saved observer · not checked in this session':'No observer linked. Verify a deployed contract against this profile.');
  $('observer-status').dataset.state=result?.snapshot?'info':observerPending?'loading':result?'unknown':'empty';
  $('observer-operations').hidden=!result?.snapshot||result.snapshot.observer!==p.observerAddress;
  renderFeeBudget(result?.snapshot);
  renderDeploymentPanel(p,result?.snapshot);
  const area=$('observer-results');area.replaceChildren();
  if(result?.snapshot){
    const v=result.snapshot;
    const status=lifecycle(v);
    const stats=el('div',undefined,'observer-metrics observer-summary-metrics');
    for(const [key,value] of [['Execution state',status.title],['Remaining observations',v.remaining],['Recent high-risk signals',String(v.events.filter(e=>e.risk==='High').length)],['Balance',formatTokenAmount(v.balance,18)+' lREACT'],['Reserves',formatTokenAmount(v.reserves,18)+' lREACT'],['Debt',formatTokenAmount(v.debt,18)+' lREACT']]){
      const box=el('div',undefined,key==='Execution state'?'metric-state':undefined);
      if(key==='Execution state')box.dataset.state=status.level;
      if(key==='Debt'&&BigInt(v.debt)>0n)box.dataset.state='high';
      box.append(el('span',key),el('strong',value));stats.append(box);
    }
    area.append(el('p','Observer owner: '+v.owner,'approval-note'),el('p',v.version==='guarded'?'Guarded test vault observer · revision '+v.revision+' · exact trusted-list match':v.version==='v2'?'Configurable observer · revision '+v.revision+' · exact trusted-list match':'Original observer · listed trusted addresses verified; extra entries cannot be enumerated.','approval-note'),stats,el('p',status.detail,'approval-note'),el('p','Lasna block '+v.head+' · '+v.events.length+' observations in blocks '+v.from+'–'+v.head+'.','approval-note'));
    const contract=el('a','Open observer in Reactscan');contract.href='https://lasna.reactscan.net/address/'+v.observer;contract.target='_blank';contract.rel='noopener noreferrer';area.append(contract);
    const provisional=v.events.filter(e=>BigInt(e.block)+12n>BigInt(v.head));
    if(provisional.length){area.append(el('h3','Recent · awaiting confirmation'));for(const event of provisional)area.append(observerRow(event,p));}
  }
  const history=$('observer-history');history.replaceChildren();
  const bindings=(personalState.observerArchive??[]).filter(b=>b.profileId===p.id);
  $('observer-history-export').disabled=bindings.length===0;
  if(bindings.length){
    history.append(el('h3','Confirmed observation history (local cache)'));
    for(const b of bindings){
      const details=el('details');details.open=b.observer===p.observerAddress;
      details.append(el('summary',short(b.observer)+' · '+b.events.length+' records · '+b.events.filter(e=>e.risk==='High'&&!e.review).length+' unreviewed High'+(b.observer===p.observerAddress?' · linked':' · former observer')));
      details.append(el('p','Last confirmed-through block '+b.lastConfirmed+'. '+(b.gap?'A sync gap exists. ':'')+(b.truncated?'Older records were truncated by storage limits. ':'')+'Cached records are not a complete independent chain index.','approval-note'));
      for(const event of b.events)details.append(observerRow(event,p,true,b.observer));
      history.append(details);
    }
  }
  if(!result && !observerPending && p.observerAddress && p.autoSync) queueMicrotask(()=>{
    if(!observerPending && scope===p.id && environment==='development' && !observerResults.has(p.id)) syncObserver(p,p.observerAddress,false);
  });
}

async function syncObserver(p,address,link){
  if(observerPending||storageError||environment!=='development'||!supportedObserverProfile(p))return;
  const generation=observerGeneration;
  observerPending=true;
  observerResults.set(p.id,{message:'Reading and verifying observer on Lasna…'});
  renderReactivePanel();
  try {
    const snapshot=await readObserverSnapshot(p,address);
    if(generation!==observerGeneration)return;
    const current=personalState.profiles.find(x=>x.id===p.id);
    if(!current||(!link&&current.observerAddress!==snapshot.observer))return;
    const next=link?{...personalState,profiles:personalState.profiles.map(profile=>profile.id===p.id?{...profile,observerAddress:snapshot.observer}:profile)}:personalState;
    const merged=mergeObserverHistory(next,p.id,snapshot);
    persist(merged.state);
    observerResults.set(p.id,{snapshot,checkedAt:Date.now(),message:'Verified supported runtime, wallet, token, thresholds and listed trusted addresses. Snapshot at Lasna block '+snapshot.head+'.'});
    if(merged.newHigh.length){
      observerAlerts.set(p.id,(observerAlerts.get(p.id)??0)+merged.newHigh.length);
      if(browserAlerts&&globalThis.Notification?.permission==='granted'){
        try{new Notification('Wallet Guardian · risk alert',{body:merged.newHigh.length+' newly confirmed high-risk Reactive observation(s). Open Personal to review.'});}catch{}
      }
    }
  } catch(error){
    if(generation===observerGeneration)observerResults.set(p.id,{message:'Observer unavailable: '+error.message+'. Saved history is retained.'});
  } finally {
    observerPending=false;
    renderReactivePanel();
    if(environment==='development'&&generation===observerGeneration)refreshFeeQuote();
  }
}
async function refreshLinkedRound(){
  if(mode!=='personal'||observerPending||storageError||environment!=='development')return;
  const generation=observerGeneration;
  const profiles=[...ledger.profiles.values()].filter(p=>p.autoSync&&p.observerAddress&&supportedObserverProfile(p));
  if(!profiles.length)return;
  // Bound RPC traffic and rotate through all enabled profiles.
  for(let i=0;i<Math.min(3,profiles.length);i++){
    if(generation!==observerGeneration||observerPending)break;
    await syncObserver(profiles[(observerRound+i)%profiles.length],profiles[(observerRound+i)%profiles.length].observerAddress,false);
  }
  observerRound=(observerRound+3)%profiles.length;
}

function renderPolicyEditor(){
  const p=ledger.profiles.get(scope),editor=$('policy-editor');
  editor.hidden=!p;
  if(!p){policyEditorScope=null;return;}
  if(policyEditorScope===p.id)return;
  policyEditorScope=p.id;editor.open=false;
  const form=$('policy-edit-form'),f=form.elements;
  f.transferLimit.value=formatTokenAmount(p.transferLimit,p.decimals);
  f.allowanceLimit.value=formatTokenAmount(p.allowanceLimit,p.decimals);
  f.trustedRecipients.value=p.trustedRecipients.join('\n');f.trustedSpenders.value=p.trustedSpenders.join('\n');
  f.unfamiliarSpenderHigh.checked=p.unfamiliarSpenderHigh;f.autoSync.checked=p.autoSync;
  const native=p.assetKind==='native';
  for(const id of ['edit-approval-field','edit-spenders-field','edit-strict-field'])$(id).hidden=native;
  f.allowanceLimit.disabled=native;f.trustedSpenders.disabled=native;f.unfamiliarSpenderHigh.disabled=native;
  $('policy-edit-message').textContent='';
}

function renderCurrentRisk(){
  $('observer-notifications').textContent=browserAlerts?'Disable browser alerts':'Enable browser alerts';
  $('account-alert-banner').textContent=accountAlerts.size?accountAlerts.size+' wallet(s) had a newly observed delegation change during this session. Select the associated wallet to review.':'';
  const p=ledger.profiles.get(scope);
  const allowancePanel=$('current-allowance-panel');
  allowancePanel.hidden=!p||p.assetKind==='native';
  if(allowanceScope!==scope){allowanceScope=scope;$('allowance-target').value='';}
  if(p&&p.assetKind!=='native'){
    const v=allowanceSnapshots.get(p.id),area=$('allowance-results');area.replaceChildren();
    $('allowance-form').querySelector('button').disabled=allowanceBusy;
    $('allowance-status').textContent=v?.message??'Check up to 20 known or observed spender addresses. Unknown spenders cannot be enumerated.';
    if(v?.data)for(const row of v.data.rows){
      const div=el('div',undefined,'allowance-entry');
      const risk=row.amount===null?null:classifyEvent(p,{kind:'approval',chainId:p.chainId,wallet:p.address,token:p.token,counterparty:row.spender,amount:row.amount});
      div.append(el('span',row.spender),el('strong',row.amount===null?'Unavailable':(BigInt(row.amount)===UINT256_MAX?'Unlimited':formatTokenAmount(row.amount,p.decimals)+' '+assetLabel(p))+' · '+risk.reason));area.append(div);
    }
  }
  const panel=$('account-state-panel');
  panel.hidden=!p||![1,11155111].includes(p.chainId);
  if(!panel.hidden){
    const key=accountKey(p),a=accountStates.get(key);
    const cached=(personalState.accountChecks??[]).find(c=>c.key===key);
    $('account-state-refresh').disabled=accountBusy;
    $('account-state-status').textContent=a?.message??(cached?'Saved snapshot at block '+cached.latest.block+' · not refreshed in this session.':'Not checked. Read account code directly at a named block.');
    const area=$('account-state-result');area.replaceChildren();
    const v=a?.data??cached?.latest;
    if(v){
      if(v.kind==='delegated'){
        area.append(el('strong','Review · Delegation code present','risk high'),el('p','Delegate: '+v.target+' · verify that this is intended. This snapshot does not establish malicious intent.'));
      }else if(v.kind==='empty')area.append(el('strong','No delegation code observed at this block'));
      else area.append(el('strong','Account has other contract code · outside delegation classification'));
    }
    if(cached?.changes?.length){
      const history=el('details');history.append(el('summary','Stored account-state snapshots ('+cached.changes.length+')'));
      for(const c of cached.changes)history.append(el('p','Block '+c.block+' · '+c.kind+(c.target?' · '+c.target:'')));
      area.append(history);
    }
  }
}
async function checkAllowancePanel(p,optional){
  if(allowanceBusy||!p||p.assetKind==='native')return;
  const generation=observerGeneration;
  allowanceBusy=true;allowanceSnapshots.set(p.id,{message:'Reading current allowances…'});renderCurrentRisk();
  try{
    const extras=optional.trim()?[normalizeAddress(optional.trim())]:[];
    const local=ledger.list(p.id).filter(r=>r.event.kind==='approval').map(r=>r.event.counterparty).reverse();
    const chain=(personalState.observerArchive??[]).filter(b=>b.profileId===p.id).flatMap(b=>b.events.filter(e=>e.kind==='Approval').map(e=>e.counterparty));
    const all=[...new Set([...extras,...chain,...local,...p.trustedSpenders])];
    if(!all.length)throw new Error('Enter a spender address or sync observed approval events first');
    const data=await readAllowances(p,all.slice(0,20),environment);
    if(generation===observerGeneration)allowanceSnapshots.set(p.id,{data,message:'Source-chain block '+data.block+' · '+data.rows.length+' of '+all.length+' known/observed addresses checked. Unavailable results are not zero.'});
  }catch(error){if(generation===observerGeneration)allowanceSnapshots.set(p.id,{message:'Allowance check unavailable: '+error.message});}
  finally{allowanceBusy=false;renderCurrentRisk();}
}
async function checkAccountPanel(p){
  if(accountBusy||!p)return;
  const generation=observerGeneration;
  const key=accountKey(p);
  accountBusy=true;accountStates.set(key,{message:'Reading account code…'});renderCurrentRisk();
  try{
    const data=await readAccountState(p,environment);
    if(generation===observerGeneration){
      const merged=mergeAccountCheck(personalState,p,data);
      persist(merged.state);
      accountStates.set(key,{data,message:'Source-chain block '+data.block+(merged.newDelegation?' · delegation state changed; review the new target.':' · current code snapshot only.')});
      if(merged.newDelegation)accountAlerts.set(key,true);
      if(merged.newDelegation&&browserAlerts&&globalThis.Notification?.permission==='granted'){
        try{new Notification('Wallet Guardian · account state',{body:'An observed account delegation changed. Review the current account state.'});}catch{}
      }
    }
  }catch(error){if(generation===observerGeneration)accountStates.set(key,{message:'Account state unavailable: '+error.message+'. Saved snapshot retained.'});}
  finally{accountBusy=false;renderCurrentRisk();}
}

function render() {
  renderProfiles();
  if (mode === 'personal') {renderSavedPolicy();renderReactivePanel();renderPolicyEditor();renderCurrentRisk();renderWorkspaceContext();}
  else renderDemoContext();
  const records = ledger.list(scope);
  $('scope-label').textContent = `${scope === 'all' ? 'All wallets' : ledger.profiles.get(scope).name} · ${mode === 'personal' ? 'RPC and optional manual observations' : 'synthetic observations'}`;
  renderStats(records);
  const filter = $('risk-filter').value;
  if (mode === 'personal') {
    renderApprovalSummary(records);
    const selectedProfile=ledger.profiles.get(scope);
    $('approval-management').hidden=selectedProfile?.assetKind==='native';
    const approvalTab=document.querySelector('[data-kind="approval"]');
    approvalTab.hidden=selectedProfile?.assetKind==='native';
    if(selectedProfile?.assetKind==='native'&&eventKind==='approval'){eventKind='all';for(const b of document.querySelectorAll('[data-kind]'))b.setAttribute('aria-pressed',String(b.dataset.kind==='all'));}
    $('sync-now').disabled = syncBusy || !ledger.profiles.has(scope) || !!storageError;
    const profile = ledger.profiles.get(scope);
    $('permission-note').textContent = profile ? 'Profile saved. Source-chain records are read-only; linked observer status is shown separately. RPC: ' + networkById(profile.chainId).rpc : 'Select or save a wallet profile to review monitoring permissions.';
  }
  renderEvents(records.filter(r => (eventKind === 'all' || r.event.kind === eventKind) && matchesRiskFilter(r.risk.level,filter)));
  renderDetail();
  renderAudit();
}

// The proof is a previously verified receipt record; it is not a live network query.
async function loadEvidence() {
  try {
    const response = await fetch('../deployment-v3.json');
    if (!response.ok) throw new Error('Evidence unavailable');
    const data = await response.json();
    const txs = [ ['Sepolia source', 'https://sepolia.etherscan.io/tx/', data.transactions.positiveSource], ['Lasna react()', 'https://lasna.reactscan.net/tx/', data.transactions.positiveReact], ['Sepolia callback', 'https://sepolia.etherscan.io/tx/', data.transactions.positiveCallback] ];
    const chain = $('chain-links'); chain.replaceChildren();
    for (const [index, [name, base, hash]] of txs.entries()) {
      if (!/^0x[0-9a-fA-F]{64}$/.test(hash)) throw new Error('Invalid evidence hash');
      if (index) {
        const arrow = el('span', '→');
        arrow.setAttribute('aria-hidden', 'true');
        chain.append(arrow);
      }
      const a = el('a', `${name} ↗`); a.href = base + hash; a.target = '_blank'; a.rel = 'noopener'; chain.append(a);
    }
  } catch { $('chain-links').replaceChildren(el('span', 'Local evidence file unavailable')); }
}

async function loadApprovalEvidence() {
  const container = $('approval-evidence');
  const status = $('approval-status');
  try {
    const response = await fetch('../v4-verification.json');
    if (!response.ok) throw new Error('Evidence unavailable');
    const data = await response.json();
    const hashPattern = /^0x[0-9a-fA-F]{64}$/;
    if (!Array.isArray(data.observations) || !hashPattern.test(data.deploymentTransaction)) throw new Error('Invalid evidence');
    container.replaceChildren();
    const summary = el('p', `${data.observations.length} recorded on-chain observations. The observer only records risk; it does not transfer the monitored token.`, 'proof-summary');
    container.append(summary);
    const deployment = el('a', 'Lasna observer deployment');
    deployment.href = 'https://lasna.reactscan.net/tx/' + data.deploymentTransaction;
    deployment.target = '_blank'; deployment.rel = 'noopener';
    container.append(deployment);
    for (const observation of data.observations) {
      if (!hashPattern.test(observation.sourceTransaction) || !hashPattern.test(observation.reactiveTransaction)) throw new Error('Invalid observation reference');
      const displayAmount = formatCampAmount(observation.amountRaw);
      const displayRisk = observation.risk === 'ZeroAllowance' ? 'Zero allowance' : String(observation.risk);
      const row = el('div', undefined, 'proof-row');
      row.append(el('strong', displayRisk), el('span', displayAmount, 'proof-amount'));
      const links = el('span', undefined, 'proof-links');
      for (const [name, origin, hash] of [['Source', 'https://sepolia.etherscan.io/tx/', observation.sourceTransaction], ['Lasna', 'https://lasna.reactscan.net/tx/', observation.reactiveTransaction]]) {
        const a = el('a', name + ' ↗'); a.href = origin + hash; a.target = '_blank'; a.rel = 'noopener'; links.append(a);
      }
      row.append(links); container.append(row);
    }
    status.textContent = data.status === 'verified' ? 'Verified testnet' : 'Testnet observations';
  } catch {
    status.textContent = 'Evidence unavailable';
    container.replaceChildren(el('p', 'No local V4 verification record is available.', 'empty'));
  }
}

function renderApprovalSummary(records) {
  const counts = approvalSummary(records);
  const container = $('approval-summary');
  container.replaceChildren();
  const metrics = [
    ['Approval events', counts.total, ''],
    ['High risk', counts.high, 'high'],
    ['Unlimited observations', counts.unlimited, 'high'],
    ['Zero allowance observations', counts.zero, ''],
    ['Awaiting review', counts.open, 'review']
  ];
  for (const [name, count, style] of metrics) {
    const item = el('div', undefined, 'approval-metric ' + style);
    item.append(el('small', name), el('strong', String(count)));
    container.append(item);
  }
}

async function loadObserverEvidence(){
  const container=$('observer-proof');
  try{
    const response=await fetch('../observer-deployment.json');
    if(!response.ok)throw new Error('Missing record');
    const data=await response.json();
    if(data.status!=='deployed-subscriptions-and-two-observations-verified'||!data.sourceMatches?.every(v=>v===true)||data.reactiveReceiptStatuses?.some(v=>v!=='0x1')||data.observations?.length!==2)throw new Error('Incomplete record');
    const hash=value=>{if(!/^0x[0-9a-f]{64}$/i.test(value))throw new Error('Invalid transaction record');return value;};
    const details=el('p','Historical scope: Sepolia CAMP · Transfer and Approval · two successful system-delivered risk decisions.');
    const contract=el('a','WalletRiskObserver on Reactscan');contract.href='https://lasna.reactscan.net/address/'+normalizeAddress(data.observer);contract.target='_blank';contract.rel='noopener noreferrer';
    container.replaceChildren(details,contract);
    for(const event of data.observations){
      const row=el('div',undefined,'observer-event');
      const description=event.kind===0&&event.risk===0&&event.reason===0?'Transfer · Info · Known recipient':event.kind===1&&event.risk===0&&event.reason===3?'Approval · Info · Zero allowance':null;
      if(!description)throw new Error('Unexpected recorded observation');
      row.append(el('strong',description));
      const links=el('div',undefined,'observer-links');
      for(const [title,url] of [['Source transaction','https://sepolia.etherscan.io/tx/'+hash(event.sourceTransaction)],['Reactive decision','https://lasna.reactscan.net/tx/'+hash(event.reactiveTransaction)]]){
        const link=el('a',title);link.href=url;link.target='_blank';link.rel='noopener noreferrer';links.append(link);
      }
      row.append(links);container.append(row);
    }
    $('observer-proof-status').textContent='2 verified observations';
  }catch{
    container.replaceChildren(el('p','Historical observer evidence is unavailable.'));
    $('observer-proof-status').textContent='Unavailable';
  }
}

async function loadConfigurableEvidence(){
  const container=$('configurable-proof'),badge=$('configurable-proof-status');
  try{
    const response=await fetch('../configurable-observer-deployment.json');
    if(!response.ok)throw Error('Record unavailable');
    const data=await response.json();
    if(data.status!=='dynamic-policy-and-quota-verified'||data.deploymentReceiptStatus!=='0x1'||data.startReceiptStatus!=='0x1'||data.updateReceiptStatus!=='0x1'||data.firstSourceReceiptStatus!=='0x1'||data.firstReactiveReceiptStatus!=='0x1'||data.secondSourceReceiptStatus!=='0x1'||data.secondReactiveReceiptStatus!=='0x1')throw Error('Verification incomplete');
    const hash=value=>{if(!/^0x[0-9a-f]{64}$/i.test(value))throw Error('Invalid transaction');return value;};
    const first=data.firstObservation,second=data.secondObservation;
    if(first.revision!=='1'||second.revision!=='2'||first.risk!=='Info'||second.risk!=='High'||first.kind!=='Transfer'||second.kind!=='Transfer'||first.counterparty!==second.counterparty||first.amount!==second.amount||data.finalSnapshot.active||data.finalSnapshot.remaining!=='0')throw Error('Unexpected verification record');
    const lead=el('div',undefined,'comparison-intro');
    lead.append(el('p','Both transfers were signed between controlled test accounts. Reactive evaluated each using the rule revision in force at execution.'));
    const link=el('a','Inspect deployed observer ↗');link.href='https://lasna.reactscan.net/address/'+normalizeAddress(data.observer);link.target='_blank';link.rel='noopener noreferrer';lead.append(link);
    const compare=el('div',undefined,'proof-comparison');
    const row=p=>{
      const r=el('div',undefined,'comparison-cell');r.dataset.risk=p.risk.toLowerCase();
      const top=el('div',undefined,'comparison-top');top.append(el('span','Revision '+p.revision,'comparison-revision'),el('span',p.risk,'risk '+p.risk.toLowerCase()));
      r.append(top,el('strong','1 CAMP','comparison-amount'),el('p',p.reason,'comparison-reason'));
      const links=el('div',undefined,'observer-links');
      for(const [title,url] of [['Source ↗','https://sepolia.etherscan.io/tx/'+hash(p.sourceTx)],['Reactive ↗','https://lasna.reactscan.net/tx/'+hash(p.reactiveTx)]]){
        const a=el('a',title);a.href=url;a.target='_blank';a.rel='noopener noreferrer';links.append(a);
      }
      r.append(links);return r;
    };
    const change=el('div',undefined,'comparison-change');
    change.append(el('span','→','comparison-arrow'),el('strong','Rule updated'),el('p','Threshold 1 → 0.5 CAMP; trusted recipient removed.'));
    const update=el('a','Owner update ↗');update.href='https://lasna.reactscan.net/tx/'+hash(data.updateTransaction);update.target='_blank';update.rel='noopener noreferrer';change.append(update);
    compare.append(row(first),change,row(second));
    const foot=el('div',undefined,'comparison-foot');foot.append(el('span','✓ Both decisions verified'),el('span','✓ Quota exhausted and observer stopped'));
    container.replaceChildren(lead,compare,foot);
    badge.textContent='Verified revisions 1 → 2';badge.classList.add('verified');
  }catch{
    badge.textContent='Not fully verified';container.replaceChildren(el('p','No completed configurable-observer testnet verification record is available.'));
  }
}

async function loadOperationalEvidence(){
  const container=$('operations-proof'),badge=$('operations-proof-status');
  try{
    const responses=await Promise.all([fetch('live-fee-quote-verification.json'),fetch('operational-ui-verification.json'),fetch('../notifier-dry-run-evidence.txt')]);
    if(responses.some(r=>!r.ok))throw Error('Evidence unavailable');
    const [fee,ui,dry]=await Promise.all([responses[0].json(),responses[1].json(),responses[2].text()]);
    if(fee.status!=='live-read-only-pricing-and-budget-verified'||ui.status!=='browser-export-and-live-fee-verified'||ui.actualSigningOrTelegramDelivery!==false||!dry.includes('no Telegram API calls')||!dry.includes('confirmed high-risk observations'))throw Error('Evidence incomplete');
    const grid=el('div',undefined,'demo-ops-grid');
    const left=el('div',undefined,'demo-fee-card');
    left.append(el('span','Live pricing scenario','comparison-revision'),el('strong',formatTokenAmount(fee.budget.feeWei,18)+' lREACT','comparison-amount'),el('p','Estimated for '+fee.budget.assumedGas.toLocaleString('en-US')+' assumed react() gas units at block '+fee.quote.block+'. Actual fees vary.'));
    const feeLink=el('a','Inspect pricing evidence ↗');feeLink.href='live-fee-quote-verification.json';feeLink.target='_blank';feeLink.rel='noopener noreferrer';left.append(feeLink);
    const right=el('div',undefined,'demo-notifier-card');
    const top=el('div',undefined,'comparison-top');top.append(el('strong','Independent Telegram worker'),el('span','Dry-run only','tag'));right.append(top,el('p','Read confirmed High and stopped-observer messages from real Lasna. No Telegram credentials or delivery were used.'));
    const alert=el('div',undefined,'notification-preview');alert.append(el('span','High · Transfer above limit','risk high'),el('p','Revision 2 · captured verified source and Reactive transaction links.'));right.append(alert);
    const out=el('a','Inspect dry-run output ↗');out.href='../notifier-dry-run-evidence.txt';out.target='_blank';out.rel='noopener noreferrer';right.append(out);
    grid.append(left,right);container.replaceChildren(grid);
    badge.textContent='Read-only verified';badge.classList.add('verified');
  }catch{badge.textContent='Evidence unavailable';container.replaceChildren(el('p','Operational proof could not be loaded.'));}
}
function setEventKind(next) {
  eventKind = next; selected = null;
  for (const button of document.querySelectorAll('[data-kind]')) button.setAttribute('aria-pressed', String(button.dataset.kind === next));
  render();
}

$('risk-filter').addEventListener('change', () => { selected = null; render(); });
if (mode === 'demo') {
  demoFixtures = await import('./fixtures.mjs');
  recoveryDemo=mountRecoveryDemo();
  $('replay').addEventListener('click', () => {
    scope='all';eventKind='all';$('risk-filter').value=currentView==='alerts'?'attention':'all';
    for(const b of document.querySelectorAll('[data-kind]'))b.setAttribute('aria-pressed',String(b.dataset.kind==='all'));
    reset();
  });
  reset();
  loadEvidence();
  loadApprovalEvidence();
  loadObserverEvidence();
  loadConfigurableEvidence();
  loadOperationalEvidence();
} else {
  const editors=[['recipient','trustedRecipients'],['spender','trustedSpenders']].map(([prefix,field])=>({prefix,field,values:[],generation:0,loading:false}));
  function renderAddressEditor(editor) {
    const prefix=editor.prefix;
    $(editor.field).value=editor.values.join(',');
    const rows=$(prefix+'-rows'); rows.replaceChildren();
    if(!editor.values.length) rows.append(el('p','No addresses added','address-empty'));
    for(const [index,address] of editor.values.entries()){
      const row=el('div',undefined,'address-row');
      const remove=el('button','Remove','address-remove');remove.type='button';remove.setAttribute('aria-label','Remove '+address);
      remove.addEventListener('click',()=>{editor.values.splice(index,1);renderAddressEditor(editor);});
      row.append(el('span',String(index+1),'address-index'),el('code',address),remove);rows.append(row);
    }
  }
  function resetAddressEditors() {
    for(const editor of editors) {
      editor.values=[];editor.generation++;editor.loading=false;
      $(editor.prefix+'-input').value='';$(editor.prefix+'-file').value='';
      $(editor.prefix+'-file').disabled=false;
      message(editor.prefix+'-message','');
      renderAddressEditor(editor);
    }
  }
  async function parseAddressFile(file) {
    if(!file||file.size>MAX_FILE_BYTES) throw new Error('Use a CSV or XLSX file of at most 1 MB');
    const extension=file.name.split('.').at(-1)?.toLowerCase();
    if(!['csv','xlsx'].includes(extension)) throw new Error('Choose a UTF-8 CSV or XLSX file');
    const bytes=await file.arrayBuffer();
    return new Promise((resolve,reject)=>{
      const worker=new Worker('./address-import-worker.js');
      const timeout=setTimeout(()=>{worker.terminate();reject(new Error('Import timed out; try a smaller file'));},8000);
      function done(){clearTimeout(timeout);worker.terminate();}
      worker.onmessage=({data})=>{done();data.ok?resolve(data.result):reject(new Error(data.error));};
      worker.onerror=()=>{done();reject(new Error('Spreadsheet parser unavailable'));};
      worker.postMessage({bytes,extension},[bytes]);
    });
  }
  for(const editor of editors) {
    const prefix=editor.prefix;
    const add=()=>{
      try{
        const address=normalizeAddress($(prefix+'-input').value.trim());
        const size=editor.values.length;
        editor.values=mergeAddresses(editor.values,[address]);
        renderAddressEditor(editor);
        $(prefix+'-input').value='';
        message(prefix+'-message',editor.values.length>size?'Address added to draft.':'Address already in list.');
      }catch(error){message(prefix+'-message',error.message,true);}
    };
    $(prefix+'-add').addEventListener('click',add);
    $(prefix+'-input').addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();add();}});
    $(prefix+'-file').addEventListener('change',async event=>{
      const file=event.target.files?.[0];if(!file)return;
      const generation=editor.generation;
      editor.loading=true; event.target.disabled=true;
      message(prefix+'-message','Reading spreadsheet locally…');
      try{
        const result=await parseAddressFile(file);
        if(editor.generation!==generation)return;
        const before=editor.values.length;
        editor.values=mergeAddresses(editor.values,result.addresses);
        renderAddressEditor(editor);
        message(prefix+'-message',String(editor.values.length-before)+' addresses added to draft; '+result.invalid+' invalid rows skipped; '+result.duplicates+' duplicate rows. Review before saving.');
      }catch(error){if(editor.generation===generation)message(prefix+'-message',error.message,true);}
      finally{if(editor.generation===generation){editor.loading=false;event.target.disabled=false;event.target.value='';}}
    });
  }
  function updateTokenChoices() {
    const select=$('token-select');
    select.replaceChildren();
    const placeholder=el('option','Choose a Token');placeholder.value='';placeholder.disabled=true;placeholder.selected=true;select.append(placeholder);
    if(supportsNativeEth($('network-select').value)){const native=el('option','ETH — Native Ether');native.value='native';select.append(native);}
    for(const token of tokensFor($('network-select').value)){
      const option=el('option',token.symbol+' — '+token.name);option.value=token.address;select.append(option);
    }
    const custom=el('option','Custom token address');custom.value='custom';select.append(custom);
    updateTokenInfo();
  }
  function updateTokenInfo() {
    const choice=$('token-select').value;
    const native=choice==='native';
    const preset=tokenByAddress($('network-select').value,choice);
    $('custom-token-name-field').hidden=choice!=='custom';
    $('custom-token-name').disabled=choice!=='custom';
    if(choice!=='custom')$('custom-token-name').value='';
    $('token-address-field').hidden=native;
    $('token-address').disabled=native;
    $('token-address').required=!native;
    $('token-address').readOnly=choice!=='custom';
    $('token-address').value=preset?.address??'';
    $('approval-limit-field').hidden=native;
    $('approval-limit').disabled=native;
    $('approval-limit').required=!native;
    $('spender-editor').hidden=native;
    $('strict-approval-field').hidden=native;
    $('recipient-editor').classList.toggle('wide',native);
    $('transfer-limit-label').textContent=native?'Unfamiliar transfer limit (ETH)':'Unfamiliar transfer limit ('+(preset?.symbol??'token units')+')';
    $('token-description').textContent=native?'Native ETH has no token address or Approval events. Observes direct successful outbound value transactions.':
      preset?'Selected '+preset.symbol+'. Contract address and precision are configured automatically.':
      choice==='custom'?'Enter the public token contract. Precision is read from the selected RPC on save.':'Choose a token for this network.';
    $('token-address').placeholder=choice==='custom'?'0x…':'Choose a token first';
  }
  $('token-select').addEventListener('change',updateTokenInfo);
  function updateNetworkChoices() {
    for(const select of [$('network-select'),$('recovery-network')]){
      select.replaceChildren();
      for(const net of networksFor(environment)) {
        const option = el('option',net.name); option.value=String(net.id); select.append(option);
      }
    }
    updateNetworkInfo();
  }
  function updateNetworkInfo() {
    const network = networkById($('network-select').value);
    $('network-id').textContent = 'Chain ID: ' + network.id;
    $('rpc-address').textContent = 'Public RPC: ' + network.rpc;
    updateTokenChoices();
  }
  $('network-select').addEventListener('change',updateNetworkInfo);
  async function syncProfile(profile) {
    if (syncBusy || storageError) return;
    syncBusy = true;
    const activeEnvironment = environment;
    $('dev-testing').disabled=true;
    $('sync-now').disabled=true;
    $('sync-status').textContent='Fetching recent '+(profile.assetKind==='native'?'native ETH transactions':'ERC-20 logs')+' for '+profile.name+'…';
    try {
      const result = await readRecentEvents(profile,activeEnvironment);
      if (activeEnvironment !== environment) return;
      const next = mergeObservations(personalState,result.events);
      const added = next.entries.length-personalState.entries.length;
      persist(next);
      $('sync-status').textContent = 'RPC blocks ' + result.from + '–' + result.to + ': ' + added + ' new observations; ' + result.skipped + (result.native?' reverted transactions skipped. Direct ETH transactions only; not full history.':' invalid logs skipped. Not full history.');
      render();
    } catch(error) {
      $('sync-status').textContent = 'Chain sync unavailable: ' + error.message + '. Previously saved records preserved.';
    } finally {
      syncBusy=false; $('dev-testing').disabled=false; render();
    }
  }
  $('sync-now').addEventListener('click',()=>{const p=ledger.profiles.get(scope);if(p) syncProfile(p);});
  async function autoSyncProfiles() {
    const generation=observerGeneration;
    const profiles=[...ledger.profiles.values()].filter(p=>p.autoSync);
    const checked=new Set();
    for(const p of profiles.slice(0,10)){
      if(generation!==observerGeneration)break;
      await syncProfile(p);
      if([1,11155111].includes(p.chainId)&&!checked.has(accountKey(p))){
        checked.add(accountKey(p));await checkAccountPanel(p);
      }
    }
  }
  async function refreshSourcesRound(){
    if(syncBusy||saveBusy||storageError||accountBusy)return;
    const profiles=[...ledger.profiles.values()].filter(p=>p.autoSync);
    if(!profiles.length)return;
    const generation=observerGeneration,checked=new Set();
    for(let i=0;i<Math.min(2,profiles.length);i++){
      if(generation!==observerGeneration||syncBusy||saveBusy)break;
      const p=profiles[(sourceRound+i)%profiles.length];
      await syncProfile(p);
      if(generation!==observerGeneration)break;
      if([1,11155111].includes(p.chainId)&&!checked.has(accountKey(p))){
        checked.add(accountKey(p));await checkAccountPanel(p);
      }
    }
    sourceRound=(sourceRound+2)%profiles.length;
  }
  setInterval(refreshSourcesRound,120000);
  $('policy-edit-form').addEventListener('submit',event=>{
    event.preventDefault();
    const p=ledger.profiles.get(scope);if(!p||storageError)return;
    if(observerPending||syncBusy||walletBusy||pendingPolicy(p)?.pending){$('policy-edit-message').textContent='Wait for the current synchronization to finish.';return;}
    try{
      const data=Object.fromEntries(new FormData(event.target));
      data.autoSync=event.target.elements.autoSync.checked;
      data.unfamiliarSpenderHigh=event.target.elements.unfamiliarSpenderHigh.checked;
      const next=editPolicy(personalState,p.id,data);
      const updated=next.profiles.find(x=>x.id===p.id);
      if(p.observerAddress&&!updated.observerAddress&&!confirm('The chain policy is unchanged by this local edit. Unlink this observer? It remains on-chain until its owner stops it.'))return;
      persist(next);observerResults.delete(p.id);observerAlerts.delete(p.id);allowanceSnapshots.delete(p.id);policyEditorScope=null;observerScope=null;
      render();$('policy-editor').open=true;$('policy-edit-message').textContent='Local policy saved. '+(p.observerAddress&&!updated.observerAddress?'Previous observer detached; link a matching observer after configuring it.':'Policy is ready for review.');
    }catch(error){$('policy-edit-message').textContent=error.message;}
  });
  $('allowance-form').addEventListener('submit',event=>{event.preventDefault();checkAllowancePanel(ledger.profiles.get(scope),$('allowance-target').value);});
  $('account-state-refresh').addEventListener('click',()=>checkAccountPanel(ledger.profiles.get(scope)));
  $('fee-refresh').addEventListener('click',()=>refreshFeeQuote(true));
  $('fee-assumed-gas').addEventListener('change',()=>renderFeeBudget(observerResults.get(scope)?.snapshot));
  function selectedObserverForWallet(){
    const p=ledger.profiles.get(scope);
    if(environment!=='development'||!supportedObserverProfile(p)||storageError)throw Error('Select a Sepolia ERC-20 profile in Dev Testing');
    return p;
  }
  function setWalletBusy(value){
    walletBusy=value;
    $('dev-testing').disabled=value||saveBusy||syncBusy;
    renderReactivePanel();
  }
  const deploymentInput=()=>{
    const f=$('direct-deploy-form').elements;
    return {variant:f.variant.value,quota:Number(f.quota.value),funding:f.funding.value};
  };
  $('policy-update-wallet').addEventListener('click',async()=>{
    if(walletBusy)return;
    let p;
    try{
      p=selectedObserverForWallet();
      if(!p.observerAddress||pendingPolicy(p)?.pending||ownerSessions.get(p.id)?.hash||vaultSessions.get(p.id)?.hash)throw Error('Verify pending transactions before updating policy');
      const f=$('policy-edit-form');
      if(!f.reportValidity())return;
      const data=Object.fromEntries(new FormData(f));
      data.autoSync=f.elements.autoSync.checked;
      data.unfamiliarSpenderHigh=f.elements.unfamiliarSpenderHigh.checked;
      const proposed=editPolicy(personalState,p.id,data).profiles.find(x=>x.id===p.id);
      setWalletBusy(true);
      const snapshot=await readObserverSnapshot(p,p.observerAddress);
      const review=await reviewPolicyUpdate(selectedWalletProvider(),p,proposed,snapshot);
      const desc='Update risk rules for '+snapshot.observer+' on Lasna? Current revision '+snapshot.revision+'; transfer limit '+formatTokenAmount(proposed.transferLimit,p.decimals)+', approval limit '+formatTokenAmount(proposed.allowanceLimit,p.decimals)+'. Trusted recipients '+proposed.trustedRecipients.length+', spenders '+proposed.trustedSpenders.length+'. Gas estimate '+review.gas+' units. This does not grant token permissions.';
      if(!confirm(desc))return;
      const hash=await submitStart(selectedWalletProvider(),review);
      const pending=makePendingPolicyUpdate(review,hash,p,proposed);
      storePolicySession(p,{pending,message:'Policy update submitted: '+hash+'. The old local policy is retained until receipt and new revision are verified.'});
    }catch(error){if(p)storePolicySession(p,{...pendingPolicy(p),message:error.message+'; check wallet history before retrying.'});}
    finally{setWalletBusy(false);}
  });
  $('policy-verify-wallet').addEventListener('click',async()=>{
    if(walletBusy)return;
    let p,state;
    try{
      p=selectedObserverForWallet();state=pendingPolicy(p);
      if(!state?.pending)throw Error('No pending policy update');
      setWalletBusy(true);
      const verified=await verifyPolicyUpdate(state.pending,p);
      if(!verified){storePolicySession(p,{...state,message:'Policy update receipt pending. Do not send again.'});return;}
      const current=personalState.profiles.find(x=>x.id===p.id);
      if(!current||JSON.stringify(exportAlertPolicy(current))!==state.pending.previousPolicy||current.observerAddress!==state.pending.observer)throw Error('Local profile changed. Reconcile manually.');
      const next={...personalState,profiles:personalState.profiles.map(x=>x.id===p.id?verified.profile:x)};
      const merged=mergeObserverHistory(next,p.id,verified.snapshot);persist(merged.state);
      observerResults.set(p.id,{snapshot:verified.snapshot,checkedAt:Date.now(),message:'On-chain policy revision '+verified.snapshot.revision+' verified; observer link and prior decisions retained.'});
      storePolicySession(p,{message:'Verified revision '+verified.snapshot.revision+'. Local policy synchronized. If using Telegram, export the updated config.'});policyEditorScope=null;allowanceSnapshots.delete(p.id);
      render();if(scope===p.id)$('policy-editor').open=true;
    }catch(error){if(p)storePolicySession(p,error.message==='Policy update transaction failed'?{message:'Policy update failed; the previous local policy remains.'}:{...state,message:error.message+'; previous local policy retained.'});}
    finally{setWalletBusy(false);}
  });
  $('policy-reconcile-wallet').addEventListener('click',async()=>{
    if(walletBusy)return;
    let p,state;
    try{
      p=selectedObserverForWallet();state=pendingPolicy(p);
      if(!state?.pending)throw Error('No pending policy update');
      setWalletBusy(true);
      const receipt=await readPolicyUpdateReceipt(state.pending);
      if(!receipt){storePolicySession(p,{...state,message:'Transaction is still pending. Do not discard or resend.'});return;}
      if(receipt.status==='0x1'&&!confirm('The update transaction is confirmed, but local rules have not been synchronized. Clear this pending reference and reconcile the policy manually? This does not change the chain or automatically send another transaction.'))return;
      storePolicySession(p,{message:receipt.status==='0x1'?'Completed transaction reference cleared. Original local rules retained; verify the current on-chain configuration manually.':'Failed transaction reference cleared; original local policy retained.'});
      await syncObserver(p,p.observerAddress,false);
    }catch(error){if(p)storePolicySession(p,{...state,message:error.message});}
    finally{setWalletBusy(false);}
  });
  $('direct-deploy-form').addEventListener('input',()=>{
    const p=ledger.profiles.get(scope);if(!p)return;
    const state=deploymentSessions.get(p.id);
    if(state&&!state.hash)deploymentSessions.delete(p.id);
    renderReactivePanel();
  });
  $('direct-deploy-form').addEventListener('submit',async event=>{
    event.preventDefault();if(walletBusy)return;
    let p;
    try{
      p=selectedObserverForWallet();
      if(p.observerAddress)throw Error('Observer already linked');
      if(deploymentSessions.get(p.id)?.hash)throw Error('Verify the pending deployment first');
      const {variant,quota,funding}=deploymentInput();
      setWalletBusy(true);
      const review=await reviewDeployment(selectedWalletProvider(),p,variant,quota,funding);
      deploymentSessions.set(p.id,{review,message:'Review the network, owner, funding, and gas estimate. Deploy only if correct.'});
    }catch(error){if(p)deploymentSessions.set(p.id,{message:error.message});else $('deploy-status').textContent=error.message;}
    finally{setWalletBusy(false);}
  });
  $('deploy-submit').addEventListener('click',async()=>{
    if(walletBusy)return;
    let p,state;
    try{
      p=selectedObserverForWallet();state=deploymentSessions.get(p.id);
      if(!state?.review||state.hash||p.observerAddress)throw Error('Review a new deployment first');
      const {variant,quota,funding}=deploymentInput();
      if(!confirm('Deploy the reviewed Lasna testnet observer with '+funding+' lREACT execution funding plus wallet gas?'))return;
      setWalletBusy(true);
      const hash=await submitDeployment(selectedWalletProvider(),state.review,p,variant,quota,funding);
      deploymentSessions.set(p.id,{...state,hash,message:'Transaction submitted. Verify receipt and runtime before linking. No automatic start.'});
    }catch(error){if(p)deploymentSessions.set(p.id,{...state,message:error.message+'. Check wallet history before retrying.'});}
    finally{setWalletBusy(false);}
  });
  $('deploy-verify').addEventListener('click',async()=>{
    if(walletBusy)return;
    let p,state;
    try{
      p=selectedObserverForWallet();state=deploymentSessions.get(p.id);
      if(!state?.hash||!state.review||p.observerAddress)throw Error('No pending deployment to verify');
      setWalletBusy(true);
      const snapshot=await verifyDeployment(state.review,state.hash,p);
      if(!snapshot){deploymentSessions.set(p.id,{...state,message:'Receipt still pending. Do not submit another deployment.'});return;}
      const current=personalState.profiles.find(x=>x.id===p.id);
      if(!current||current.observerAddress||environment!=='development'||JSON.stringify(exportAlertPolicy(current))!==JSON.stringify(exportAlertPolicy(p)))throw Error('Profile changed; use Verify & link manually');
      const next={...personalState,profiles:personalState.profiles.map(x=>x.id===p.id?{...x,observerAddress:snapshot.observer}:x)};
      const merged=mergeObserverHistory(next,p.id,snapshot);persist(merged.state);
      observerResults.set(p.id,{snapshot,checkedAt:Date.now(),message:'Deployment receipt, runtime, owner and policy verified. Start is still pending your separate confirmation.'});
      deploymentSessions.set(p.id,{...state,verified:true,message:'Deployed and linked.'});
      if(scope===p.id){$('observer-address').value=snapshot.observer;$('observer-operations').open=true;$('observer-operation-form').elements.quota.value=String(state.review.quota);}
      render();
    }catch(error){if(p)deploymentSessions.set(p.id,error.message==='Deployment transaction failed'?{message:'Deployment receipt confirmed failure. Review a new request before retrying.'}:{...state,message:error.message+'; check the wallet and receipt before retrying.'});}
    finally{setWalletBusy(false);}
  });
  $('owner-start-wallet').addEventListener('click',async()=>{
    if(walletBusy)return;
    let p;
    try{
      p=selectedObserverForWallet();
      if(!p.observerAddress||ownerSessions.get(p.id)?.hash||pendingPolicy(p)?.pending||vaultSessions.get(p.id)?.hash)throw Error('Verify the linked observer or pending receipt first');
      setWalletBusy(true);
      const snapshot=await readObserverSnapshot(p,p.observerAddress);
      const {action,quota}=Object.fromEntries(new FormData($('observer-operation-form')));
      const count=Number(quota);
      const review=await reviewOwnerOperation(selectedWalletProvider(),p,snapshot,action,count);
      if(!confirm((action==='pause'?'Pause observations':'Start '+count+' observations')+' for '+snapshot.observer+' on Lasna? Gas estimate: '+review.gas+' units.'))return;
      const hash=await submitStart(selectedWalletProvider(),review);
      ownerSessions.set(p.id,{hash,action,owner:snapshot.owner,observer:snapshot.observer,message:'Owner operation submitted: '+hash+'. Verify receipt before retrying.'});
    }catch(error){if(p)ownerSessions.set(p.id,{message:error.message});}
    finally{setWalletBusy(false);}
  });
  $('owner-verify-wallet').addEventListener('click',async()=>{
    if(walletBusy)return;
    let p;
    try{
      p=selectedObserverForWallet();const state=ownerSessions.get(p.id);
      if(!state?.hash)throw Error('No pending owner operation');
      setWalletBusy(true);
      const receipt=await readLasnaRpc('eth_getTransactionReceipt',[state.hash]);
      if(!receipt){ownerSessions.set(p.id,{...state,message:'Owner operation receipt pending. Do not send again.'});return;}
      if(receipt.transactionHash?.toLowerCase()!==state.hash||receipt.from?.toLowerCase()!==state.owner||receipt.to?.toLowerCase()!==state.observer)throw Error('Unexpected owner operation receipt');
      if(receipt.status!=='0x1'){ownerSessions.set(p.id,{message:'Owner operation failed. Refresh observer before reviewing another request.'});return;}
      ownerSessions.set(p.id,{message:'Owner operation confirmed. Refreshing observer state.'});
      await syncObserver(p,p.observerAddress,false);
    }catch(error){if(p)ownerSessions.set(p.id,{...ownerSessions.get(p.id),message:error.message});}
    finally{setWalletBusy(false);}
  });
  $('vault-action-form').elements.action.addEventListener('change',()=>renderReactivePanel());
  $('vault-action-form').addEventListener('submit',async event=>{
    event.preventDefault();if(walletBusy)return;
    let p;
    try{
      p=selectedObserverForWallet();if(!p.observerAddress||vaultSessions.get(p.id)?.hash||pendingPolicy(p)?.pending||ownerSessions.get(p.id)?.hash)throw Error('Link the guarded observer and verify any pending transaction first');
      setWalletBusy(true);
      const snapshot=await readObserverSnapshot(p,p.observerAddress);
      const fields=event.target.elements;
      const action=fields.action.value,amount=fields.amount.value;
      const review=await reviewVaultAction(selectedWalletProvider(),p,snapshot,action,amount);
      const desc=action==='release'?'Release protective hold':action==='deposit'?'Deposit '+amount+' lREACT into your isolated test vault':'Withdraw '+amount+' lREACT to the fixed owner';
      if(!confirm(desc+' on Lasna? Estimated gas '+review.gas+' units.'))return;
      const hash=await submitStart(selectedWalletProvider(),review);
      vaultSessions.set(p.id,{hash,owner:review.tx.from,target:review.tx.to,message:'Manual test vault transaction submitted: '+hash+'. Verify before another action.'});
    }catch(error){if(p)vaultSessions.set(p.id,{message:error.message});}
    finally{setWalletBusy(false);}
  });
  $('vault-verify').addEventListener('click',async()=>{
    if(walletBusy)return;
    let p;
    try{
      p=selectedObserverForWallet();const state=vaultSessions.get(p.id);
      if(!state?.hash)throw Error('No pending vault operation');
      setWalletBusy(true);
      const receipt=await readLasnaRpc('eth_getTransactionReceipt',[state.hash]);
      if(!receipt){vaultSessions.set(p.id,{...state,message:'Vault transaction pending. Do not send again.'});return;}
      if(receipt.transactionHash?.toLowerCase()!==state.hash||receipt.from?.toLowerCase()!==state.owner||receipt.to?.toLowerCase()!==state.target)throw Error('Unexpected vault receipt');
      vaultSessions.set(p.id,{message:receipt.status==='0x1'?'Vault transaction confirmed. Refreshing state.':'Vault transaction failed. Refreshing state.'});
      await syncObserver(p,p.observerAddress,false);
    }catch(error){if(p)vaultSessions.set(p.id,{...vaultSessions.get(p.id),message:error.message});}
    finally{setWalletBusy(false);}
  });
  $('observer-operation-form').elements.action.addEventListener('change',()=>renderReactivePanel());
  $('observer-plan-form').elements.quota.addEventListener('input',()=>renderFeeBudget(observerResults.get(scope)?.snapshot));
  $('observer-plan-form').addEventListener('submit',event=>{
    event.preventDefault();
    const p=ledger.profiles.get(scope);
    try{
      if(environment!=='development'||!supportedObserverProfile(p))throw new Error('Select a Sepolia ERC-20 development profile');
      const quota=Number(event.target.elements.quota.value);
      const plan=prepareObserver(exportAlertPolicy(p),quota,'v2');
      if(feeResult?.quote){
        const assumedGas=currentAssumedGas(),fee=estimateReactionFee(feeResult.quote,assumedGas);
        plan.executionBudgetScenario={...feeResult.quote,assumedGas,feeWei:fee,quotaBudgetWei:(BigInt(fee)*BigInt(quota)).toString(),note:'Execution estimate only; excludes deployment and owner transaction gas. Recheck immediately before funding.'};
      }
      downloadJson(plan,'wallet-guardian-lasna-v2-plan.json');
      $('observer-plan-status').textContent='V2 deployment plan exported. Review constructor arguments and fund/start the observer separately.';
    }catch(error){$('observer-plan-status').textContent=error.message;}
  });
  $('observer-operation-form').addEventListener('submit',event=>{
    event.preventDefault();const p=ledger.profiles.get(scope),v=observerResults.get(scope)?.snapshot;
    try{
      if(environment!=='development'||!v||!p?.observerAddress||v.observer!==p.observerAddress)throw Error('Refresh and verify the linked observer first');
      const action=event.target.elements.action.value,quota=Number(event.target.elements.quota.value);
      const plan=prepareOwnerOperation(v,action,quota);
      downloadJson(plan,'wallet-guardian-owner-plan.json');
      $('observer-operation-status').textContent='Owner plan exported. Confirm current chain state and wallet before using it.';
    }catch(error){$('observer-operation-status').textContent=error.message;}
  });
  $('telegram-config-form').addEventListener('submit',event=>{
    event.preventDefault();
    try{
      if(environment!=='development')throw Error('Notifier configuration is testnet-only');
      const f=event.target.elements;
      const entries=[...ledger.profiles.values()].filter(p=>p.observerAddress&&supportedObserverProfile(p)).map(p=>({observer:p.observerAddress,policy:exportAlertPolicy(p)}));
      const config=makeNotifierConfig(entries,{pollSeconds:Number(f.pollSeconds.value),lowQuota:Number(f.lowQuota.value),lowFundingExecutions:Number(f.lowFundingExecutions.value),assumedGas:currentAssumedGas(),notifyExisting:f.notifyExisting.checked});
      downloadJson(config,'wallet-guardian.notifier.local.json');
      $('telegram-status').textContent='Notifier config exported. Run the local worker with your own bot and private chat. No credentials were exported.';
    }catch(error){$('telegram-status').textContent=error.message;}
  });
  $('observer-form').addEventListener('submit',e=>{e.preventDefault();const p=ledger.profiles.get(scope);if(p)syncObserver(p,$('observer-address').value,true);});
  $('observer-refresh').addEventListener('click',()=>{const p=ledger.profiles.get(scope);if(p?.observerAddress)syncObserver(p,p.observerAddress,false);});
  $('observer-history-export').addEventListener('click',()=>{
    const p=ledger.profiles.get(scope);if(!p)return;
    const records=(personalState.observerArchive??[]).filter(b=>b.profileId===p.id);
    const archive={schema:'wallet-guardian.observer-history.v1',environment,policy:exportAlertPolicy(p),records,note:'Browser-local confirmed-record cache, not a complete verified chain index. Review marks are local.'};
    const url=URL.createObjectURL(new Blob([JSON.stringify(archive,null,2)+'\n'],{type:'application/json'}));
    const a=el('a');a.href=url;a.download='wallet-guardian-observer-history.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
  $('observer-unlink').addEventListener('click',()=>{
    const p=ledger.profiles.get(scope);if(!p?.observerAddress||observerPending||walletBusy||pendingPolicy(p)?.pending)return;
    if(!confirm('Unlink locally? This does not pause or cancel the on-chain subscription. Cached evidence remains.'))return;
    try{persist({...personalState,profiles:personalState.profiles.map(x=>x.id===p.id?{...x,observerAddress:null}:x)});observerResults.delete(p.id);observerAlerts.delete(p.id);if(deploymentSessions.get(p.id)?.verified)deploymentSessions.delete(p.id);if(!ownerSessions.get(p.id)?.hash)ownerSessions.delete(p.id);if(!vaultSessions.get(p.id)?.hash)vaultSessions.delete(p.id);observerScope=null;render();}
    catch(error){$('observer-status').textContent=error.message;}
  });
  $('observer-notifications').addEventListener('click',async()=>{
    if(browserAlerts){browserAlerts=false;$('observer-notification-status').textContent='Browser alerts disabled for this session.';renderCurrentRisk();return;}
    if(!globalThis.Notification){$('observer-notification-status').textContent='Desktop notifications are unavailable in this browser.';return;}
    try{
      browserAlerts=await Notification.requestPermission()==='granted';
      $('observer-notification-status').textContent=browserAlerts?'Browser alerts enabled for this session. New confirmed High-risk Reactive decisions and detected delegation changes trigger notifications.':'Browser permission was not granted.';
    }catch{$('observer-notification-status').textContent='Unable to request notification permission.';}
    renderCurrentRisk();
  });
  setInterval(refreshLinkedRound,60000);
  setInterval(()=>{const p=ledger.profiles.get(scope);if(environment==='development'&&supportedObserverProfile(p)){renderProtectionSummary(p,observerResults.get(p.id));renderObserverOverview();}},30000);
  function loadEnvironment(next) {
    observerGeneration++;observerScope=null;observerResults.clear();feeResult=null;feeCheckedAt=0;observerAlerts.clear();observerRound=0;sourceRound=0;policyEditorScope=null;recoveryPreferenceScope=null;allowanceScope=null;accountStates.clear();allowanceSnapshots.clear();accountAlerts.clear();recoveryBalanceSnapshots.clear();
    environment=next; document.body.dataset.environment=next; storageError=null; personalState=emptyState(); personalLedger=new ReviewLedger([]);
    try {
      const loaded=readWorkspace(localStorage,environment);
      personalState=loaded.state; personalLedger=loaded.ledger;
    } catch { storageError='Browser storage unavailable or invalid. Existing data has not been overwritten.'; }
    ledger=personalLedger;
    scope=personalState.profiles.length===1?personalState.profiles[0].id:'all';
    $('profile-card').open=personalState.profiles.length===0;
    selected=null; eventKind='all';
    $('profile-form').reset(); resetAddressEditors(); $('event-form').reset(); $('recovery-form').reset(); syncEventFields();
    $('risk-filter').value=currentView==='alerts'?'attention':'all';
    for(const b of document.querySelectorAll('[data-kind]')) b.setAttribute('aria-pressed',String(b.dataset.kind==='all'));
    $('dev-testing').checked=environment==='development';
    $('environment-label').textContent=environment==='development'?'Development · Testnets only':'Production · Mainnets only';
    $('environment-note').textContent=environment==='development'?'Only test networks; production profiles and records are excluded.':'Mainnet networks only; test profiles and records are excluded.';
    $('storage-note').textContent=storageError?'Saved workspace unavailable · edits disabled':'Stored separately in this browser · bounded recent-block sync';
    $('profile-form').querySelector('button[type=submit]').disabled=!!storageError;
    $('recovery-form').querySelector('button[type=submit]').disabled=!!storageError;
    message('recovery-message',storageError??'',!!storageError);
    message('profile-message',storageError??'',!!storageError);
    message('event-message','');
    $('sync-status').textContent='No wallet-specific chain query in this session.';
    updateNetworkChoices(); refreshEventProfiles(); render();
    if(!storageError) {autoSyncProfiles();queueMicrotask(refreshLinkedRound);}
  }
  $('dev-testing').addEventListener('change',()=>{
    if(walletBusy){$('dev-testing').checked=environment==='development';return;}
    const next=$('dev-testing').checked?'development':'production';
    try { localStorage.setItem(ENVIRONMENT_KEY,next); } catch {}
    loadEnvironment(next);
  });
  $('record-approval').addEventListener('click', () => {
    const profile=ledger.profiles.get(scope)??[...ledger.profiles.values()].find(p=>p.assetKind!=='native');
    if(!profile||profile.assetKind==='native')return;
    $('event-profile').value=profile.id;syncEventFormForProfile();
    $('event-card').open = true;
    $('event-kind').value = 'approval';
    syncEventFields();
    openView('activity');
    $('event-kind').focus();
  });
$('recovery-form').addEventListener('submit',event=>{
  event.preventDefault();
  try{
    if(storageError)throw Error('Saved workspace unavailable');
    const input=Object.fromEntries(new FormData(event.target));
    persist(addRecoveryDestination(personalState,input,environment));
    event.target.reset();renderRecoveryDestinations();renderRecoveryPreference(ledger.profiles.get(scope));
    message('recovery-message','Destination saved locally. No asset permission or transfer was requested.');
  }catch(error){message('recovery-message',error.message,true);}
});
recoveryUI=createRecoveryUI({
  getProfile:()=>ledger.profiles.get(scope),getEnvironment:()=>environment,
  getDestination:p=>recoveryDestinationFor(personalState,p.id),getProvider:selectedWalletProvider,
  isBusy:()=>walletBusy,setBusy:value=>{walletBusy=value;$('dev-testing').disabled=value||saveBusy||syncBusy;renderReactivePanel();},
  storage:localStorage,legacyStorage:sessionStorage,download:downloadJson,isStorageBlocked:()=>!!storageError
});
$('recovery-balance-refresh').addEventListener('click',()=>checkRecoveryBalance(ledger.profiles.get(scope)));
$('recovery-preference-form').addEventListener('submit',event=>{
  event.preventDefault();const p=ledger.profiles.get(scope);
  try{
    if(!p||storageError)throw Error('Choose a saved hot wallet');
    persist(setRecoveryPreference(personalState,p.id,$('recovery-preference-select').value));
    renderRecoveryPreference(p);renderReactiveIncidents();
    $('recovery-preference-message').textContent='Recovery preference saved locally. No transaction was prepared or requested.';
  }catch(error){$('recovery-preference-message').textContent=error.message;}
});
$('profile-form').addEventListener('submit', async event => {
  event.preventDefault();
  if(saveBusy||syncBusy||storageError)return;
  if(editors.some(editor=>editor.loading)){message('profile-message','Wait for spreadsheet imports to finish.',true);return;}
  const sourceEnvironment=environment;
  const submit=event.target.querySelector('button[type=submit]');
  saveBusy=true;submit.disabled=true;$('dev-testing').disabled=true;
  try {
    const data=Object.fromEntries(new FormData(event.target));
    if (networkById(data.chainId)?.environment !== sourceEnvironment) throw new Error('Choose a network in the current environment');
    const preset=tokenByAddress(data.chainId,$('token-select').value);
    if($('token-select').value==='native'&&supportsNativeEth(data.chainId)){
      data.assetKind='native';data.decimals=18;
    } else if(preset) {
      if(normalizeAddress(data.token)!==preset.address)throw new Error('Selected token does not match the preset');
      data.decimals=preset.decimals;
    } else if($('token-select').value==='custom'){
      message('profile-message','Reading token precision from the selected public RPC…');
      data.decimals=await readTokenDecimals(data.chainId,data.token,sourceEnvironment);
    } else throw new Error('Choose a token or custom address');
    const profile=makeProfile(data);
    persist(addProfile(personalState,profile));
    event.target.reset(); resetAddressEditors(); updateNetworkInfo();
    $('profile-card').open=false;
    refreshEventProfiles();
    $('event-profile').value=profile.id;syncEventFormForProfile();
    scope=profile.id;selected=null;render();
    message('profile-message','Profile saved. Manage its rules in Protection or sync records in Activity. No token approvals are requested.');
    $('profile-card').open=true;
    if(profile.autoSync){await syncProfile(profile);if([1,11155111].includes(profile.chainId)&&environment===sourceEnvironment)await checkAccountPanel(profile);}
  } catch(error){message('profile-message',error.message,true);}
  finally {saveBusy=false;submit.disabled=!!storageError;$('dev-testing').disabled=syncBusy;}
});

$('event-profile').addEventListener('change',syncEventFormForProfile);
$('event-kind').addEventListener('change', syncEventFields);
$('unlimited').addEventListener('change', syncEventFields);
$('event-form').addEventListener('submit', event => {
  event.preventDefault();
  try {
    const data = Object.fromEntries(new FormData(event.target));
    const profile = personalLedger.profiles.get(data.profileId);
    if (!profile) throw new Error('Save a wallet profile first');
    const observation = makeObservation(profile, { ...data, unlimited: $('unlimited').checked });
    persist(addObservation(personalState, observation));
    event.target.reset(); syncEventFields();
    $('event-profile').value = profile.id;syncEventFormForProfile();
    scope = profile.id;
    $('risk-filter').value = 'all';
    eventKind = observation.kind;
    for (const button of document.querySelectorAll('[data-kind]')) button.setAttribute('aria-pressed', String(button.dataset.kind === eventKind));
    selected = [...ledger.records.keys()].at(-1);
    render();
    message('event-message', 'Observation saved and classified locally.');
  } catch (error) { message('event-message', error.message, true); }
});

let initial = 'production';
try { if(localStorage.getItem(ENVIRONMENT_KEY)==='development') initial='development'; } catch {}
loadEnvironment(initial);
}
for (const button of document.querySelectorAll('[data-kind]')) button.addEventListener('click', () => setEventKind(button.dataset.kind));
applyWorkspaceView(workspaceView(location.hash));
window.addEventListener('popstate',()=>applyWorkspaceView(workspaceView(location.hash),{focus:true}));
window.addEventListener('hashchange',()=>applyWorkspaceView(workspaceView(location.hash)));
document.addEventListener('click',event=>{
  const link=event.target.closest('a[href^="#"]');
  if(!link||event.defaultPrevented||event.button!==0||event.metaKey||event.ctrlKey||event.shiftKey||event.altKey||!Object.hasOwn(WORKSPACE_VIEWS,link.hash.slice(1)))return;
  event.preventDefault();openView(link.hash.slice(1));
});
