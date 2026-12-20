import {test} from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {PaastaAccount} from "../src/account.mjs";

test("gateway retry applies to usage reads only and respects a long Retry-After",async()=>{
  const answers=[
    [503,undefined],[200,undefined],[503,undefined],[503,"90"]
  ];
  const requests=[];
  const server=createServer((request,response)=>{
    requests.push(request.method);
    const [status,hint]=answers.shift()??[500,undefined];
    if(hint!==undefined)response.setHeader("Retry-After",hint);
    response.writeHead(status,{"Content-Type":status===200?"application/json":"text/plain"});
    response.end(status===200?'{"ok":true}':"private upstream detail");
  });
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  try{
    const account=new PaastaAccount("http://127.0.0.1:"+server.address().port);
    const credentials={token:"synthetic"};
    account.credentials=credentials;
    assert.deepEqual(await account.request("/api/coding/usage"),{ok:true});
    await assert.rejects(account.request("/api/paastacode/connection",{method:"POST",body:{dailyLimitToman:1}}),e=>e.status===503&&!e.message.includes("private upstream"));
    await assert.rejects(account.identity(),{status:503});
    assert.equal(account.credentials,credentials);
    assert.deepEqual(requests,["GET","GET","POST","GET"]);
    assert.equal(answers.length,0);
  }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
});
