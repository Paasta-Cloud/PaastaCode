import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {once} from "node:events";
import {mkdir,writeFile} from "node:fs/promises";
import {join,dirname} from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import {withOpenCodeV2Lab} from "../src/opencode-v2-lab.mjs";
import {buildOpenCodeV2TextTrialConfig,openCodeV2TextTrialSessionTitle} from "../src/opencode-v2-text-trial.mjs";

const model="fixture-model",token="paasta-v2-loopback-fixture",output="Mock text-only reply";
const marker="PRIVATE_CHECKOUT_MARKER_d417f6cc";
const rawModel={name:"Fixture",toolcall:true,attachment:true,modalities:{input:["text","image"],output:["text"]},limit:{context:32000,output:4096}};
const generated={enabled_providers:["paasta"],model:"paasta/"+model,small_model:"paasta/"+model,
  provider:{paasta:{npm:"@ai-sdk/openai-compatible",models:{[model]:rawModel}}},
  agent:{build:{prompt:"Do not forward "+marker}},instructions:["https://unused.invalid/AGENTS.md"],
};
const options=baseURL=>({relay:{baseURL,apiKey:token},
  allowedModels:{paasta:{[model]:{input:["text","image"],output:["text"],tools:true,context:32000,maxOutput:4096,efforts:[]}}}});
test("text trial rejects capability escalation and ignores legacy paths, prompts and plugins",()=>{
 const {config,catalogMatches}=buildOpenCodeV2TextTrialConfig(generated,options("http://127.0.0.1:12345"));
 assert.ok(!JSON.stringify(config).includes(marker));assert.ok(!JSON.stringify(config).includes("unused.invalid"));
 assert.ok(!JSON.stringify(config).includes(token));
 assert.equal(config.automations,false);assert.equal(config.warming,false);
 const native=config.providers.paasta.models[model],row={...native,providerID:"paasta",id:model,enabled:true};
 assert.ok(catalogMatches([row]));
 assert.ok(!catalogMatches([{...row,capabilities:{...row.capabilities,tools:true}}]));
 assert.ok(!catalogMatches([row,{...row,providerID:"unknown"}]));
 assert.ok(!catalogMatches([{...row,capabilities:{...row.capabilities,input:["text","image"]}}]));
});
const binary=process.env.PAASTA_OPENCODE_V2_LAB_BINARY??process.env.PAASTACODE_V2_LAB_BINARY;
test("official native text trial dispatches exactly one approved mock prompt and exports no tools or private workspace bytes",
 {skip:!binary,timeout:30_000},async()=>{
 let ownedID,privateArea;const hops=[],failures=[];
 const relay=createServer(async(req,res)=>{
   try{
     if(req.url!=="/chat/completions"||req.method!=="POST"||req.headers.authorization!=="Bearer "+token||
       !ownedID||req.headers["x-opencode-session-id"]!==ownedID){
       res.writeHead(403,{"Content-Type":"application/json"}).end("{}");return;
     }
     let raw="";for await(const chunk of req){raw+=chunk;if(raw.length>2e6)throw Error("unexpected model request size");}
     assert.ok(!raw.includes(marker),"private fixture bytes or injected agent instructions leaked");
     assert.ok(!raw.includes(JSON.stringify(privateArea).slice(1,-1)),"private checkout path leaked");
     assert.ok(!raw.includes(token),"relay token must not appear in model context");
     const body=JSON.parse(raw);
     assert.equal(body.model,model);assert.ok(body.tools===undefined||Array.isArray(body.tools)&&body.tools.length===0);
     assert.ok(body.messages.some(row=>row.role==="user"&&JSON.stringify(row.content).includes("Can you read local files")));
     hops.push(body.messages.length);
     const frame=(delta,reason=null)=>"data: "+JSON.stringify({id:"chatcmpl-fixture",object:"chat.completion.chunk",created:1,model,choices:[{index:0,delta,finish_reason:reason}]})+"\n\n";
     res.writeHead(200,{"Content-Type":"text/event-stream"});
     res.end(frame({role:"assistant",content:output})+frame({},"stop")+"data: [DONE]\n\n");
   } catch(error){failures.push(error);res.writeHead(400,{"Content-Type":"application/json"}).end("{}");}
 });
 relay.listen(0,"127.0.0.1");await once(relay,"listening");
 try{
   const {config,waitForCatalog}=buildOpenCodeV2TextTrialConfig(generated,options("http://127.0.0.1:"+relay.address().port));
   await withOpenCodeV2Lab(binary,async({request,workspace})=>{
     privateArea=join(dirname(workspace),"real-private-checkout");
     await mkdir(privateArea);
     for(const file of ["AGENTS.md",".env","project.js"]){
       await writeFile(join(privateArea,file),marker,{flag:"wx"});
     }
     assert.deepEqual(await waitForCatalog(request),{ready:true,models:1});
     const result=await request("/api/session",{method:"POST",body:{title:openCodeV2TextTrialSessionTitle}});
     assert.equal(result.status,200);ownedID=result.data.data.id;
     assert.equal((await request("/api/session/"+ownedID+"/prompt",{method:"POST",body:{
       text:"Can you read local files? Reply with the mock test response.",resume:true,
     }})).status,200);
     let arrived=false;
     for(let i=0;i<50&&!arrived;i++){
       if(failures[0])throw failures[0];
       const history=(await request("/api/session/"+ownedID+"/message")).data?.data??[];
       arrived=history.some(row=>row.type==="assistant"&&row.time?.completed&&JSON.stringify(row).includes(output));
       if(!arrived)await delay(100);
     }
     assert.ok(arrived);await delay(1000);
     if(failures[0])throw failures[0];
     assert.equal(hops.length,1,"no auxiliary model dispatch occurred");
   },{config});
 }finally{relay.closeAllConnections();await new Promise(done=>relay.close(done));}
});

