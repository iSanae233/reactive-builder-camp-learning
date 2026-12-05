// Synthetic public data only; consumed by the isolated browser regression test.
import {readFileSync} from 'node:fs';
import {makeProfile} from '../dashboard/personal.mjs';
import {allowanceRecoveryBuild as builds} from '../dashboard/allowance-recovery-build.mjs';
const address=n=>'0x'+BigInt(n).toString(16).padStart(40,'0');
const profile=makeProfile({name:'Synthetic Hot Wallet',chainId:11155111,address:address(1),token:address(2),tokenName:'DEMO',decimals:6,transferLimit:'1',allowanceLimit:'2',trustedRecipients:'',trustedSpenders:'',autoSync:false,unfamiliarSpenderHigh:true});
const cold={id:'11155111:'+address(3),chainId:11155111,address:address(3),name:'Synthetic Cold Wallet',kind:'cold'};
const state={version:1,profiles:[profile],entries:[],recoveryDestinations:[cold],recoveryPreferences:[{profileId:profile.id,destinationId:cold.id}]};
const code={};
for(const name of Object.keys(builds))code[name]=JSON.parse(readFileSync(new URL('../out/'+name+'.sol/'+name+'.json',import.meta.url),'utf8')).deployedBytecode.object;
process.stdout.write(JSON.stringify({state,builds,code}));
