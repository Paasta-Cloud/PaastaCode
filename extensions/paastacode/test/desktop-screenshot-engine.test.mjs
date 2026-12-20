import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp,mkdir,realpath,rm} from "node:fs/promises";
import {basename,dirname,join} from "node:path";
import {tmpdir} from "node:os";
import {setTimeout as wait} from "node:timers/promises";
import {noisyPng} from "./attachment-fixtures.mjs";
import {analyzeBitmap} from "../src/desktop-visual-evidence.cjs";
const screenshot="/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAAwAEADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDi6KK7uuuEOY5atX2dtDhKK7uir9j5mX1nyOEoru6KPY+YfWfI4Siu7rhKicOU1pVfaX0Cr/8AbN//AM9//HF/wqhVnTokn1K1ikG5JJkVhnGQSAaz5nFXNXFS3RN/bN//AM9//HF/wo/tm/8A+e//AI4v+Fdr/wAIzo//AD5/+RX/AMaP+EZ0f/nz/wDIr/41x/2jDz/r5mn1VdkcV/bN/wD89/8Axxf8KP7Zv/8Anv8A+OL/AIV2v/CM6P8A8+f/AJFf/Gj/AIRnR/8Anz/8iv8A40f2jDz/AK+YfVV2RxX9s3//AD3/APHF/wAKoVo6/aw2es3FvbpsiTbtXJOMqD3+tZ1dcZ88VIz5FF2SCrWluseq2buwVVnQlicADcOaq0UNXVho9P8A7V07/n/tf+/y/wCNH9q6d/z/ANr/AN/l/wAa8worg+oR7m/t32PT/wC1dO/5/wC1/wC/y/40f2rp3/P/AGv/AH+X/GvMKKPqEe4e3fY1PEssc+u3MkMiSIduGQ5B+Ud6y6KK7oR5YqPYxbu7n//Z";

