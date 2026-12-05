import { readLasnaRpc } from './reactive-reader.mjs';
const SYSTEM='0x8888888888888888888888888888888888888888';
export const DEFAULT_REACTION_GAS=150000;
export const MAX_REACTION_GAS=900000;
const DECIMAL=/^(0|[1-9]\d{0,77})$/;
const UINT256=(1n<<256n)-1n;
function unsigned(v){
  if(typeof v!=='string'||!DECIMAL.test(v)||BigInt(v)>UINT256)throw Error('Invalid unsigned integer');
  return BigInt(v);
}
function qty(v){
  if(typeof v!=='string'||!/^0x(?:0|[1-9a-f][0-9a-f]*)$/i.test(v)||v.length>66)throw Error('Invalid RPC quantity');
  return BigInt(v);
}
function word(v){
  if(typeof v!=='string'||!/^0x[0-9a-f]{64}$/i.test(v))throw Error('Invalid pricing parameter');
  return BigInt(v);
}
export function validateReactionGas(gas){
  if(!Number.isInteger(gas)||gas<1||gas>MAX_REACTION_GAS)throw Error('Choose an assumed react() gas amount from 1–900,000');
  return gas;
}
export async function readFeeQuote(block=null,request=readLasnaRpc){
  if(qty(await request('eth_chainId',[]))!==5318007n)throw Error('Unexpected Lasna chain ID');
  const head=block===null?qty(await request('eth_blockNumber',[])):unsigned(block);
  const at='0x'+head.toString(16);
  const pricing=selector=>request('eth_call',[{to:SYSTEM,data:selector},at]);
  const [header,price,coefficient,extra,maxCharge]=await Promise.all([
    request('eth_getBlockByNumber',[at,false]),request('eth_gasPrice',[]),
    pricing('0x2c16b16f'),pricing('0xe5563728'),pricing('0xe166e4f6')
  ]);
  if(!header||qty(header.number)!==head)throw Error('Pricing block identity mismatch');
  const base=qty(header.baseFeePerGas),suggested=qty(price);
  const coeff=word(coefficient);
  if(coeff===0n||base===0n&&suggested===0n)throw Error('No usable fee estimate at this block');
  return {block:head.toString(),baseFeeWei:base.toString(),suggestedGasPriceWei:suggested.toString(),
    priceWei:(base>suggested?base:suggested).toString(),coefficientPer1000:coeff.toString(),
    extraGas:word(extra).toString(),maxChargeGas:word(maxCharge).toString()};
}
export function estimateReactionFee(quote,assumedGas=DEFAULT_REACTION_GAS){
  validateReactionGas(assumedGas);
  const gas=BigInt(assumedGas)+unsigned(quote.extraGas);
  const numerator=unsigned(quote.priceWei)*unsigned(quote.coefficientPer1000)*gas;
  const fee=(numerator+999n)/1000n; // conservative integer rounding for planning
  if(fee===0n)throw Error('Fee quote cannot be used for a budget');
  return fee.toString();
}
export function estimateBudget(snapshot,quote,assumedGas=DEFAULT_REACTION_GAS){
  const fee=BigInt(estimateReactionFee(quote,assumedGas));
  const funds=unsigned(snapshot.balance)+unsigned(snapshot.reserves),debt=unsigned(snapshot.debt),remaining=unsigned(snapshot.remaining);
  const estimatedExecutions=debt>0n?0n:funds/fee;
  const quotaCoverage=snapshot.active?(estimatedExecutions<remaining?estimatedExecutions:remaining):0n;
  const shortfall=debt>0n?null:remaining*fee>funds?remaining*fee-funds:0n;
  return {feeWei:fee.toString(),visibleFundsWei:funds.toString(),estimatedExecutions:estimatedExecutions.toString(),
    estimatedQuotaCoverage:quotaCoverage.toString(),estimatedQuotaShortfallWei:shortfall?.toString()??null,
    debtBlocked:debt>0n,assumedGas,quoteBlock:quote.block};
}
export function assessObserverHealth(snapshot,quote=null,options={}){
  if(BigInt(snapshot.debt)>0n)return {code:'debt',text:'Debt blocks Reactive execution. Verify funding and settle outstanding debt.'};
  if(snapshot.cleanupPending)return {code:'cleanup-pending',text:'Observer is inactive and system subscription cleanup is pending. The owner can retry Pause; existing vault hold is unchanged.'};
  if(!snapshot.active||BigInt(snapshot.remaining)===0n)return {code:'stopped',text:'Observer is inactive or its observation quota is exhausted.'};
  if(BigInt(snapshot.balance)+BigInt(snapshot.reserves)===0n)return {code:'empty',text:'No visible execution funding.'};
  const budget=quote?estimateBudget(snapshot,quote,options.assumedGas??DEFAULT_REACTION_GAS):null;
  if(budget&&BigInt(budget.estimatedExecutions)<=BigInt(options.lowFundingExecutions??2))return {code:'funding-low',text:'Visible funding may cover only '+budget.estimatedExecutions+' estimated executions. Price and gas are assumptions.'};
  if(BigInt(snapshot.remaining)<=BigInt(options.lowQuota??2))return {code:'quota-low',text:'Only '+snapshot.remaining+' observation(s) remain.'};
  return {code:'ok',text:quote?'Active flag, no recorded debt, budget scenario available.':'Active flag and no recorded debt; fee quote unavailable.'};
}
