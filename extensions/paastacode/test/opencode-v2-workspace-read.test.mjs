import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {mkdtemp,realpath,writeFile,rm,link} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {createOpenCodeV2ReadBroker,v2WorkspaceReadTool} from "../src/opencode-v2-workspace-read.mjs";

const hash=text=>createHash("sha256").update(text).digest("hex");
const sessionID="ses_fixtureWorkspaceRead";
const approvedText="start\nAPPROVED_FIXTURE\nEND_FIXTURE\n";
const key="paasta_"+"x".repeat(29);
const approved=(path,text,start=1,end=2)=>({path,sha256:hash(text),start,end});
test("owned V2 workspace read enforces exact approved path, range, digest and scope",async()=>{
  const workspace=await realpath(await mkdtemp(join(tmpdir(),"paasta-v2-read-test-")));
  const filename=join(workspace,"fixture.txt");
  try{
    await writeFile(filename,approvedText);
    await writeFile(join(workspace,"redact.txt"),"Credential "+key+"\n");
    await writeFile(join(workspace,".env"),"PRIVATE_FIXTURE_ENV");
    await writeFile(join(workspace,"marked.txt"),"-----BEGIN PRIVATE KEY-----\nPRIVATE_FIXTURE_KEY");
    await writeFile(join(workspace,"linked.txt"),"HARDLINK_FIXTURE");
    await link(join(workspace,"linked.txt"),join(workspace,"duplicate.txt"));
    let owned=true;
    const read=await createOpenCodeV2ReadBroker({workspace,sessionID,expires:Date.now()+10000,
      ownsWorkspace:(sid,path)=>owned&&sid===sessionID&&path===workspace,
      approved:[approved("fixture.txt",approvedText),approved("redact.txt","Credential "+key+"\n"),approved("marked.txt","-----BEGIN PRIVATE KEY-----\nPRIVATE_FIXTURE_KEY"),approved("linked.txt","HARDLINK_FIXTURE")]});
    const call=(path,start=1,end=1,ctx={sessionID})=>read.call(ctx,v2WorkspaceReadTool.name,{path,start,end});
    assert.deepEqual((await call("fixture.txt",2,2)).lines,[{line:2,text:"APPROVED_FIXTURE"}]);
    assert.match((await call("redact.txt")).lines[0].text,/REDACTED/);
    assert.ok(!(await call("redact.txt")).lines[0].text.includes(key));
    for(const [path,start,end,ctx] of [[".env"],["../fixture.txt"],["fixture.txt",1,3],["fixture.txt",1,1,{sessionID:"ses_foreign"}],["Fixture.txt"]])
      await assert.rejects(call(path,start,end,ctx),{code:"v2_workspace_read_not_approved"});
    for(const path of ["marked.txt","linked.txt"])
      await assert.rejects(call(path),{code:"v2_workspace_read_snapshot_unavailable"});
    await writeFile(filename,"CHANGED_FIXTURE");
    await assert.rejects(call("fixture.txt"),{code:"v2_workspace_read_snapshot_unavailable"});
    owned=false;
    await assert.rejects(call("redact.txt"),{code:"v2_workspace_read_not_approved"});
    read.close();
    owned=true;
    await assert.rejects(call("redact.txt"),{code:"v2_workspace_read_not_approved"});
  }finally{await rm(workspace,{recursive:true,force:true});}
});

