import {test} from 'node:test';
import assert from 'node:assert/strict';
import {resolve} from 'node:path';
process.env.PAASTACODE_HOME=resolve('.artifacts/native-entry-'+process.pid);
const {startServer}=await import('../src/server.mjs');

test('native desktop exposes only the upstream entry and rejects custom online workspaces',async()=>{
  let upstreamRequests=0;
  const account={origin:'https://console.paasta.cloud',credentials:{token:'synthetic'},async request(){upstreamRequests++;throw new Error('No cloud request should be sent');}};
  const runtime={url:null,async stop(){}};
  const app=await startServer({account,runtime});
  try{
    const root=await fetch(app.url+'/');assert.equal(root.status,200);
    const html=await root.text();assert(html.includes('lang="en" dir="ltr"'));assert(html.includes('id="workbench"'));
    for(const route of ['/legacy.html','/desktop-cloud.js','/cloud-projects.js'])assert.equal((await fetch(app.url+route)).status,404,route);
    const cloud=await fetch(app.url+'/api/remote/workspaces',{headers:{Authorization:'Bearer '+app.capability}});
    assert.equal(cloud.status,404);assert.equal(upstreamRequests,0);
  }finally{await app.close();}
});
