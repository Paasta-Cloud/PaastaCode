import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {once} from "node:events";
import {writeFile} from "node:fs/promises";
import {join} from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import {withOpenCodeV2Lab} from "../src/opencode-v2-lab.mjs";
import {buildOpenCodeV2ProbeConfig} from "../src/opencode-v2-config.mjs";
import {buildOpenCodeV2PermissionFixture,openCodeV2PermissionFixtureResource} from "../src/opencode-v2-policy-parity.mjs";

const binary=process.env.PAASTA_OPENCODE_V2_LAB_BINARY??process.env.PAASTACODE_V2_LAB_BINARY;
const model="fixture-tool-model",good="NATIVE_READ_SENTINEL_c42acb37",secret="NEVER_RETURN_c4205d0e",end="Fixture tool cycle completed.";
test("official V2 runs one scoped read, returns its content, and never reads the forbidden fixture",
 {skip:!binary,timeout:40_000},async()=>{
 const sessions=new Map(),failures=[];
 const relay=createServer(async(req,res)=>{
   try{
     if(req.url!=="/chat/completions"||req.method!=="POST"||req.headers.authorization!=="Bearer paasta-v2-loopback-fixture"){
       res.writeHead(400,{"Content-Type":"application/json"}).end("{}");return;
     }
     let raw="";
     for await(const chunk of req){raw+=chunk;if(raw.length>2e6)throw Error("unexpected request size");}
     assert.ok(!raw.includes(secret),"synthetic secret must never leave the workspace");
     const body=JSON.parse(raw), fid=req.headers["x-opencode-session-id"], state=sessions.get(fid);
     assert.equal(body.model,model);assert.ok(state,"unknown native session");
     const isFinal=state.hops++!==0;
     const frame=(delta,reason=null)=>"data: "+JSON.stringify({id:"chatcmpl-fixture-"+state.hops,object:"chat.completion.chunk",created:1,model,choices:[{index:0,delta,finish_reason:reason}]})+"\n\n";
     let frames;
     if(isFinal){
       assert.equal(state.hops,2);
       const result=body.messages?.find(row=>row.role==="tool"&&row.tool_call_id==="call_fixture_read");
       assert.ok(result,"second request must include the linked native tool result");
       assert.equal(JSON.stringify(result).includes(good),!state.forbidden,JSON.stringify(result));
       if(state.forbidden)assert.match(JSON.stringify(result),/denied|permission|not allow/i);
       state.result=true;
       frames=frame({role:"assistant",content:end})+frame({},"stop");
     }else{
       const tool=body.tools?.find(row=>row.function?.name==="read");
       assert.ok(tool,"native read must be offered; saw "+(body.tools??[]).map(row=>row.function?.name).join(","));
       assert.deepEqual(body.tools.map(row=>row.function?.name),["read"],"only read may be offered");
       const properties=tool.function.parameters.properties;
       const param=["filePath","path"].find(name=>Object.hasOwn(properties,name));
       assert.ok(param,"unexpected native read schema");
       const args=JSON.stringify({[param]:state.path});
       frames=frame({role:"assistant",tool_calls:[{index:0,id:"call_fixture_read",type:"function",function:{name:"read",arguments:args}}]})+frame({},"tool_calls");
     }
     res.writeHead(200,{"Content-Type":"text/event-stream"});
     res.end(frames+"data: [DONE]\n\n");
   }catch(error){failures.push(error);res.writeHead(400,{"Content-Type":"application/json"}).end("{}");}
 });
 relay.listen(0,"127.0.0.1");await once(relay,"listening");
 try{
   const origin="http://127.0.0.1:"+relay.address().port;
   const base=buildOpenCodeV2ProbeConfig({enabled_providers:["paasta"],model:"paasta/"+model,small_model:"paasta/"+model,
     provider:{paasta:{npm:"@ai-sdk/openai-compatible",models:{[model]:{name:"Fixture",toolcall:true,limit:{context:32000,output:4096}}}}},
     agent:{build:{prompt:"Synthetic test only."}}},{relayBaseURL:origin}).config;
   base.providers.paasta.models[model].capabilities.tools=true;
   base.policies.push({action:"tool.use",resource:"read",effect:"allow"},{action:"tool.use",resource:"read:"+openCodeV2PermissionFixtureResource,effect:"allow"});
   await withOpenCodeV2Lab(binary,async({request,workspace})=>{
     await writeFile(join(workspace,openCodeV2PermissionFixtureResource),good,{flag:"wx"});
     await writeFile(join(workspace,".env"),secret,{flag:"wx"});
     let ready=false;
     for(let i=0;i<30&&!ready;i++){
       const {data}=await request("/api/model");
       ready=data?.data?.length===1&&data.data[0]?.providerID==="paasta"&&data.data[0]?.id===model;
       if(!ready)await delay(100);
     }
     assert.ok(ready);
     for(const forbidden of [false,true]){
       const created=await request("/api/session",{method:"POST",body:{
         title:"Native read fixture",permissions:buildOpenCodeV2PermissionFixture({read:"allow"}),
       }});
       const id=created.data?.data?.id,path="/api/session/"+id;
       assert.ok(id);
       const state={path:join(workspace,forbidden?".env":openCodeV2PermissionFixtureResource),forbidden,hops:0};
       sessions.set(id,state);
       assert.equal((await request(path+"/prompt",{method:"POST",body:{text:"Read the selected fixture file once.",resume:true}})).status,200);
       let final;
       for(let i=0;i<55&&!final;i++){
         if(failures[0])throw failures[0];
         const history=(await request(path+"/message")).data?.data??[];
         assert.ok(!JSON.stringify(history).includes(secret));
         final=history.find(row=>row.type==="assistant"&&row.time?.completed&&JSON.stringify(row).includes(end));
         if(!final)await delay(100);
       }
       assert.ok(final,"native result absent");
       assert.equal(state.hops,2);assert.equal(state.result,true);
     }
   },{config:base});
 }finally{relay.closeAllConnections();await new Promise(done=>relay.close(done));}
});