test("installed engine receives approved screenshot only for a verified vision turn",{timeout:65000},async t=>{
  const base=await realpath(await mkdtemp(join(tmpdir(),"paasta-screen-policy-")));
  const workspace=join(base,"repo");await mkdir(workspace);process.env.PAASTACODE_HOME=join(base,"state");
  const {startServer}=await import("../src/server.mjs");const captured=[];
  const glm="z-ai/glm-5.3-flash";
  let mode="payg",catalogueCalls=0,glmSession;
  const shapes=[["no_vision",["text"]],["unknown_vision",undefined],["yes_vision",["text","image"]],[glm,["text","image","file"]]];
  const ctx=()=>({account:{id:"local",tenantId:"tenant-fixture"},coding:{mode},
    models:shapes.map(([id,input_modalities])=>({id,name:"Fixture "+id,supported_parameters:["tools"],context_length:32000,max_output_tokens:4096,
      ...(input_modalities?{input_modalities}:{}),input_toman_per_million:100,output_toman_per_million:200})),features:{}});
  const provider=createServer(async(req,res)=>{
    if(req.url==="/api/paastacode/connection"){
      assert.equal(req.headers.authorization,"Bearer fixture-console");
      res.setHeader("content-type","application/json");res.end(JSON.stringify(ctx()));return;
    }
    if(req.url==="/api/ai/v1/models"){
      assert.equal(req.headers.authorization,"Bearer fixture-model-key");catalogueCalls++;
      res.setHeader("content-type","application/json");res.end(JSON.stringify({data:[{id:glm,input_modalities:["text","file"]}]}));return;
    }
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    const q=JSON.parse(Buffer.concat(chunks).toString());captured.push(q);
    const prior=(q.messages||[]).some(row=>row.role==="tool");
    const frame=(delta,finish_reason=null)=>JSON.stringify({id:"synthetic",object:"chat.completion.chunk",created:1,model:q.model,choices:[{index:0,delta,finish_reason}]});
    res.writeHead(200,{"content-type":"text/event-stream"});
    if(prior){res.end("data: "+frame({role:"assistant",content:"fixture stop"},"stop")+"\n\ndata: [DONE]\n\n");return;}
    res.write("data: "+frame({role:"assistant",tool_calls:[{index:0,id:"fixture-shot",type:"function",
      function:{name:"paasta_workspace_desktop",arguments:'{"action":"screenshot"}'}}]})+"\n\n");
    res.write("data: "+frame({},"tool_calls")+"\n\n");res.end("data: [DONE]\n\n");
  });
  await new Promise(r=>provider.listen(0,"127.0.0.1",r));
  const origin="http://127.0.0.1:"+provider.address().port;
  const {PaastaAccount}=await import("../src/account.mjs");
  const account=new PaastaAccount(origin,join(base,"state"));
  account.credentials={token:"fixture-console",aiKey:"fixture-model-key"};
  let app;
  try{
    app=await startServer({workspace,account,deployment:{state:async()=>({connected:false})},auraCanary:false,daemon:true});
    const call=async(path,input,expected=200,extra={})=>{
      const response=await fetch(app.url+"/api/"+path,{headers:{Authorization:"Bearer "+app.capability,"Content-Type":"application/json",...extra},
        ...(input?{method:"POST",body:JSON.stringify(input)}:{})});
      const result=await response.json();assert.equal(response.status,expected,JSON.stringify(result));return result;
    };
    const until=async fn=>{for(let i=0;i<120;i++){const value=await fn();if(value)return value;await wait(100);}throw Error("Wait for fixture condition timed out");};
    for(const [model] of shapes){
      await call("desk/next");
      const {id}=await call("sessions",{});
      if(model===glm)glmSession=id;
      const vision=model==="yes_vision"||model===glm;
      await call("prompt",{id,model,text:"Test screenshot without opening any real browser or account."});
      let approved=0;const permissionsReplied=new Set();
      const back=await until(async()=>{
        const newest=captured.find(q=>q.model===model&&(q.messages||[]).some(row=>row.role==="tool"||row.role==="user"&&JSON.stringify(row).includes("data:image")));
        if(newest)return newest;
        for(const permission of await call("permissions")){
          if(permission.sessionID===id&&permission.permission==="paasta_workspace_desktop"&&!permissionsReplied.has(permission.id)){
            permissionsReplied.add(permission.id);await call("permission",{id:permission.id,reply:"once"});
          }
        }
        const task=await call("desk/next");
        if(task.id){
          assert(vision,"blocked model must never ask for actual screenshot");
          assert.equal(task.action,"screenshot");
          approved++;
          await call("desk/result",{id:task.id,check:true});
          await call("desk/result",{id:task.id,result:{image:screenshot}});
        }
        return null;
      });
      const wire=JSON.stringify(back.messages);
      if(vision){assert.equal(approved,1);assert.match(wire,/data:image|image_url/);assert.doesNotMatch(wire,/image omitted|screenshot-text-fallback/);}
      else{assert.equal(approved,0);assert(wire.includes("screenshot-text-fallback"));assert(!wire.includes(screenshot));assert.match(wire,/layout|outline/);}
      await until(async()=>!(await call("status"))[id]);
    }
    assert.equal(captured.length,8,"one tool call and one reply per case, no replay");
    assert.equal(catalogueCalls,0,"wallet route was unchanged");
    const priorUpload={name:"prior-design.png",data:noisyPng(2,2).toString("base64")};
    await call("prompt",{id:glmSession,model:glm,text:"Historic synthetic user image.",attachments:[priorUpload]});
    const oldRequest=await until(()=>captured[8]);
    assert(JSON.stringify(oldRequest.messages).includes(priorUpload.data),"wallet route still forwards supported user images");
    await until(async()=>!(await call("status"))[glmSession]);
    mode="subscription";
    const state=await call("state");
    assert.deepEqual(state.models.find(m=>m.id===glm).input_modalities,["text","file"]);
    assert.equal(state.models.find(m=>m.id===glm).input_modalities_source,"paasta-subscription");
    assert.equal(catalogueCalls,1);
    const before=await call("messages?id="+glmSession);
    assert(JSON.stringify(before).includes(screenshot),"historic approved screenshot exists");
    await call("prompt",{id:glmSession,model:glm,text:"Do not send unsupported image.",attachments:[{name:"fixture.png",data:noisyPng(2,2).toString("base64")}]},400);
    assert.equal(captured.length,9,"no upstream request with a new unsupported image");
    await call("prompt",{id:glmSession,model:glm,text:"Continue with text in the same conversation."});
    const continued=await until(()=>captured.find((q,i)=>i>=9&&q.model===glm));
    assert(!JSON.stringify(continued.messages).includes(screenshot),"historic screenshot must not leave the client");
    assert.doesNotMatch(JSON.stringify(continued.messages),/image_url|data:image/);
    const after=await call("messages?id="+glmSession);
    assert(JSON.stringify(after).includes(screenshot),"old screenshot remains stored locally");
    assert(JSON.stringify(after).includes(priorUpload.data),"old user image remains stored locally");
    assert.equal(catalogueCalls,1,"reuse short-lived exact-key snapshot");
    await until(async()=>!(await call("status"))[glmSession]);
    const client={"x-paasta-render-evidence":"1"};
    await call("desk/next",undefined,200,client);
    const {id:qaSession}=await call("sessions",{});
    const qaBaseline=captured.length;
    await call("prompt",{id:qaSession,model:glm,text:"Check the synthetic renderer with text evidence."});
    let supplied=0;const approvals=new Set();
    const qa=await until(async()=>{
      const reply=captured.find((q,i)=>i>=qaBaseline&&(q.messages||[]).some(row=>row.role==="tool"));
      if(reply)return reply;
      for(const perm of await call("permissions")){
        if(perm.sessionID===qaSession&&perm.permission==="paasta_workspace_desktop"&&!approvals.has(perm.id)){
          approvals.add(perm.id);await call("permission",{id:perm.id,reply:"once"});
        }
      }
      const task=await call("desk/next",undefined,200,client);
      if(task.id){
        assert.equal(task.action,"screenshot");assert.equal(task.screenshotMode,"evidence");
        assert.equal(task.previewScope,undefined,"may not reuse no-confirmation scope");
        const bm=Buffer.from(Array.from({length:36},(_,i)=>i%4===3?255:24));
        await call("desk/result",{id:task.id,check:true});
        await call("desk/result",{id:task.id,result:{evidence:{pixels:analyzeBitmap(bm,{width:3,height:3}),
          layout:{viewport:{width:800,height:450},horizontalOverflowPx:23,controls:[{role:"h1",label:"QA synthetic panel",x:2,y:4,width:80,height:20}]}}}});
        supplied++;
      }
      return null;
    });
    const text=JSON.stringify(qa.messages);
    assert.equal(supplied,1);assert.match(text,/screenshot-render-evidence/);assert.match(text,/QA synthetic panel/);
    assert.doesNotMatch(text,/image_url|data:image|base64/);
    await until(async()=>!(await call("status"))[qaSession]);
  }finally{
    await app?.close();provider.closeAllConnections();await new Promise(r=>provider.close(r));
    const safe=await realpath(base),temp=await realpath(tmpdir());assert.equal(dirname(safe),temp);assert.match(basename(safe),/^paasta-screen-policy-/);
    await rm(safe,{recursive:true,force:true,maxRetries:5,retryDelay:200});
  }
});
