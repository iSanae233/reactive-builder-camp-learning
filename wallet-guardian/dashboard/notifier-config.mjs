// Public, testnet-only notification configuration. Credentials are never exported.
import { normalizeAddress } from './model.mjs';
import { prepareObserver } from './observer-plan.mjs';
import { DEFAULT_REACTION_GAS,validateReactionGas } from './fee-budget.mjs';

export const NOTIFIER_SCHEMA='wallet-guardian.telegram-notifier.v1';
function bounded(value,min,max,label){
  if(!Number.isInteger(value)||value<min||value>max)throw Error('Invalid '+label);
  return value;
}
export function validateNotifierConfig(config){
  if(config?.schema!==NOTIFIER_SCHEMA||config.environment!=='development')throw Error('Only Lasna development notifier configurations are supported');
  if(!Array.isArray(config.observers)||config.observers.length<1||config.observers.length>10)throw Error('Configure 1–10 linked observers');
  if(Object.hasOwn(config,'token')||Object.hasOwn(config,'botToken')||Object.hasOwn(config,'chatId'))throw Error('Telegram credentials belong in environment variables, not configuration');
  const pollSeconds=bounded(config.pollSeconds??60,30,3600,'poll interval');
  const assumedGas=validateReactionGas(config.assumedGas??DEFAULT_REACTION_GAS);
  const lowQuota=bounded(config.lowQuota??2,1,100,'low quota threshold');
  const lowFundingExecutions=bounded(config.lowFundingExecutions??2,1,100,'low funding threshold');
  if(config.notifyExisting!==undefined&&typeof config.notifyExisting!=='boolean')throw Error('Invalid historical alert preference');
  const seen=new Set();
  const observers=config.observers.map(entry=>{
    const observer=normalizeAddress(entry.observer);
    if(/^0x0{40}$/.test(observer)||seen.has(observer))throw Error('Duplicate or zero observer address');
    seen.add(observer);
    const plan=prepareObserver(entry.policy,5,'v2');
    const [chainId,token,address,transferLimit,allowanceLimit,unfamiliarSpenderHigh,trustedRecipients,trustedSpenders]=plan.constructorArgs;
    const decimals=bounded(entry.policy.source.decimals,0,36,'token precision');
    return {observer,profile:{chainId,token,address,assetKind:'erc20',decimals,transferLimit,allowanceLimit,unfamiliarSpenderHigh,trustedRecipients,trustedSpenders}};
  });
  return {pollSeconds,assumedGas,lowQuota,lowFundingExecutions,notifyExisting:config.notifyExisting===true,observers};
}
export function makeNotifierConfig(entries,options={}){
  const config={schema:NOTIFIER_SCHEMA,environment:'development',pollSeconds:options.pollSeconds??60,assumedGas:options.assumedGas??DEFAULT_REACTION_GAS,
    lowQuota:options.lowQuota??2,lowFundingExecutions:options.lowFundingExecutions??2,notifyExisting:options.notifyExisting===true,
    observers:entries.map(({observer,policy})=>({observer,policy}))};
  validateNotifierConfig(config);
  return config;
}