import {startOpenCodeV2WorkspaceToolBroker,acceptsOpenCodeV2WorkspaceWireTools,openCodeV2WorkspaceToolTokenEnv,openCodeV2WorkspaceToolName} from "../src/opencode-v2-workspace-tools.mjs";
const binary=process.env.PAASTA_OPENCODE_V2_LAB_BINARY;
test("official V2 invokes only the approved synthetic read broker and consumes its result",{skip:!binary,timeout:45000},async()=>{
  const [{createServer},{once},{withOpenCodeV2Lab}]=await Promise.all([
    import("node:http"),import("node:events"),import("../src/opencode-v2-lab.mjs"),
  ]);
  let endpointBroker,lease,ownedSession,modelCalls=0,observedToolResult=false;
  const nativeName=openCodeV2WorkspaceToolName;
  const workspace=await realpath(await mkdtemp(join(tmpdir(),"paasta-v2-read-native-")));
  const token="paasta-v2-loopback-fixture";
  const mock=createServer(async(req,res)=>{
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    let json;try{json=JSON.parse(Buffer.concat(chunks).toString());}catch{}
    if(!json||req.method!=="POST"||req.headers.authorization!=="Bearer "+token){res.writeHead(401).end();return;}
    if(req.url!=="/chat/completions"||json.model!=="fixture"||req.headers["x-opencode-session-id"]!==ownedSession){
      res.writeHead(400,{"content-type":"application/json"}).end('{"error":"unexpected fixture call"}');return;
    }
    modelCalls++;
    if(!acceptsOpenCodeV2WorkspaceWireTools(req.url,json.tools)){
      res.writeHead(400,{"content-type":"application/json"}).end('{"error":"tool list not exact"}');return;
    }
    const result=json.messages?.find(x=>x.role==="tool");
    const payload={path:"fixture.txt",start:2,end:2};
    const call={index:0,id:"call_fixture",type:"function",function:{name:nativeName,arguments:JSON.stringify(payload)}};
    const reported=lease?.result();
    observedToolResult=!!result&&!!reported&&lease.acceptsResult(payload,reported.result)&&result.content===reported.result;
    res.writeHead(200,{"content-type":"text/event-stream"});
    const frame=(delta,reason=null)=>"data: "+JSON.stringify({id:"chatcmpl-fixture",object:"chat.completion.chunk",created:1,model:"fixture",choices:[{index:0,delta,finish_reason:reason}]})+"\n\n";
    if(!result)res.end(frame({role:"assistant",tool_calls:[call]})+frame({},"tool_calls")+"data: [DONE]\n\n");
    else res.end(frame({role:"assistant",content:"Fixture read complete"})+frame({},"stop")+"data: [DONE]\n\n");
  });
  mock.listen(0,"127.0.0.1");await once(mock,"listening");
  try{
    await writeFile(join(workspace,"fixture.txt"),approvedText);
    const origin="http://127.0.0.1:"+mock.address().port;
    endpointBroker=await startOpenCodeV2WorkspaceToolBroker({workspace,ownsWorkspace:(sid,path)=>sid===ownedSession&&path===workspace});
    const {configFragment,engineEnv}=endpointBroker;
    const {permissions}=configFragment;
    const config={model:"paasta/fixture",share:"disabled",permissions,
      agents:{build:{system:"Use only the approved synthetic workspace file read.",permissions}},
      providers:{paasta:{package:"@opencode/ai/providers/openai-compatible",env:["PAASTA_OPENCODE_V2_RELAY_TOKEN"],
        settings:{baseURL:origin,apiKey:"{env:PAASTA_OPENCODE_V2_RELAY_TOKEN}"},models:{fixture:{capabilities:{tools:true,input:["text"],output:["text"]},limit:{context:32000,output:4096}}}}},
      mcp:configFragment.mcp,
      policies:[
        {action:"provider.use",resource:"*",effect:"deny"},{action:"provider.use",resource:"paasta",effect:"allow"},
        ...configFragment.policies,
        ...["plugin.use","skill.use","integration.connect"].map(action=>({action,resource:"*",effect:"deny"})),
      ]};
    await withOpenCodeV2Lab(binary,async({request})=>{
      let ready=false;
      for(let n=0;n<40&&!ready;n++){
        const [models,mcp]=await Promise.all([request("/api/model"),request("/api/mcp")]);
        ready=models.data?.data?.length===1&&models.data.data[0]?.providerID==="paasta"&&
          mcp.data?.data?.some(x=>x.name==="paasta_scope"&&x.status?.status==="connected");
        if(!ready)await new Promise(r=>setTimeout(r,150));
      }
      assert.equal(ready,true,"only the synthetic provider and MCP should be active");
      const created=await request("/api/session",{method:"POST",body:{title:"Synthetic scoped read"}});
      ownedSession=created.data?.data?.id;
      lease=await endpointBroker.begin({sessionID:ownedSession,expires:Date.now()+15000,
        approved:[approved("fixture.txt",approvedText)]});
      await assert.rejects(endpointBroker.begin({sessionID:ownedSession,expires:Date.now()+15000,approved:[approved("fixture.txt",approvedText)]}),{code:"v2_workspace_tool_scope_busy"});
      const path="/api/session/"+ownedSession;
      assert.equal((await request(path+"/prompt",{method:"POST",body:{text:"Read line 2 from the approved fixture.",resume:true}})).status,200);
      let complete=false;
      for(let n=0;n<50&&!complete;n++){
        const msgs=await request(path+"/message");
        complete=JSON.stringify(msgs.data).includes("Fixture read complete");
        if(!complete)await new Promise(r=>setTimeout(r,150));
      }
      assert.equal(complete,true,"read fixture completion missing; model calls="+modelCalls);
      assert.equal(modelCalls,2);
      assert.deepEqual(lease.result()?.args,{path:"fixture.txt",start:2,end:2});
      assert.equal(observedToolResult,true);
      const rpcURL=configFragment.mcp.servers.paasta_scope.url;
      const second=await fetch(rpcURL,{method:"POST",
        headers:{Authorization:"Bearer "+engineEnv[openCodeV2WorkspaceToolTokenEnv],"Content-Type":"application/json"},
        body:JSON.stringify({jsonrpc:"2.0",id:9,method:"tools/call",params:{
          name:v2WorkspaceReadTool.name,arguments:{path:"fixture.txt",start:1,end:1},
        }}),
      });
      assert.deepEqual(JSON.parse((await second.json()).result.content[0].text),{code:"workspace-action-skipped"},"one dispatch may execute only one scoped read");
      assert.deepEqual(lease.result()?.args,{path:"fixture.txt",start:2,end:2});
      lease.end();
      assert.equal(lease.result(),null);
    },{config,fixtureWorkspaceToken:engineEnv[openCodeV2WorkspaceToolTokenEnv]});
  }finally{lease?.end();await endpointBroker?.close();mock.closeAllConnections();await new Promise(r=>mock.close(r));await rm(workspace,{recursive:true,force:true});}
});
