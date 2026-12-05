// Read-only preflight. Never sends a transaction or requests a private key.
import {readFile,writeFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {makeProfile} from '../dashboard/personal.mjs';
import {makeAllowanceRecoveryPlan,recoveryCreation,RECOVERY_PROXY} from '../dashboard/allowance-recovery.mjs';
import {allowanceRecoveryBuild} from '../dashboard/allowance-recovery-build.mjs';
if(process.argv.slice(2).some(arg=>arg!=='--v2'))throw Error('Usage: node script/prepare-recovery-testnet.mjs [--v2]');
const runUrl=new URL('../recovery-testnet-run-v2.json',import.meta.url);
try{const previous=JSON.parse(await readFile(runUrl,'utf8'));if(previous.transactions?.length||previous.status!=='prepared')throw Error('Existing run contains deployment evidence; preserve it before preparing another run');}catch(e){if(e.code!=='ENOENT')throw e;}
const owner='0x6b0c7846751c79f4a921e7b619eeb4f058714c1f';
const token='0x4d770c64d73fc6c9d2b3615b7bdc6e3d03e28759';
const cold='0xd80f0034f24e714fe24498def21e93af5127d4b0';
const endpoints={source:'https://ethereum-sepolia-rpc.publicnode.com',reactive:'https://lasna-rpc.rnk.dev/'};
const rpc=(name)=>async(method,params=[])=>{
 const response=await fetch(endpoints[name],{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jsonrpc:'2.0',id:1,method,params}),signal:AbortSignal.timeout(20000)});
 const body=await response.json();if(!response.ok||body.error||!Object.hasOwn(body,'result'))throw Error(name+' '+method+' '+JSON.stringify(body.error??response.status));return body.result;
};
const readers={source:rpc('source'),reactive:rpc('reactive')};
const account=async(name)=>{const read=readers[name];const [chainId,block,balance,nonce,pending,price]=await Promise.all([read('eth_chainId'),read('eth_blockNumber'),read('eth_getBalance',[owner,'latest']),read('eth_getTransactionCount',[owner,'latest']),read('eth_getTransactionCount',[owner,'pending']),read('eth_gasPrice')]);if(chainId!==(name==='source'?'0xaa36a7':'0x512577'))throw Error('Wrong network');if(nonce!==pending)throw Error('Existing pending transaction; inspect it before preparing a new deployment');return {chainId:Number(BigInt(chainId)),block:BigInt(block).toString(),balanceWei:BigInt(balance).toString(),nonce:Number(BigInt(nonce)),gasPriceWei:BigInt(price).toString()};};
const [source,reactive]=await Promise.all([account('source'),account('reactive')]);
const call=data=>readers.source('eth_call',[{to:token,data},'latest']);
const [decimals,balance,selfAllowance,proxyCode,tokenCode]=await Promise.all([call('0x313ce567'),call('0x70a08231'+owner.slice(2).padStart(64,'0')),call('0xdd62ed3e'+owner.slice(2).padStart(64,'0')+owner.slice(2).padStart(64,'0')),readers.source('eth_getCode',[RECOVERY_PROXY,'latest']),readers.source('eth_getCode',[token,'latest'])]);
if(BigInt(decimals)!==18n||proxyCode==='0x'||tokenCode==='0x'||BigInt(balance)<5n*10n**18n)throw Error('Token or callback route unavailable');
const profile=makeProfile({name:'Camp recovery · CAMP',chainId:11155111,address:owner,assetKind:'erc20',token,tokenName:'CAMP',decimals:18,transferLimit:'1',allowanceLimit:'1',trustedRecipients:'',trustedSpenders:'',unfamiliarSpenderHigh:true,autoSync:true});
const destination={id:'11155111:'+cold,name:'Cold test wallet',kind:'cold',chainId:11155111,address:cold};
const plan=makeAllowanceRecoveryPlan(profile,destination,{maxAmount:'5',hours:24,...(process.env.RECOVERY_EXPIRES_AT?{now:Number(process.env.RECOVERY_EXPIRES_AT)-86400}:{})});
if(BigInt(plan.config.expiresAt)<=BigInt(Math.floor(Date.now()/1000)))throw Error('Prepared policy has expired');
const cast=process.env.CAST_BINARY??'cast';
const predict=nonce=>{const output=execFileSync(cast,['compute-address',owner,'--nonce',String(nonce)],{encoding:'utf8'});const match=output.match(/Computed Address:\s*(0x[0-9a-f]{40})/i);if(!match)throw Error('Address prediction unavailable');return match[1].toLowerCase();};
const predictedEngine=predict(reactive.nonce),predictedGuardian=predict(source.nonce);
const engineTx={from:owner,value:'0x'+(15n*10n**16n).toString(16),data:recoveryCreation(plan,'engine')};
const guardianTx={from:owner,value:'0x'+(2n*10n**16n).toString(16),data:recoveryCreation(plan,'guardian',predictedEngine)};
const [engineGas,guardianGas]=await Promise.all([readers.reactive('eth_estimateGas',[engineTx]),readers.source('eth_estimateGas',[guardianTx])]);
const forecast=(tx,gas,account)=>{const fee=BigInt(gas)*BigInt(account.gasPriceWei);const value=BigInt(tx.value);if(BigInt(account.balanceWei)<value+fee*12n/10n)throw Error('Insufficient native test balance for estimated deployment plus margin');return {gasUnits:BigInt(gas).toString(),gasPriceWei:account.gasPriceWei,estimatedGasCostWei:fee.toString(),deploymentFundingWei:value.toString(),gasPlusFundingWei:(fee+value).toString(),creationBytes:(tx.data.length-2)/2};};
const document={schema:'wallet-guardian.recovery-testnet-run.v2',engineVersion:'AllowanceGuardianReactiveV2',status:'prepared',preparedAt:new Date().toISOString(),sourceChainId:11155111,reactiveChainId:5318007,owner,token,coldWallet:cold,profile,destination,plan,quota:2,eventBudget:3,...(process.env.RECOVERY_INSTANCE_ID?{personalInstanceId:process.env.RECOVERY_INSTANCE_ID}:{}),initial:{source,reactive,tokenBalance:BigInt(balance).toString(),selfAllowance:BigInt(selfAllowance).toString()},predicted:{engine:predictedEngine,guardian:predictedGuardian},deploymentEstimates:{engine:forecast(engineTx,engineGas,reactive),guardian:forecast(guardianTx,guardianGas,source)},builds:Object.fromEntries(Object.entries(allowanceRecoveryBuild).map(([name,b])=>[name,{maskedSha256:b.maskedSha256,runtimeLength:b.runtimeLength}])),transactions:[],note:'Prepared and simulated only; predicted addresses are not deployment evidence. Every actual transaction requires a wallet confirmation. Planned test trigger is a finite 2 CAMP approval to the same owner, followed by revocation. Guardian recovery is capped at 5 CAMP, not the entire token balance.'};
await writeFile(runUrl,JSON.stringify(document,null,2)+'\n');
console.log(JSON.stringify({status:document.status,preparedAt:document.preparedAt,predicted:document.predicted,deploymentEstimates:document.deploymentEstimates}));
