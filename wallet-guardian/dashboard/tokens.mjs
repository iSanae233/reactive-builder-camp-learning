// Presets are chain-specific and read-only. Sources and on-chain metadata checks are recorded in README.
const weth = {
  1:'0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2',
  42161:'0x82aF49447D8a07e3bd95BD0d56f35241523fBab1',
  8453:'0x4200000000000000000000000000000000000006',
  10:'0x4200000000000000000000000000000000000006',
  11155111:'0xfFf9976782d46CC05630D1f6eBAb18b2324d6B14',
  421614:'0x980B62Da83eFf3D4576C647993b0c1D7faf17c73',
  84532:'0x4200000000000000000000000000000000000006',
  11155420:'0x4200000000000000000000000000000000000006'
};
const usdc = {
  1:'0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48',
  42161:'0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
  8453:'0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913',
  10:'0x0b2C639c533813f4Aa9D7837CAf62653d097Ff85',
  137:'0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359',
  43114:'0xB97EF9Ef8734C71904D8002F8b6Bc66Dd9c48a6E',
  11155111:'0x1c7D4B196Cb0C7B01d743Fbc6116a902379C7238',
  421614:'0x75faf114eafb1BDbe2F0316DF893fd58CE46AA4d',
  84532:'0x036CbD53842c5426634e7929541eC2318f3dCF7e',
  11155420:'0x5fd84259d66Cd46123540766Be93DFE6D43130D7',
  80002:'0x41E94Eb019C0762f9Bfcf9Fb1E58725BfB0e7582',
  43113:'0x5425890298aed601595a70AB815c96711a31Bc65'
};
const usdt = {
  1:'0xdac17f958d2ee523a2206206994597c13d831ec7',
  43114:'0x9702230a8ea53601f5cd2dc00fdbc13d4df4a8c7'
};
const entry = (symbol,name,address,decimals) => ({symbol,name,address:address.toLowerCase(),decimals});
export function tokensFor(chainId) {
  const id = Number(chainId);
  const list = [];
  if(weth[id]) list.push(entry('WETH','Wrapped Ether',weth[id],18));
  if(id===1) list.push(entry('WBTC','Wrapped Bitcoin','0x2260fac5e5542a773aa44fbcfedf7c193bc2c599',8));
  if(id===56) list.push(entry('WBNB','Wrapped BNB','0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c',18));
  if(id===43114) list.push(entry('WAVAX','Wrapped AVAX','0xB31f66AA3C1e785363F0875A1B74E27b85FD66c7',18));
  if(usdc[id]) list.push(entry('USDC','USD Coin',usdc[id],6));
  if(usdt[id]) list.push(entry('USDT','Tether USD',usdt[id],6));
  if(id===1) list.push(entry('DAI','Dai','0x6b175474e89094c44da98b954eedeac495271d0f',18));
  if(id===11155111) list.push(entry('CAMP','Builder Camp test token','0x4d770c64d73fc6c9d2b3615b7bdc6e3d03e28759',18));
  return list;
}
export function tokenByAddress(chainId,address) {
  return tokensFor(chainId).find(t=>t.address===String(address).toLowerCase());
}
