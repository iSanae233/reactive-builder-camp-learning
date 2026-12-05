// Serve only the dashboard and its public demonstration evidence, never the workspace.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { NETWORKS } from '../dashboard/chains.mjs';

const root=new URL('../',import.meta.url);
const dashboardFiles=[
  'index.html','demo.html','style.css','app.mjs','workspace-nav.mjs','personal.mjs','model.mjs','chains.mjs',
  'chain-reader.mjs','observer-archive.mjs','account-history.mjs','observer-build.mjs',
  'observer-build-v2.mjs','observer-build-guarded.mjs','observer-creation.mjs','observer-deploy.mjs','allowance-recovery.mjs','allowance-recovery-build.mjs','recovery-workspace.mjs','recovery-ui.mjs','recovery-demo.mjs','observer-plan.mjs','fee-budget.mjs','protection-readiness.mjs','reactive-reader.mjs',
  'notifier-config.mjs','fixtures.mjs','tokens.mjs','address-list.mjs','address-import-worker.js',
  'vendor/xlsx.mini.min.js','live-fee-quote-verification.json','operational-ui-verification.json'
];
const publicEvidence=['deployment-v3.json','v4-verification.json','observer-deployment.json',
  'configurable-observer-deployment.json','recovery-testnet-run.json','recovery-testnet-run-v1.json','recovery-testnet-run-v2.json','notifier-dry-run-evidence.txt','NOTIFIER.md'];
const publicPaths=new Map([
  ['/dashboard/','dashboard/index.html'],
  ...dashboardFiles.map(name=>['/dashboard/'+name,'dashboard/'+name]),
  ...publicEvidence.map(name=>['/'+name,name])
]);
const contentTypes={html:'text/html',css:'text/css',mjs:'text/javascript',js:'text/javascript',
  json:'application/json',txt:'text/plain',md:'text/plain'};
const rpcOrigins=[...new Set([...NETWORKS.map(n=>new URL(n.rpc).origin),'https://lasna-rpc.rnk.dev'])];
const securityHeaders={
  'Cache-Control':'no-store',
  'X-Content-Type-Options':'nosniff',
  'Referrer-Policy':'no-referrer',
  'Cross-Origin-Resource-Policy':'same-origin',
  'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self' "+rpcOrigins.join(' ')+"; worker-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"
};

export function createDashboardServer(){
  return createServer(async(req,res)=>{
    for(const [name,value] of Object.entries(securityHeaders))res.setHeader(name,value);
    const port=req.socket.localPort;
    if(!['127.0.0.1:'+port,'localhost:'+port].includes(req.headers.host)){
      res.writeHead(400).end();return;
    }
    if(!['GET','HEAD'].includes(req.method)){res.writeHead(405,{Allow:'GET, HEAD'}).end();return;}
    const path=req.url.split('?')[0];
    if(path==='/'||path==='/dashboard'){res.writeHead(302,{Location:'/dashboard/'}).end();return;}
    const file=publicPaths.get(path);
    if(!file){res.writeHead(404).end();return;}
    try{
      const data=await readFile(new URL(file,root));
      const type=contentTypes[file.split('.').at(-1)];
      res.writeHead(200,{'Content-Type':type+'; charset=utf-8','Content-Length':data.length});
      res.end(req.method==='HEAD'?undefined:data);
    }catch{res.writeHead(404).end();}
  });
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  const raw=process.argv[2]??'8765';
  const port=Number(raw);
  if(!/^\d+$/.test(raw)||!Number.isInteger(port)||port<1024||port>65535)throw Error('Expected a port from 1024 to 65535');
  createDashboardServer().listen(port,'127.0.0.1',()=>console.log('Personal: http://127.0.0.1:'+port+'/dashboard/\nDemo: http://127.0.0.1:'+port+'/dashboard/demo.html'));
}
