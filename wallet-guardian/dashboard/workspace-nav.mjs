// Personal page routes only. Demo keeps its original independent presentation.
export const WORKSPACE_VIEWS=Object.freeze({
  overview:{title:'Overview',description:'See your monitored wallets and recent risk signals at a glance.'},
  wallets:{title:'Wallets',description:'Add public wallet addresses and choose which networks and assets to monitor.'},
  activity:{title:'Activity',description:'Synchronize recent chain records and inspect transfers or approvals.'},
  permissions:{title:'Permissions',description:'Review observed approvals, current allowance checks and account delegation.'},
  protection:{title:'Protection',description:'Manage Reactive risk rules, observer status and emergency recovery references.'},
  alerts:{title:'Alerts',description:'Review risk observations, manage notifications and track your review decisions.'},
  settings:{title:'Settings',description:'Choose a workspace environment and understand how your data is stored.'}
});
const legacyRoutes=new Map([
  ['personal-tools','wallets'],['monitoring-permissions','activity'],['reactive-panel','protection'],
  ['approval-management','permissions'],['account-state-panel','permissions'],
  ['observations','alerts'],['telegram-panel','alerts']
]);
export function workspaceView(hash){
  const key=String(hash??'').replace(/^#/,'');
  return Object.hasOwn(WORKSPACE_VIEWS,key)?key:legacyRoutes.get(key)??'overview';
}
export function viewIncludes(value,view){
  return String(value).split(/\s+/).includes(view);
}
export function matchesRiskFilter(level,filter){
  return filter==='all'||(filter==='attention'?['high','review','unknown'].includes(level):level===filter);
}
