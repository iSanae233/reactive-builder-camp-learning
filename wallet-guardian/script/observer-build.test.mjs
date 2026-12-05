// Local compiler integration check. Run forge build first.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {readObserverSnapshot,verifyRuntime,RISK_TOPIC,RISK_TOPIC_V2} from '../dashboard/reactive-reader.mjs';
import {observerBuild} from '../dashboard/observer-build.mjs';
import {observerBuildV2} from '../dashboard/observer-build-v2.mjs';
const address=n=>'0x'+BigInt(n).toString(16).padStart(40,'0');
const word=n=>'0x'+BigInt(n).toString(16).padStart(64,'0');
const SYSTEM='0x8888888888888888888888888888888888888888';
const p={chainId:11155111,assetKind:'erc20',address:address(1),token:address(2),transferLimit:'10',allowanceLimit:'2',unfamiliarSpenderHigh:true,trustedRecipients:[address(3)],trustedSpenders:[]};

for(const [version,name,build,topic] of [['v1','WalletRiskObserver',observerBuild,RISK_TOPIC],['v2','ConfigurableWalletRiskObserver',observerBuildV2,RISK_TOPIC_V2]]) {
 test(version+' compiler output and RPC reader match',async()=>{
  const artifact=JSON.parse(await readFile(new URL('../out/'+name+'.sol/'+name+'.json',import.meta.url),'utf8'));
  const code=artifact.deployedBytecode.object;
  assert.equal(await verifyRuntime(code,build),true);
  const mock=(overrides={})=>async(method,params)=>{
   if(method==='eth_chainId')return '0x512577';
   if(method==='eth_blockNumber')return '0x100';
   if(method==='eth_getCode')return code;
   if(method==='eth_getBalance')return '0x1';
   if(method==='eth_getLogs'){assert.equal(params[0].topics[0],topic);return [];}
   if(method!=='eth_call')throw new Error('Unexpected request');
   const call=params[0];
   if(call.to===SYSTEM)return word(0);
   const selector=call.data.slice(2,10);
   const key=Object.keys(build.selectors).find(k=>build.selectors[k]===selector);
   const values={'sourceChain()':11155111,'token()':2,'watched()':1,'transferLimit()':10,'allowanceLimit()':2,'strictSpender()':1,'active()':1,'remaining()':3,'owner()':1,'_SERVICE_PROVIDER()':SYSTEM,'trustedRecipients(address)':1,'trustedSpenders(address)':0,'policyRevision()':2,'trustedRecipientCount()':1,'trustedSpenderCount()':0,...overrides};
   if(!Object.hasOwn(values,key))throw new Error('Unexpected getter '+key);
   return word(values[key]);
  };
  const result=await readObserverSnapshot(p,address(4),mock());
  assert.equal(result.version,version);assert.equal(result.active,true);
  assert.equal(result.revision,version==='v2'?'2':null);
  await assert.rejects(readObserverSnapshot(p,address(4),mock({'transferLimit()':11})),/threshold/);
  await assert.rejects(readObserverSnapshot(p,address(4),mock({'_SERVICE_PROVIDER()':address(8)})),/service provider/);
  if(version==='v2')await assert.rejects(readObserverSnapshot(p,address(4),mock({'trustedRecipientCount()':2})),/trust lists/);
 });
}

test('guarded observer verifies both pinned runtime builds and separate owner / vault relationship',async()=>{
 const {observerBuildGuarded}=await import('../dashboard/observer-build-guarded.mjs');
 const {observerCreation,testVaultBuild}=await import('../dashboard/observer-creation.mjs');
 const artifact=JSON.parse(await readFile(new URL('../out/GuardedWalletRiskObserver.sol/GuardedWalletRiskObserver.json',import.meta.url),'utf8'));
 const v2=JSON.parse(await readFile(new URL('../out/ConfigurableWalletRiskObserver.sol/ConfigurableWalletRiskObserver.json',import.meta.url),'utf8'));
 const vault=JSON.parse(await readFile(new URL('../out/GuardedTestVault.sol/GuardedTestVault.json',import.meta.url),'utf8'));
 assert.equal(observerCreation.v2.code,v2.bytecode.object);
 assert.equal(observerCreation.guarded.code,artifact.bytecode.object);
 const observerAddress=address(4),vaultAddress=address(5);
 const request=async(method,params)=>{
  if(method==='eth_chainId')return '0x512577';
  if(method==='eth_blockNumber')return '0x100';
  if(method==='eth_getCode')return params[0]===vaultAddress?vault.deployedBytecode.object:artifact.deployedBytecode.object;
  if(method==='eth_getBalance')return params[0]===vaultAddress?'0x10':'0x1';
  if(method==='eth_getLogs')return [];
  if(method!=='eth_call')throw Error('Unexpected test method');
  const call=params[0],selector=call.data.slice(2,10);
  if(call.to===SYSTEM)return word(0);
  if(call.to===vaultAddress)return word(selector===testVaultBuild.selectors.owner?9:4);
  const key=Object.keys(observerBuildGuarded.selectors).find(k=>observerBuildGuarded.selectors[k]===selector);
  const values={'sourceChain()':11155111,'token()':2,'watched()':1,'transferLimit()':10,'allowanceLimit()':2,'strictSpender()':1,'active()':1,'remaining()':3,'owner()':9,'_SERVICE_PROVIDER()':SYSTEM,'trustedRecipients(address)':1,'trustedSpenders(address)':0,'policyRevision()':2,'trustedRecipientCount()':1,'trustedSpenderCount()':0,'testVault()':5,'vaultLocked()':1,'cleanupPending()':0};
  if(!Object.hasOwn(values,key))throw Error('Unexpected getter '+key);
  return word(values[key]);
 };
 const snapshot=await readObserverSnapshot(p,observerAddress,request);
 assert.equal(snapshot.version,'guarded');assert.equal(snapshot.revision,'2');
 assert.deepEqual(snapshot.vault,{address:vaultAddress,locked:true,balance:'16',transitions:[]});
});
