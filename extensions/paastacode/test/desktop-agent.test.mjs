import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,rm} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {spawn} from "node:child_process";
import {createInterface} from "node:readline";
test("desktop MCP crosses the authenticated local queue once, without exposing workspace credentials",async t=>{
  const workspace=await mkdtemp(join(tmpdir(),"paasta-desktop-"));
  process.env.PAASTACODE_HOME=join(workspace,"state");
  const {startServer}=await import("../src/server.mjs");
  let currentCall="fixture-screenshot";
  const runtime={url:null,async start(){this.url="http://127.0.0.1:1"},async stop(){},async call(path){
    if(path==="/session/status")return {ses_Fixture:{type:"busy"}};
    if(path==="/session/ses_Fixture/message?limit=1")return [{
      info:{role:"assistant",sessionID:"ses_Fixture",id:"msg_Fixture",providerID:"paasta",modelID:"fixture"},
      parts:[{type:"tool",tool:"paasta_workspace_desktop",sessionID:"ses_Fixture",messageID:"msg_Fixture",callID:currentCall,
        state:{status:"running",input:{action:"screenshot"}}}],
    }];
    return [];
  }};
  const account={origin:"https://example.invalid",credentials:{token:"fixture",aiKey:"fixture"},async context(){
    return {account:{id:"local",tenantId:"tenant"},features:{},models:[{id:"fixture",input_modalities:["text","image"],supported_parameters:["tools"],input_toman_per_million:1,output_toman_per_million:1}]};
  }};
  const app=await startServer({workspace,account,runtime,daemon:true});
  t.after(async()=>{await app.close();await rm(workspace,{recursive:true,force:true});});
  const get=(path,body)=>fetch(app.url+"/api/"+path,{method:body?"POST":"GET",headers:{authorization:"Bearer "+app.capability,"content-type":"application/json"},body:body&&JSON.stringify(body)});
  await get("state");await get("sessions");
  assert.equal((await get("desk/ask",{action:"windows",target:""})).status,403);
  assert.deepEqual(await (await get("desk/next")).json(),{});
  assert(runtime.desktopBridge);
  const child=spawn(process.execPath,["bin/workspace-helpers.mjs","--workspace="+workspace],{env:{...process.env,...runtime.desktopBridge},windowsHide:true});
  t.after(()=>child.kill());
  const output=createInterface({input:child.stdout})[Symbol.asyncIterator]();
  async function ask(id,action,result,{afterCheck}={}){
    child.stdin.write(JSON.stringify({jsonrpc:"2.0",id,method:"tools/call",params:{name:"desktop",arguments:{action}}})+"\n");
    for(let n=0;n<40;n++){
      await new Promise(resolve=>setTimeout(resolve,50));
      const task=await (await get("desk/next")).json();
      if(!task.id)continue;
      assert.equal(task.action,action);
      assert.deepEqual(await (await get("desk/next")).json(),{});
      assert.equal((await get("desk/result",{id:task.id,check:true})).status,200);
      afterCheck?.();
      assert.equal((await get("desk/result",{id:task.id,result})).status,200);
      return JSON.parse((await output.next()).value).result;
    }
    assert.fail("desktop request not received");
  }
  assert.deepEqual(JSON.parse((await ask(1,"outline",{status:"done"})).content[0].text),{status:"done"});
  const image="abcd".repeat(9000);
  assert.deepEqual((await ask(2,"screenshot",{image})).content[1],{type:"image",mimeType:"image/jpeg",data:image});
  const rebound=await ask(5,"screenshot",{image},{afterCheck:()=>{currentCall="changed-call";}});
  assert.equal(rebound.content.length,1);assert.equal(JSON.parse(rebound.content[0].text).code,"screenshot-text-fallback");
  assert.doesNotMatch(rebound.content[0].text,/abcdabcd/);
  assert.equal((await ask(3,"html",{image})).isError,true);
  assert.match((await ask(4,"html",{html:"<p>Sample</p>"})).content[0].text,/<p>Sample/);
});
