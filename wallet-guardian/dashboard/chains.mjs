// Named presets. RPC chain ID is verified before any wallet-specific lookup.
export const NETWORKS = Object.freeze([
  { id:1, name:'Ethereum Mainnet', environment:'production', rpc:'https://ethereum-rpc.publicnode.com' },
  { id:42161, name:'Arbitrum One', environment:'production', rpc:'https://arbitrum-one-rpc.publicnode.com' },
  { id:8453, name:'Base', environment:'production', rpc:'https://base-rpc.publicnode.com' },
  { id:10, name:'OP Mainnet', environment:'production', rpc:'https://mainnet.optimism.io' },
  { id:56, name:'BNB Smart Chain', environment:'production', rpc:'https://bsc-dataseed.bnbchain.org' },
  { id:137, name:'Polygon PoS', environment:'production', rpc:'https://polygon-bor-rpc.publicnode.com' },
  { id:43114, name:'Avalanche C-Chain', environment:'production', rpc:'https://api.avax.network/ext/bc/C/rpc' },
  { id:11155111, name:'Ethereum Sepolia', environment:'development', rpc:'https://ethereum-sepolia-rpc.publicnode.com' },
  { id:421614, name:'Arbitrum Sepolia', environment:'development', rpc:'https://arbitrum-sepolia-rpc.publicnode.com' },
  { id:84532, name:'Base Sepolia', environment:'development', rpc:'https://base-sepolia-rpc.publicnode.com' },
  { id:11155420, name:'OP Sepolia', environment:'development', rpc:'https://optimism-sepolia-rpc.publicnode.com' },
  { id:97, name:'BNB Testnet', environment:'development', rpc:'https://bsc-testnet-rpc.publicnode.com' },
  { id:80002, name:'Polygon Amoy', environment:'development', rpc:'https://polygon-amoy-bor-rpc.publicnode.com' },
  { id:43113, name:'Avalanche Fuji', environment:'development', rpc:'https://avalanche-fuji-c-chain-rpc.publicnode.com' }
]);
export function networkById(id) { return NETWORKS.find(n => n.id === Number(id)); }
export function networksFor(environment) { return NETWORKS.filter(n => n.environment === environment); }

// These configured EVM networks use native ETH (mainnet or testnet), not just WETH tokens.
const NATIVE_ETH_CHAINS = new Set([1,42161,8453,10,11155111,421614,84532,11155420]);
export function supportsNativeEth(chainId) { return NATIVE_ETH_CHAINS.has(Number(chainId)); }
