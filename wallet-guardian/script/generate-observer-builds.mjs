// Generate read-only runtime fingerprints from the local Foundry compiler output.
// Run after forge build; no network calls or deployment.
import {readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const methods=['sourceChain()','token()','watched()','transferLimit()','allowanceLimit()','strictSpender()','active()','remaining()','owner()','trustedRecipients(address)','trustedSpenders(address)','_SERVICE_PROVIDER()'];
for(const [name,output,symbol,extra] of [
  ['WalletRiskObserver','observer-build.mjs','observerBuild',[]],
  ['ConfigurableWalletRiskObserver','observer-build-v2.mjs','observerBuildV2',['policyRevision()','trustedRecipientCount()','trustedSpenderCount()']],
  ['GuardedWalletRiskObserver','observer-build-guarded.mjs','observerBuildGuarded',['policyRevision()','trustedRecipientCount()','trustedSpenderCount()','testVault()','vaultLocked()','cleanupPending()']]
]){
  const artifact=JSON.parse(await readFile(new URL('../out/'+name+'.sol/'+name+'.json',import.meta.url),'utf8'));
  const b=Buffer.from(artifact.deployedBytecode.object.replace(/^0x/,''),'hex');
  const refs=Object.values(artifact.deployedBytecode.immutableReferences).flat().sort((a,b)=>a.start-b.start);
  for(const {start,length} of refs)b.fill(0,start,start+length);
  const selectors=Object.fromEntries([...methods,...extra].map(k=>{
    const selector=artifact.methodIdentifiers[k];
    if(!/^[0-9a-f]{8}$/.test(selector))throw new Error('Missing ABI selector '+k);
    return [k,selector];
  }));
  const manifest={runtimeLength:b.length,maskedSha256:createHash('sha256').update(b).digest('hex'),immutableReferences:refs,selectors};
  await writeFile(new URL('../dashboard/'+output,import.meta.url),'// Generated from '+name+' Foundry output; immutable bytes masked.\nexport const '+symbol+' = '+JSON.stringify(manifest)+';\n');
}

// Creation bytecode and supported selectors are derived only from the pinned local build.
const creation={};
for(const [variant,name] of [['v2','ConfigurableWalletRiskObserver'],['guarded','GuardedWalletRiskObserver']]){
  const artifact=JSON.parse(await readFile(new URL('../out/'+name+'.sol/'+name+'.json',import.meta.url),'utf8'));
  const code=artifact.bytecode.object;
  if(!/^0x[0-9a-f]+$/.test(code))throw Error('Invalid creation bytecode: '+name);
  creation[variant]={code,start:artifact.methodIdentifiers['start(uint256)'],pause:artifact.methodIdentifiers['pause()'],update:artifact.methodIdentifiers['updatePolicy(uint256,uint256,bool,address[],address[])'],...(variant==='guarded'?{release:artifact.methodIdentifiers['releaseVaultHold()']}: {})};
}
const vault=JSON.parse(await readFile(new URL('../out/GuardedTestVault.sol/GuardedTestVault.json',import.meta.url),'utf8'));
const vaultBytes=Buffer.from(vault.deployedBytecode.object.slice(2),'hex');
const vaultRefs=Object.values(vault.deployedBytecode.immutableReferences).flat().sort((a,b)=>a.start-b.start);
for(const {start,length} of vaultRefs)vaultBytes.fill(0,start,start+length);
const vaultManifest={runtimeLength:vaultBytes.length,maskedSha256:createHash('sha256').update(vaultBytes).digest('hex'),immutableReferences:vaultRefs,selectors:{owner:vault.methodIdentifiers['owner()'],observer:vault.methodIdentifiers['observer()'],deposit:vault.methodIdentifiers['deposit()'],withdraw:vault.methodIdentifiers['withdraw(uint256)']}};
await writeFile(new URL('../dashboard/observer-creation.mjs',import.meta.url),'// Generated from pinned local Foundry build.\nexport const observerCreation = '+JSON.stringify(creation)+';\nexport const testVaultBuild = '+JSON.stringify(vaultManifest)+';\n');

// The allowance-recovery pair has a separate identity from read-only observer versions.
const recoveryBuilds={};
for(const name of ['AllowanceGuardian','AllowanceGuardianReactive','AllowanceGuardianReactiveV2']){
  const artifact=JSON.parse(await readFile(new URL('../out/'+name+'.sol/'+name+'.json',import.meta.url),'utf8'));
  const runtime=Buffer.from(artifact.deployedBytecode.object.slice(2),'hex');
  const refs=Object.values(artifact.deployedBytecode.immutableReferences).flat().sort((a,b)=>a.start-b.start);
  for(const {start,length} of refs)runtime.fill(0,start,start+length);
  recoveryBuilds[name]={code:artifact.bytecode.object,runtimeLength:runtime.length,maskedSha256:createHash('sha256').update(runtime).digest('hex'),immutableReferences:refs,selectors:artifact.methodIdentifiers};
}
await writeFile(new URL('../dashboard/allowance-recovery-build.mjs',import.meta.url),'// Generated from the locally compiled testnet allowance-recovery contracts.\nexport const allowanceRecoveryBuild = '+JSON.stringify(recoveryBuilds)+';\n');
