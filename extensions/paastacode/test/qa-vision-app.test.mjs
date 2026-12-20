import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {mkdtemp,mkdir,rm,realpath,writeFile} from "node:fs/promises";
import {join,dirname} from "node:path";
import {tmpdir} from "node:os";

const jpeg="/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAMABADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD2eiiiqEf/2Q==";
const binary=process.env.PAASTACODE_V2_LIVE_TEST_BINARY;
test("native model asks for a secondary vision review; desktop consent is the only path to its provider request", {skip:!binary,timeout:60000},async()=>{
 const temp=await realpath(tmpdir()),root=await mkdtemp(join(temp,"paasta-qa-app-")),workspace=join(root,"project"),home=join(root,"state");
 await mkdir(workspace);process.env.PAASTACODE_HOME=home;
 const {startServer}=await import("../src/server.mjs"),{OpenCodeV2Runtime}=await import("../src/opencode-v2-runtime.mjs");
 const main="fixture/main",vision="fixture/vision",origin="https://console.paasta.cloud";
 const identity={id:"synthetic-qa-owner",tenantId:"synthetic-qa-tenant",name:"QA fixture"};
 const base={name:"Fixture",supported_parameters:["tools"],input_toman_per_million:100000,output_toman_per_million:100000,
  input_modalities_source:"paasta-subscription",codingSubscription:true};
 const details={account:identity,models:[{...base,id:main,input_modalities:["text"]},{...base,id:vision,input_modalities:["text","image"]}],
  creditWeights:{weights:{[main]:.5,[vision]:.5}},features:{},coding:{mode:"subscription",active:true}};
 const account={origin,credentials:{token:"fixture",aiKey:"synthetic-not-an-api-key"},async context(){return details;},async refreshModelModalities(){return details;},async identity(){return identity;}};
 const tool="paasta_scope_qa_visual_review",structure="paasta_scope_preview_check";
 const facts={code:"preview-check-ok",viewport:{width:390,height:745},horizontalOverflowPx:15,visibleElements:28,visibleControls:4,titled:true};
 const cases=[],errors=[],viewer=[];
 const primary=createServer(async(req,res)=>{
  try{
   const chunks=[];for await(const chunk of req)chunks.push(chunk);
   const payload=JSON.parse(Buffer.concat(chunks).toString("utf8"));
   assert.equal(payload.model,main);
   assert.doesNotMatch(JSON.stringify(payload),/data:image|fixture\/vision.*image_url/);
   const requested=payload.messages.at(-1)?.role==="tool";
   if(payload.messages.findLast(m=>m.role==="user").content.includes("choose-no-tool")){
    assert.equal(requested,false);
    assert.deepEqual(payload.tools.map(t=>t.function.name).sort(),[tool,structure].sort());
    assert.ok(payload.tool_choice===undefined||payload.tool_choice==="auto");
    cases.push("qa-model-skipped");
    const frame=(delta,finish_reason=null)=>"data: "+JSON.stringify({id:"chatcmpl-qa-skip",object:"chat.completion.chunk",model:main,choices:[{index:0,delta,finish_reason}]})+"\n\n";
    res.writeHead(200,{"Content-Type":"text/event-stream"});
    res.end(frame({role:"assistant",content:"No browser was needed."})+frame({},"stop")+"data: [DONE]\n\n");
    return;
   }
   if(payload.messages.findLast(m=>m.role==="user").content.includes("choose-structure")){
    if(!requested){
      assert.deepEqual(payload.tools.map(t=>t.function.name).sort(),[tool,structure].sort());
      assert.equal(payload.tool_choice,undefined);
    }else{
      assert.equal(payload.tools,undefined);
      assert.deepEqual(JSON.parse(payload.messages.at(-1).content),facts);
      assert.doesNotMatch(JSON.stringify(payload),/PRIVATE_DOM_TITLE/);
    }
    const frame=(delta,finish_reason=null)=>"data: "+JSON.stringify({id:"chatcmpl-structure",object:"chat.completion.chunk",model:main,choices:[{index:0,delta,finish_reason}]})+"\n\n";
    res.writeHead(200,{"Content-Type":"text/event-stream"});
    const action={index:0,id:"qa_structure_fixture",type:"function",function:{name:structure,arguments:"{}"}};
    res.end((requested?frame({role:"assistant",content:"Structure fixture complete."})+frame({},"stop"):frame({role:"assistant",tool_calls:[action]})+frame({},"tool_calls"))+"data: [DONE]\n\n");
    return;
   }
   const variant=payload.messages.findLast(m=>m.role==="user").content.includes("approve")?"approve":"deny";
   if(requested){
    assert.equal(payload.tools,undefined);
    assert.match(payload.messages[0].content,/only visual QA tool result/);
    assert.match(payload.messages[0].content,/do not claim, announce, or promise headless browser use/);
    assert.match(payload.messages[0].content,/End with a complete answer/);
    const result=JSON.parse(payload.messages.at(-1).content);
    if(variant==="approve")assert.deepEqual(result,{code:"qa-vision-ok",model:vision,observations:[{kind:"clipping",region:"top_left",severity:"minor"}]});
    else assert.deepEqual(result,{code:"qa-vision-denied"});
    cases.push(variant+"-returned");
   }else{
    assert.deepEqual(payload.tools.map(t=>t.function.name).sort(),[tool,structure].sort());
    cases.push(variant+"-asked");
   }
   const frame=(delta,finish_reason=null)=>"data: "+JSON.stringify({id:"chatcmpl-qa-fixture",object:"chat.completion.chunk",model:main,choices:[{index:0,delta,finish_reason}]})+"\n\n";
   res.writeHead(200,{"Content-Type":"text/event-stream"});
   const call={index:0,id:"qa_call_fixture",type:"function",function:{name:tool,arguments:"{}"}};
   res.end((requested?frame({role:"assistant",content:"QA fixture complete."})+frame({},"stop"):frame({role:"assistant",tool_calls:[call]})+frame({},"tool_calls"))+"data: [DONE]\n\n");
  }catch(error){errors.push(error);if(!res.headersSent)res.writeHead(400);res.end("{}");}
 });
 await new Promise(resolve=>primary.listen(0,"127.0.0.1",resolve));
 const actualFetch=globalThis.fetch;
 globalThis.fetch=(input,init)=>String(input)===origin+"/api/ai/v1/chat/completions"?actualFetch("http://127.0.0.1:"+primary.address().port+"/chat/completions",init):actualFetch(input,init);
 let app;
 try{
  app=await startServer({workspace,account,runtime:new OpenCodeV2Runtime(workspace,{binary,home}),daemon:true,auraCanary:false,
    deployment:{async state(){return {connected:false};}},
    qaReviewFetch:async(url,request)=>{
      assert.equal(url,origin+"/api/ai/v1/chat/completions");
      const body=JSON.parse(request.body);viewer.push(body);
      assert.equal(body.model,vision);
      assert.equal(body.messages.length,1);assert.equal(body.messages[0].content[1].type,"image_url");
      assert.match(body.messages[0].content[1].image_url.url,/^data:image\/jpeg;base64,/);
      assert.doesNotMatch(body.messages[0].content[0].text,/QA layout: approve|synthetic-qa-owner/);
      return Response.json({choices:[{finish_reason:"stop",message:{content:'{"observations":[{"kind":"clipping","region":"top_left","severity":"minor"}]}'}}]});
    }});
  await app.ensureReady();
  const api=async(path,body)=>{
   const response=await actualFetch(app.url+"/api/"+path,{method:body?"POST":"GET",headers:{Authorization:"Bearer "+app.capability,"Content-Type":"application/json","x-paasta-render-evidence":"1"},...(body?{body:JSON.stringify(body)}:{})});
   return {status:response.status,data:await response.json()};
  };
  for(const action of ["deny","approve"]){
   const initialCount=viewer.length;
   assert.equal((await api("desk/next")).status,200);
   const created=await api("sessions",{});
   assert.equal(created.status,200,JSON.stringify(created.data));
   const id=created.data.id;
   const naturalTarget=action==="approve"?"http://127.0.0.1:3010/preview":"";
   const turn=await api("prompt",{id,text:"QA layout: "+action+(naturalTarget?" "+naturalTarget:""),model:main,workspaceTools:true});
   assert.equal(turn.status,200,JSON.stringify(turn.data));
   let prompt;
   for(let i=0;i<60&&!prompt?.id&&!errors.length;i++){prompt=(await api("desk/next")).data;if(!prompt?.id)await new Promise(r=>setTimeout(r,150));}
   assert.ifError(errors[0]);assert.equal(prompt?.screenshotMode,"qa-review");
   assert.equal(prompt.qaQuote?.model,vision);
   assert.equal(prompt.target,naturalTarget);
   assert.equal(viewer.length,initialCount,"no secondary dispatch before approval");
   if(action==="approve")assert.equal((await api("desk/result",{id:prompt.id,check:true})).status,200);
   assert.equal((await api("desk/result",{id:prompt.id,result:{image:jpeg}})).status,200);
   for(let i=0;i<80&&!cases.includes(action+"-returned")&&!errors.length;i++)await new Promise(r=>setTimeout(r,150));
   assert.ifError(errors[0]);assert.ok(cases.includes(action+"-returned"));
   assert.equal(viewer.length,initialCount+(action==="approve"?1:0));
   for(let i=0;i<60;i++){
    const transcript=await api("messages?id="+id);
    assert.doesNotMatch(JSON.stringify(transcript.data),/data:image|\/9j\/4AAQ/);
    if(Array.isArray(transcript.data)&&transcript.data.some(m=>m.parts?.some(part=>part.text==="QA fixture complete."))){
      const qa=transcript.data.flatMap(m=>m.parts??[]).find(part=>part.tool===tool);
      assert.deepEqual(qa?.state?.metadata?.qaVision,action==="approve"?
        {code:"qa-vision-ok",observations:[{kind:"clipping",region:"top_left",severity:"minor"}]}:{code:"qa-vision-denied"});
      assert.equal(qa.state.output,"");assert.deepEqual(qa.state.input,{});
      break;
    }
    if(i===59)assert.fail("Main model did not return");
    await new Promise(r=>setTimeout(r,150));
   }
  }
  const created=await api("sessions",{}),id=created.data.id;
  const initialCalls=viewer.length,initialPrimary=cases.length;
  async function direct(code,previewUrl){
   assert.equal((await api("desk/next")).status,200);
   const pending=api("v2/qa/review",{id,model:main,...(previewUrl?{previewUrl}:{})});let prompt;
   for(let i=0;i<60&&!prompt?.id;i++){prompt=(await api("desk/next")).data;if(!prompt.id)await new Promise(r=>setTimeout(r,100));}
   assert.equal(prompt?.screenshotMode,"qa-review");
   assert.equal(prompt.target,previewUrl||"");
   assert.equal((await api("desk/result",{id:prompt.id,qaPreviewCheck:true})).status,200);
   assert.equal(viewer.length,initialCalls);
   if(code){assert.equal((await api("desk/result",{id:prompt.id,result:{code}})).status,200);}
   else {
    assert.equal((await api("desk/result",{id:prompt.id,check:true})).status,200);
    assert.equal((await api("desk/result",{id:prompt.id,result:{image:jpeg}})).status,200);
   }
   return pending;
  }
  const unavailable=await direct("qa-vision-no-preview");assert.equal(unavailable.data.code,"qa-vision-no-preview");
  assert.equal(viewer.length,initialCalls);assert.equal(cases.length,initialPrimary);
  const directResult=await direct(undefined,"http://127.0.0.1:3010/preview");assert.equal(directResult.data.code,"qa-vision-ok");assert.equal(viewer.length,initialCalls+1);
  assert.equal(cases.length,initialPrimary,"the explicit QA command must not send a primary-model request");
  // A managed build exists, but an ordinary QA message that the model answers
  // without a tool call must never cause the browser probe or mirror launch.
  const dist=join(workspace,"dist");await mkdir(dist);await writeFile(join(dist,"index.html"),"<h1>Unopened static fixture</h1>");
  const skip=await api("sessions",{}),skipId=skip.data.id;
  assert.equal((await api("prompt",{id:skipId,text:"QA layout: choose-no-tool",model:main,workspaceTools:true})).status,200);
  let answered=false;
  for(let i=0;i<60&&!answered;i++){
    assert.deepEqual((await api("desk/next")).data,{});
    const messages=(await api("messages?id="+skipId)).data;
    answered=Array.isArray(messages)&&messages.some(m=>m.parts?.some(part=>part.text==="No browser was needed."));
    if(!answered)await new Promise(r=>setTimeout(r,50));
  }
  assert.ifError(errors[0]);assert.equal(answered,true);
  assert.equal(viewer.length,initialCalls+1);assert.equal(cases.at(-1),"qa-model-skipped");
  assert.deepEqual((await api("desk/next")).data,{});
  const structural=(await api("sessions",{})).data.id;
  assert.equal((await api("prompt",{id:structural,text:"QA layout: choose-structure",model:main,workspaceTools:true})).status,200);
  let inspect;
  for(let i=0;i<80&&!inspect?.id&&!errors.length;i++){inspect=(await api("desk/next")).data;if(!inspect?.id)await new Promise(r=>setTimeout(r,75));}
  assert.ifError(errors[0]);
  assert.equal(inspect?.screenshotMode,"qa-preview-check");assert.equal(inspect.target,"");
  assert.equal((await api("desk/result",{id:inspect.id,check:true})).status,200);
  assert.equal((await api("desk/result",{id:inspect.id,check:true})).status,200);
  assert.equal((await api("desk/result",{id:inspect.id,result:{...facts,title:"PRIVATE_DOM_TITLE"}})).status,200);
  let terminal,card;
  for(let i=0;i<80&&!terminal&&!errors.length;i++){
    const messages=(await api("messages?id="+structural)).data;
    if(Array.isArray(messages)){const parts=messages.flatMap(m=>m.parts??[]);terminal=parts.some(p=>p.text==="Structure fixture complete.");card=parts.find(p=>p.tool===structure);}
    if(!terminal)await new Promise(r=>setTimeout(r,75));
  }
  assert.ifError(errors[0]);assert.equal(terminal,true);
  assert.deepEqual(card?.state?.metadata?.previewCheck,facts);
  assert.equal(viewer.length,initialCalls+1);

 }finally{
  globalThis.fetch=actualFetch;
  await app?.close();primary.closeAllConnections();await new Promise(r=>primary.close(r));
  if(dirname(root)===temp&&await realpath(root)===root)await rm(root,{recursive:true,force:true});
 }
});
