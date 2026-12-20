import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {readFile,mkdtemp,mkdir,writeFile,realpath,rm} from "node:fs/promises";
import {basename,dirname,join} from "node:path";
import {tmpdir} from "node:os";
import {setTimeout as wait} from "node:timers/promises";
const model="test/vision-fixture";
test("installed coding engine sends an approved desktop preview as provider image input",{timeout:55000},async t=>{
 const base=await realpath(await mkdtemp(join(tmpdir(),"paasta-vision-engine-")));
 const workspace=join(base,"repo");await mkdir(workspace);process.env.PAASTACODE_HOME=join(base,"state");
 const {startServer}=await import("../src/server.mjs");
 const jpeg=(await readFile(new URL("./fixtures/workspace-preview-sample.jpg",import.meta.url))).toString("base64");
 let app;const captured=[];
 const provider=createServer(async(req,res)=>{
   const chunks=[];for await(const chunk of req)chunks.push(chunk);
   const item=JSON.parse(Buffer.concat(chunks));
   const roles=item.messages?.filter(m=>m.role==="tool")??[];
   const image=JSON.stringify(item.messages).includes("data:image/");
   captured.push({tools:roles.length,image,available:item.tools?.some(tool=>tool.function?.name==="paasta_workspace_desktop")});
   const frame=(delta,finish_reason=null)=>JSON.stringify({id:"synthetic",object:"chat.completion.chunk",created:1,model,choices:[{index:0,delta,finish_reason}]});
   res.writeHead(200,{"content-type":"text/event-stream"});
   for(const event of (roles.length?[
    frame({role:"assistant",content:"Local fixture complete"}),frame({},"stop")
   ]:[
    frame({role:"assistant"}),
    frame({tool_calls:[{index:0,id:"fixture-tool",type:"function",function:{name:"paasta_workspace_desktop",arguments:JSON.stringify({action:"screenshot"})}}]}),
    frame({},"tool_calls"),
   ]))res.write("data: "+event+"\n\n");
   res.end("data: [DONE]\n\n");
 });
 await new Promise(resolve=>provider.listen(0,"127.0.0.1",resolve));
 const origin="http://127.0.0.1:"+provider.address().port;
 const account={origin,credentials:{token:"fixture",aiKey:"fixture"},
   async context(){return {account:{id:"local",tenantId:"tenant-fixture"},coding:{mode:"payg"},
   models:[{id:model,name:"Fixture",input_modalities:["text","image"],supported_parameters:["tools"],reasoning_efforts:["low","medium","high"],
     context_length:32000,max_output_tokens:4096,input_toman_per_million:100,output_toman_per_million:200}],features:{}};},
   async request(){throw Error("unexpected external request");}};
 try{
   app=await startServer({workspace,account,deployment:{state:async()=>({connected:false})},auraCanary:false,daemon:true});
   const call=async(path,{input,expected=200,auth=true}={})=>{
     const response=await fetch(app.url+"/api/"+path,{headers:{...(auth?{Authorization:"Bearer "+app.capability}:{}),"Content-Type":"application/json"},
       ...(input?{method:"POST",body:JSON.stringify(input)}:{})});
     const result=await response.json();assert.equal(response.status,expected,JSON.stringify(result));return result;
   };
   await call("state");
   const {id}=await call("sessions",{input:{}});
   await call("desk/next");
   const prompt=call("prompt",{input:{id,model,text:"Read approved local preview."}});
   let task;
   for(let i=0;i<120;i++){
     for(const request of await call("permissions")){
       assert.match(request.permission,/desktop/);
       await call("permission",{input:{id:request.id,reply:"once"}});
     }
     task=await call("desk/next");
     if(task.id)break;
     await wait(100);
   }
   assert(captured[0]?.available,"desktop tool must be advertised by native engine");
   assert.equal(task?.action,"screenshot");
   await call("desk/result",{input:{id:task.id,check:true}});
   await call("desk/result",{input:{id:task.id,result:{image:jpeg}}});
   await prompt;
   for(let i=0;i<100&&!captured.some(item=>item.image);i++)await wait(100);
   assert(captured.some(item=>item.image),"MCP screenshot did not reach provider as image input: "+JSON.stringify(captured));
 }finally{
   await app?.close();provider.closeAllConnections();await new Promise(r=>provider.close(r));
   const safe=await realpath(base),temp=await realpath(tmpdir());assert.equal(dirname(safe),temp);assert.match(basename(safe),/^paasta-vision-engine-/);
   await rm(safe,{recursive:true,force:true,maxRetries:5,retryDelay:200});
 }
});

