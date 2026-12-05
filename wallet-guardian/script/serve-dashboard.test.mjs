import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createDashboardServer } from './serve-dashboard.mjs';

test('dashboard serves designated public resources only, with appropriate headers',async()=>{
  const server=createDashboardServer().listen(0,'127.0.0.1');
  await once(server,'listening');
  const base='http://127.0.0.1:'+server.address().port;
  try{
    for(const path of ['/dashboard/','/dashboard/demo.html','/dashboard/app.mjs','/dashboard/workspace-nav.mjs','/dashboard/vendor/xlsx.mini.min.js','/configurable-observer-deployment.json','/NOTIFIER.md']){
      const response=await fetch(base+path);
      assert.equal(response.status,200,path);
      assert.equal(response.headers.get('cache-control'),'no-store');
      assert.equal(response.headers.get('x-content-type-options'),'nosniff');
      assert.match(response.headers.get('content-security-policy'),/connect-src .*https:\/\/lasna-rpc\.rnk\.dev/);
      await response.arrayBuffer();
    }
    for(const path of ['/notifier/','/notifier/storage.mjs','/dashboard/vendor/','/README.md','/script/serve-dashboard.mjs','/dashboard/personal.test.mjs']){
      assert.equal((await fetch(base+path)).status,404,path);
    }
    assert.equal((await fetch(base+'/dashboard/',{method:'HEAD'})).status,200);
    assert.equal((await fetch(base+'/dashboard/',{method:'POST'})).status,405);
    assert.equal((await fetch(base+'/',{redirect:'manual'})).headers.get('location'),'/dashboard/');
  }finally{server.close();await once(server,'close');}
});
