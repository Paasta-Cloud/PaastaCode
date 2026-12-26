import {test} from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {createServer} from 'node:http';
process.env.PAASTACODE_HOME=resolve('.artifacts/native-entry-'+process.pid);
const {startServer}=await import('../src/server.mjs');

test('native desktop exposes only the upstream entry and rejects custom online workspaces',async()=>{
  let upstreamRequests=0;
  const account={origin:'https://console.paasta.cloud',credentials:{token:'synthetic'},async request(){upstreamRequests++;throw new Error('No cloud request should be sent');}};
  const runtime={url:null,async stop(){}};
  const app=await startServer({account,runtime});
  try{
    const root=await fetch(app.url+'/');assert.equal(root.status,200);
    const html=await root.text();assert(html.includes('lang="fa" dir="rtl"'));assert(html.includes('id="workbench"'));
    for(const route of ['/legacy.html','/desktop-cloud.js','/cloud-projects.js'])assert.equal((await fetch(app.url+route)).status,404,route);
    const cloud=await fetch(app.url+'/api/remote/workspaces',{headers:{Authorization:'Bearer '+app.capability}});
    assert.equal(cloud.status,404);assert.equal(upstreamRequests,0);
  }finally{await app.close();}
});

test('the signed-out workbench filters fallback models from the engine',async()=>{
  const location={directory:process.cwd()};
  const engine=createServer((_,response)=>{
    response.setHeader('Content-Type','application/json');
    response.end(JSON.stringify({location,data:[{providerID:'opencode',id:'public-fallback'}]}));
  });
  await new Promise(resolve=>engine.listen(0,'127.0.0.1',resolve));
  const runtime={password:'synthetic',async start(){this.url='http://127.0.0.1:'+engine.address().port;},async stop(){this.url=null;}};
  const app=await startServer({runtime,account:{credentials:null}});
  try{
    const response=await fetch(app.url+'/api/workbench',{headers:{Authorization:'Bearer '+app.capability}});
    assert.equal(response.status,200);
    const {url}=await response.json();
    const catalog=await fetch(new URL('api/model',url));
    assert.equal(catalog.status,200);
    assert.deepEqual(await catalog.json(),{location,data:[]});
  }finally{
    await app.close();
    await new Promise(resolve=>engine.close(resolve));
  }
});
