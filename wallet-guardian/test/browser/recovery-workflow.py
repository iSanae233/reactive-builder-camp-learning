import argparse
import json
import subprocess
from urllib.parse import urlparse
from pathlib import Path
from playwright.sync_api import sync_playwright
parser=argparse.ArgumentParser(description="Isolated Protection workflow regression; all wallets and RPCs are synthetic")
parser.add_argument('--budget-v2',action='store_true',help='Exercise new dual-budget engine instead of legacy compatibility')
parser.add_argument('--base-url',default='http://127.0.0.1:8765')
parser.add_argument('--browser-path',default=None,help='Optional Chrome executable; otherwise uses Playwright Chromium')
parser.add_argument('--output-dir',default='/tmp/wallet-guardian-browser-evidence')
args=parser.parse_args()
url=urlparse(args.base_url)
if url.scheme!='http' or url.hostname not in ['127.0.0.1','localhost'] or url.username or url.password:
 parser.error('Use a local dashboard URL without credentials')
root=Path(__file__).resolve().parents[2]
output=Path(args.output_dir);output.mkdir(parents=True,exist_ok=True)
F=json.loads(subprocess.check_output(['node',str(root/'script/recovery-browser-fixture.mjs')],text=True,cwd=root))
profile=F['state']['profiles'][0]
def a(n):return '0x'+format(n,'040x')
def w(n):return '0x'+format(int(n,16) if isinstance(n,str) and n.startswith('0x') else int(n),'064x')
def encode_config(plan):
 c=plan['config'];arr=lambda v:format(len(v),'064x')+''.join(x[2:].rjust(64,'0') for x in v)
 r,s=arr(c['knownRecipients']),arr(c['trustedSpenders'])
 fields=[int(c['token'],16),int(c['watched'],16),int(c['coldWallet'],16),int(c['transferLimit']),int(c['approvalLimit']),int(c['maxRecovery']),int(c['expiresAt']),int(c['strictSpender']),320,320+len(r)//2]
 return w(32)+''.join(format(n,'064x') for n in fields)+r+s
class RPC:
 def __init__(self):self.plans={};self.engines={};self.guardians={};self.calls=[];self.outage={'source':False,'engine':False};self.receipts={};self.owner_balance=20000000;self.cold_balance=0;self.logs=[]
 def pair(self,engine,guardian,plan):
  self.plans[engine]=plan;self.plans[guardian]=plan
  self.engines[engine]={'guardian':a(0),'active':False,'remaining':0}
  self.guardians[guardian]={'engine':engine,'allowance':0,'armed':False,'activated':False,'cancelled':False,'recovered':False,'protected':0}
 def route(self,source,route):
  if route.request.method=='OPTIONS':route.fulfill(status=204,headers={'access-control-allow-origin':'*','access-control-allow-methods':'POST','access-control-allow-headers':'content-type'});return
  body=route.request.post_data_json;method,params=body['method'],body.get('params',[]);kind='source' if source else 'engine';self.calls.append((kind,method,params))
  if self.outage[kind]:route.fulfill(status=503,body='Simulated RPC outage',headers={'access-control-allow-origin':'*'});return
  build=F['builds']['AllowanceGuardian' if source else ('AllowanceGuardianReactiveV2' if args.budget_v2 else 'AllowanceGuardianReactive')]
  if method=='eth_chainId':result='0xaa36a7' if source else '0x512577'
  elif method=='eth_blockNumber':result='0x200'
  elif method=='eth_getCode':result=F['code']['AllowanceGuardian' if source else ('AllowanceGuardianReactiveV2' if args.budget_v2 else 'AllowanceGuardianReactive')]
  elif method=='eth_getBalance':result='0x2386f26fc10000'
  elif method=='eth_getTransactionReceipt':result=self.receipts.get(params[0])
  elif method=='eth_getLogs':result=[l for l in self.logs if l['address']==params[0]['address']]
  elif method=='eth_call':
   call=params[0];target=call['to'];data=call['data'];selector=data[2:10]
   if data.startswith('0x9b6c56ec') or data.startswith('0xd66bd524'):result=w(0)
   elif target==a(2):
    if data.startswith('0xdd62ed3e'):result=w(self.guardians.get('0x'+data[-40:],{}).get('allowance',0))
    elif data.startswith('0x70a08231'):result=w(self.owner_balance if data.endswith(a(1)[2:]) else self.cold_balance)
    else:raise AssertionError('Unexpected token call '+data)
   else:
    getter=next((k for k,v in build['selectors'].items() if v==selector),None);plan=self.plans[target]
    if getter=='configuration()':result=encode_config(plan)
    else:
     state=self.guardians[target] if source else self.engines[target]
     values={'policyHash()':999,'configurationHash()':999,'owner()':a(1),'guardian()':state.get('guardian',a(0)),'active()':int(state.get('active',False)),'remaining()':state.get('remaining',0),'eventsRemaining()':100,'cleanupPending()':0,'token()':a(2),'coldWallet()':a(3),'_SERVICE_PROVIDER()':'0xaa14d9cd0f788ca23d11805986c1d8bd035d23b4' if source else '0x8888888888888888888888888888888888888888','_CALLBACK_SENDER()':state.get('engine',a(0)),'armed()':int(state.get('armed',False)),'activated()':int(state.get('activated',False)),'cancelled()':int(state.get('cancelled',False)),'recovered()':int(state.get('recovered',False)),'armedAtBlock()':480,'protectedAmount()':state.get('protected',0),'maxRecovery()':plan['config']['maxRecovery'],'expiresAt()':plan['config']['expiresAt']}
     if getter not in values:raise AssertionError('Unexpected getter '+str(getter))
     result=w(values[getter])
  else:raise AssertionError('Unexpected RPC '+method)
  route.fulfill(status=200,headers={'access-control-allow-origin':'*','content-type':'application/json'},body=json.dumps({'jsonrpc':'2.0','id':body['id'],'result':result}))
rpc=RPC()
script='''({state,owner})=>{localStorage.setItem('wallet-guardian.personal.development.v1',JSON.stringify(state));localStorage.setItem('wallet-guardian.environment.v1','development');window.mockTxs=[];window.mockChain='0x512577';window.okxwallet={request:async({method,params})=>{if(method==='eth_chainId')return window.mockChain;if(method==='eth_requestAccounts'||method==='eth_accounts')return [owner];if(method==='wallet_switchEthereumChain'){window.mockChain=params[0].chainId;return null;}if(method==='eth_estimateGas')return '0x200000';if(method==='eth_sendTransaction'){window.mockTxs.push(params[0]);return '0x'+BigInt(window.mockTxs.length).toString(16).padStart(64,'0');}throw Error('Unexpected wallet request '+method);}};}'''
with sync_playwright() as pw:
 browser=pw.chromium.launch(executable_path=args.browser_path,headless=True,args=['--no-first-run'])
 context=browser.new_context(viewport={'width':1440,'height':1050});context.add_init_script('('+script+')('+json.dumps({'state':F['state'],'owner':a(1)})+')')
 context.route('https://lasna-rpc.rnk.dev/**',lambda r:rpc.route(False,r));context.route('https://ethereum-sepolia-rpc.publicnode.com/**',lambda r:rpc.route(True,r))
 page=context.new_page();page.set_default_timeout(12000);errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 def ready():page.wait_for_function("() => !document.querySelector('#allowance-review').disabled")
 def journal():return page.evaluate("p=>JSON.parse(localStorage.getItem('wallet-guardian.recovery-journal.development.v2:'+p))",profile['id'])
 def selected_record():j=journal();return next(r for r in j['instances'] if r['id']==j['selectedId'])
 def select_record(id):page.locator('#recovery-instance-select').select_option(id);ready()
 def action(name):page.locator('[data-recovery-action="'+name+'"]' if name in ['disarm','revoke','pause'] else '#recovery-steps [data-action="'+name+'"]').click();ready()
 def review():
  page.locator('#recovery-switch-network').click();ready();page.locator('#allowance-review').click();page.wait_for_function("() => !document.querySelector('#allowance-submit').disabled")
 def submit_receipt(name,target,newcontract=None,effect=lambda:None,reload=False):
  before=page.evaluate('window.mockTxs.length');page.locator('#allowance-submit').click();page.wait_for_function('n=>window.mockTxs.length===n+1',arg=before);page.wait_for_function("() => !document.querySelector('#allowance-receipt').disabled")
  tx=page.evaluate('window.mockTxs.at(-1)');chain=int(tx['chainId'],16);assert chain in [11155111,5318007]
  digest=w(before+1);rpc.receipts[digest]={'status':'0x1','transactionHash':digest,'from':a(1),'to':target,'contractAddress':newcontract,'blockNumber':'0x200'}
  effect()
  if reload:
   page.reload();page.wait_for_load_state('networkidle');page.wait_for_function("() => !document.querySelector('#allowance-receipt').disabled");assert page.evaluate('window.mockTxs.length')==0
   # The wallet mock restarts on reload; keep globally unique synthetic references.
   page.evaluate('n=>window.mockTxs=Array(n).fill(null)',before+1)
  page.locator('#allowance-receipt').click();page.wait_for_function("() => document.querySelector('#allowance-receipt').disabled && !document.querySelector('#allowance-review').disabled")
  return tx
 def deploy_pair(engine,guardian,plan,reload=False):
  rpc.pair(engine,guardian,plan)
  for name in ['deploy-engine','deploy-guardian','bind','approve','arm','start']:
   print('Checking',name,flush=True)
   page.wait_for_function('name=>document.querySelector("#allowance-action-form").elements.action.value===name',arg=name)
   before=page.evaluate('window.mockTxs.length');review();assert page.evaluate('window.mockTxs.length')==before
   if name=='deploy-engine':submit_receipt(name,None,engine,reload=reload)
   elif name=='deploy-guardian':
    assert page.locator('#allowance-action-form [name=funding]').input_value()=='0.02';submit_receipt(name,None,guardian)
   elif name=='bind':submit_receipt(name,engine,effect=lambda:rpc.engines[engine].update(guardian=guardian))
   elif name=='approve':
    tx=submit_receipt(name,a(2),effect=lambda:rpc.guardians[guardian].update(allowance=int(plan['config']['maxRecovery'])))
    assert int(tx['data'][-64:],16)==int(plan['config']['maxRecovery'])
   elif name=='arm':submit_receipt(name,guardian,effect=lambda:rpc.guardians[guardian].update(armed=True,activated=True))
   else:submit_receipt(name,engine,effect=lambda:rpc.engines[engine].update(active=True,remaining=5))
 page.goto(args.base_url.rstrip('/')+'/dashboard/#protection');page.wait_for_load_state('networkidle');page.locator('#allowance-recovery-panel').wait_for(state='visible')
 page.locator('#allowance-policy-form [name=maxAmount]').fill('5');page.locator('#allowance-policy-form button').click();old=selected_record();deploy_pair(a(4),a(5),old['plan'],reload=True)
 page.wait_for_function("() => document.querySelector('#recovery-health').dataset.state==='running'")
 page.locator('#allowance-recovery-panel').evaluate('(el)=>el.scrollIntoView({block:"start"})');page.screenshot(path=str(output/'recovery-workflow-desktop.png'))
 tab=context.new_page();tab.goto(args.base_url.rstrip('/')+'/dashboard/#protection');tab.wait_for_load_state('networkidle');tab.wait_for_function("() => document.querySelector('#recovery-health').dataset.state==='running'");assert tab.locator('#recovery-instance-select option').count()==1;tab.close()
 page.locator('#recovery-draft summary').click();page.locator('#allowance-policy-form [name=maxAmount]').fill('6');page.locator('#allowance-policy-form button').click();new=selected_record();assert len(journal()['instances'])==2
 action('approve');page.locator('#allowance-review').click();ready();assert 'Close and revoke' in page.locator('#automatic-recovery-status').inner_text();assert page.evaluate('window.mockTxs.length')==6
 select_record(old['id']);rpc.outage['engine']=True;page.locator('#recovery-refresh').click();page.wait_for_function("() => document.querySelector('#recovery-health').dataset.state==='unknown'")
 action('disarm');calls=len([c for c in rpc.calls if c[0]=='engine']);review();assert len([c for c in rpc.calls if c[0]=='engine'])==calls
 submit_receipt('disarm',a(5),effect=lambda:rpc.guardians[a(5)].update(cancelled=True,armed=False));page.wait_for_function("() => document.querySelector('#recovery-health').dataset.state==='disabled'")
 action('revoke');review();submit_receipt('revoke',a(2),effect=lambda:rpc.guardians[a(5)].update(allowance=0))
 rpc.outage['engine']=False;rpc.outage['source']=True;action('pause');calls=len([c for c in rpc.calls if c[0]=='source']);review();assert len([c for c in rpc.calls if c[0]=='source'])==calls
 submit_receipt('pause',a(4),effect=lambda:rpc.engines[a(4)].update(active=False,remaining=0));rpc.outage['source']=False
 select_record(new['id']);deploy_pair(a(6),a(7),new['plan']);page.wait_for_function("() => document.querySelector('#recovery-health').dataset.state==='running'")
 if args.budget_v2:
  assert 'Total valid events remaining: 100' in page.locator('#recovery-health').inner_text()
  selector=F['builds']['AllowanceGuardianReactiveV2']['selectors']['startWithBudget(uint256,uint256)']
  assert any(tx and tx['data'].startswith('0x'+selector) for tx in page.evaluate('window.mockTxs'))
 # Integrated Dev Testing uses the same review/send/receipt workflow.
 page.get_by_role('button',name='Prepare test approval',exact=True).click();review()
 assert 'may trigger automatic recovery' in page.locator('#allowance-review-summary').inner_text()
 page.locator('#recovery-policy-details > summary').click()
 assert 'unlimited or above' in page.locator('#allowance-policy-summary').inner_text()
 submit_receipt('test-approval',a(2))
 page.get_by_role('button',name='Clear test self-allowance',exact=True).click();review();submit_receipt('revoke-test',a(2))
 # A simulated authenticated callback result is a distinct state from a request.
 rpc.guardians[a(7)].update(armed=False,recovered=True,protected=6000000,allowance=0);rpc.owner_balance=14000000;rpc.cold_balance=6000000
 result_topic='0xd8cb20cc055f4e1489c56ee357ccfc65e6ae28a7241c21ca3d0308f2d3eff24f';rpc.logs=[{'removed':False,'address':a(7),'topics':[result_topic,w(42)],'data':'0x'+''.join(w(x)[2:] for x in [1,6000000,96,0]),'transactionHash':w(90),'blockHash':w(91),'blockNumber':'0x1e0','logIndex':'0x1'}]
 page.locator('#recovery-refresh').click();page.wait_for_function("() => document.querySelector('#recovery-health').dataset.state==='completed'");page.wait_for_function("() => document.querySelector('#recovery-events').textContent.includes('Recovered 6 DEMO')")
 page.locator('#allowance-recovery-panel').evaluate('(el)=>el.scrollIntoView({block:"start"})');page.screenshot(path=str(output/'recovery-workflow-completed.png'))
 page.set_viewport_size({'width':390,'height':844});assert page.evaluate('document.documentElement.scrollWidth <= innerWidth');page.locator('#allowance-recovery-panel').evaluate('(el)=>el.scrollIntoView({block:"start"})');page.screenshot(path=str(output/'recovery-workflow-mobile.png'))
 # Simulate quota exhaustion after the wallet returns a transaction hash.
 page.set_viewport_size({'width':1440,'height':1050});action('pause');review()
 page.evaluate('''()=>{const request=window.okxwallet.request;window.okxwallet.request=async payload=>{const result=await request(payload);if(payload.method==='eth_sendTransaction'){const save=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k.startsWith('wallet-guardian.recovery-journal.'))throw new DOMException('Simulated quota exhaustion','QuotaExceededError');return save.call(this,k,v);};}return result;};}''')
 submit_receipt('pause',a(6),effect=lambda:rpc.engines[a(6)].update(active=False,remaining=0),reload=True)
 assert page.evaluate('p=>sessionStorage.getItem("wallet-guardian.recovery-unsaved.v1:"+p)',profile['id']) is None
 assert not errors,errors
 result={'mode':'isolated Chrome; synthetic wallets and mocked RPC only','engineVariant':'V2 dual budgets' if args.budget_v2 else 'V1 legacy','setupTransactions':12,'cleanupTransactions':4,'checks':['six-step setup','pending receipt after reload without resending','finite approval','durable history in a new tab','replacement blocked until old Guardian disabled and allowance zero','Sepolia emergency controls during Lasna outage','Lasna pause during Sepolia outage','replacement setup after cleanup','actual-result display distinct from request','mobile 390px without horizontal overflow','storage failure after hash preserves pending receipt through reload','integrated bounded test approval and cleanup','plain-language immutable policy examples'],'pageErrors':errors,'liveTransactions':False}
 (output/'recovery-workflow-verification.json').write_text(json.dumps(result,indent=2));print(json.dumps(result));browser.close()
