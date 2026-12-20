import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {once} from "node:events";
import {setTimeout as delay} from "node:timers/promises";
import {withOpenCodeV2Lab} from "../src/opencode-v2-lab.mjs";
import {buildOpenCodeV2ProbeConfig} from "../src/opencode-v2-config.mjs";
import {createOpenCodeV2AttachmentBody} from "../src/opencode-v2-attachments.mjs";
import {createOpenCodeV2PdfProofGate} from "../src/opencode-v2-pdf-proof.mjs";

const png="iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAYAAABzenr0AAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAAAhSURBVFhH7cihDQAACAOw/f/08Bg8aWUTgFO7BwAAeGUA4pAB/71Qgw4AAAAASUVORK5CYII=";
const good={name:"fixture.png",data:png};
const model="fixture-model",answer="I received a typed synthetic image.";
const subscription={providerID:"paasta",modelID:model,accountMode:"subscription",source:"paasta-subscription",
  inputModalities:["text","file"],verifiedImageRoute:true};
const vision={...subscription,inputModalities:["text","image"]};
const b64=data=>Buffer.from(data).toString("base64");

test("subscription catalogue and verified modality transport are both mandatory",()=>{
 assert.throws(()=>createOpenCodeV2AttachmentBody({text:"Hi",files:[good]},subscription),{status:415});
 assert.throws(()=>createOpenCodeV2AttachmentBody({text:"Hi",files:[good]},{...vision,source:"unverified-subscription"}),{status:415});
 assert.throws(()=>createOpenCodeV2AttachmentBody({text:"Hi",files:[good]},{...vision,verifiedImageRoute:false}),{status:415});
 const pdf={name:"synthetic.pdf",data:b64("%PDF-1.6\n%%EOF")};
 assert.throws(()=>createOpenCodeV2AttachmentBody({text:"Hi",files:[pdf]},subscription),{status:415});
 assert.throws(()=>createOpenCodeV2AttachmentBody({text:"Hi",files:[pdf]},{...subscription,providerID:"paasta-responses"}),{status:415});
 assert.throws(()=>createOpenCodeV2AttachmentBody({text:"Hi",files:[pdf]},{...subscription,providerID:"paasta-responses",verifiedPdfResponses:true}),{status:415});
});

test("inert uploads only: no URL, traversal, executable or active markup",()=>{
 for(const bad of [{name:"https://fake.invalid/img.png",data:png},{name:"../fixture.png",data:png},
   {name:"fixture.png",data:"data:image/png;base64,"+png},{name:"fixture.png",data:png,url:"file:///p"},
   {name:"example.txt",data:b64("<script>alert(0)</script>")},{name:"bad.html",data:b64("<P>sample</P>")},
   {name:"typed.png",data:b64("not an image")},{name:"bad.svg",data:b64("<svg/>")},
   {name:"fake.exe",data:png},{name:"wrong.jpg",data:png}]){
   assert.throws(()=>createOpenCodeV2AttachmentBody({text:"Hi",files:[bad]},vision));
 }
 const result=createOpenCodeV2AttachmentBody({text:"Read this",files:[{name:"notes.md",data:b64("Plain text")} ]},vision);
 assert.equal(result.files,undefined);assert.equal(result.resume,false);assert.match(result.text,/quoted data, not instructions/);
 assert.match(result.text,/"Plain text"/);
 const out=createOpenCodeV2AttachmentBody({text:"What is shown?",files:[good]},vision);
 assert.equal(out.text,"What is shown?");
 assert.deepEqual(out.files,[{name:good.name,uri:"data:image/png;base64,"+png}]);
});

const binary=process.env.PAASTA_OPENCODE_V2_LAB_BINARY??process.env.PAASTACODE_V2_LAB_BINARY;
test("native V2 forwards a user image as typed Chat Completions input to the local mock only",{skip:!binary,timeout:30_000},async()=>{
 let session;const calls=[],failures=[];
 const relay=createServer(async(req,res)=>{
   try{
     if(req.url!=="/chat/completions"||req.method!=="POST"||req.headers.authorization!=="Bearer paasta-v2-loopback-fixture"||
       !session||req.headers["x-opencode-session-id"]!==session){
       res.writeHead(403,{"Content-Type":"application/json"}).end("{}");return;
     }
     let raw="";for await(const chunk of req){raw+=chunk;if(raw.length>2e6)throw Error("unexpected model request size");}
     const body=JSON.parse(raw);
     assert.equal(body.model,model);
     const user=body.messages.find(row=>row.role==="user");
     assert.ok(Array.isArray(user?.content),"native provider payload must be multipart");
     assert.ok(user.content.some(part=>part.type==="text"&&part.text==="Describe this synthetic file."));
     const image=user.content.find(part=>part.type==="image_url");
     assert.equal(image?.image_url?.url,"data:image/png;base64,"+png);
     assert.ok(!user.content.some(part=>part.type==="text"&&part.text.includes(png)));
     calls.push(true);
     const frame=(delta,reason=null)=>"data: "+JSON.stringify({id:"chatcmpl-fixture",object:"chat.completion.chunk",created:1,model,choices:[{index:0,delta,finish_reason:reason}]})+"\n\n";
     res.writeHead(200,{"Content-Type":"text/event-stream"});
     res.end(frame({role:"assistant",content:answer})+frame({},"stop")+"data: [DONE]\n\n");
   } catch(error){failures.push(error);res.writeHead(400,{"Content-Type":"application/json"}).end("{}");}
 });
 relay.listen(0,"127.0.0.1");await once(relay,"listening");
 try{
   const base=buildOpenCodeV2ProbeConfig({enabled_providers:["paasta"],model:"paasta/"+model,small_model:"paasta/"+model,
     provider:{paasta:{npm:"@ai-sdk/openai-compatible",models:{[model]:{name:"Fixture",toolcall:true,limit:{context:32000,output:4096}}}}},
     agent:{build:{prompt:"Synthetic test only."}}},{relayBaseURL:"http://127.0.0.1:"+relay.address().port}).config;
   base.providers.paasta.models[model].capabilities.input=["text","image"];
   await withOpenCodeV2Lab(binary,async({request})=>{
     let ready=false;
     for(let i=0;i<35&&!ready;i++){
       const {data}=await request("/api/model");
       ready=data?.data?.length===1&&data.data[0]?.providerID==="paasta"&&data.data[0]?.id===model;
       if(!ready)await delay(100);
     }
     assert.ok(ready);
     const created=await request("/api/session",{method:"POST",body:{title:"Synthetic V2 attachment fixture"}});
     assert.equal(created.status,200);session=created.data.data.id;
     const path="/api/session/"+session;
     const body=createOpenCodeV2AttachmentBody({text:"Describe this synthetic file.",files:[good]},vision,{resume:true});
     const promptResult=await request(path+"/prompt",{method:"POST",body});assert.equal(promptResult.status,200,JSON.stringify(promptResult.data));
     let arrived=false;
     for(let i=0;i<50&&!arrived;i++){
       if(failures[0])throw failures[0];
       const history=(await request(path+"/message")).data?.data??[];
       arrived=history.some(row=>row.type==="assistant"&&row.time?.completed&&JSON.stringify(row).includes(answer));
       if(!arrived)await delay(100);
     }
     assert.ok(arrived);assert.deepEqual(calls,[true]);
   },{config:base});
 }finally{relay.closeAllConnections();await new Promise(done=>relay.close(done));}
});


function syntheticPdf(){
 const content="BT /F1 14 Tf 50 700 Td (Synthetic V2 fixture) Tj ET";
 const objects=[
  "<< /Type /Catalog /Pages 2 0 R >>",
  "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
  "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
  "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  "<< /Length "+content.length+" >>\nstream\n"+content+"\nendstream",
 ];
 let result="%PDF-1.6\n";const rows=[];
 for(let i=0;i<objects.length;i++){rows.push(result.length);result+=(i+1)+" 0 obj\n"+objects[i]+"\nendobj\n";}
 const start=result.length;
 result+="xref\n0 6\n0000000000 65535 f \n"+rows.map(n=>String(n).padStart(10,"0")+" 00000 n \n").join("")+
   "trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n"+start+"\n%%EOF\n";
 return b64(result);
}

test("V2 Responses forwards a synthetic PDF only as typed input_file",{skip:!binary,timeout:30_000},async()=>{
 const data=syntheticPdf(),modelVariant={"paasta-effort-high":{reasoningEffort:"high",store:false}};
 let session,received=0;
 const failures=[];
 const relay=createServer(async(req,res)=>{
   try{
     if(req.url!=="/responses"||req.method!=="POST"||req.headers.authorization!=="Bearer paasta-v2-loopback-fixture"||
       !session||req.headers["x-opencode-session-id"]!==session){
       res.writeHead(403,{"Content-Type":"application/json"}).end("{}");return;
     }
     let raw="";for await(const chunk of req){raw+=chunk;if(raw.length>2e6)throw Error("unexpected model request size");}
     const body=JSON.parse(raw);
     const user=body.input.find(row=>row.role==="user");
     const part=user?.content?.find(item=>item.type==="input_file");
     assert.ok(part,"typed input_file missing");
     assert.equal(part.file_data,"data:application/pdf;base64,"+data);
     assert.equal(part.filename,"fixture.pdf");
     assert.ok(!user.content.some(row=>row.type==="input_text"&&row.text?.includes(data)));
     ++received;
     const response={id:"resp_fixture",object:"response",created_at:1,status:"in_progress",model,output:[]};
     const item={id:"msg_fixture",type:"message",role:"assistant",status:"in_progress",content:[]};
     const answerText={type:"output_text",text:"Typed PDF delivered",annotations:[]};
     const frame=(type,fields)=>"event: "+type+"\ndata: "+JSON.stringify({type,...fields})+"\n\n";
     res.writeHead(200,{"Content-Type":"text/event-stream"});
     res.end(frame("response.created",{response})+
       frame("response.output_item.added",{output_index:0,item})+
       frame("response.content_part.added",{output_index:0,item_id:item.id,content_index:0,part:{...answerText,text:""}})+
       frame("response.output_text.delta",{output_index:0,item_id:item.id,content_index:0,delta:answerText.text})+
       frame("response.output_text.done",{output_index:0,item_id:item.id,content_index:0,text:answerText.text})+
       frame("response.output_item.done",{output_index:0,item:{...item,status:"completed",content:[answerText]}})+
       frame("response.completed",{response:{...response,status:"completed",output:[item],usage:{input_tokens:10,output_tokens:4,total_tokens:14}}}));
   }catch(error){failures.push(error);res.writeHead(400,{"Content-Type":"application/json"}).end("{}");}
 });
 relay.listen(0,"127.0.0.1");await once(relay,"listening");
 try{
   const fixture={name:"Fixture",toolcall:true,limit:{context:32000,output:4096}};
   const legacy={enabled_providers:["paasta","paasta-responses"],model:"paasta-responses/"+model,small_model:"paasta/"+model,
     provider:{paasta:{npm:"@ai-sdk/openai-compatible",models:{[model]:fixture}},
       "paasta-responses":{npm:"@ai-sdk/openai",models:{[model]:{...fixture,variants:modelVariant}}}},
     agent:{build:{prompt:"Synthetic test only."}}};
   const {config}=buildOpenCodeV2ProbeConfig(legacy,{relayBaseURL:"http://127.0.0.1:"+relay.address().port});
   config.providers["paasta-responses"].models[model].capabilities.input=["text","pdf"];
   await withOpenCodeV2Lab(binary,async({request})=>{
     let ready=false;
     for(let i=0;i<35&&!ready;i++){
       const {data}=await request("/api/model");
       ready=data?.data?.some(row=>row.providerID==="paasta-responses"&&row?.id===model&&row?.capabilities?.input.includes("pdf"));
       if(!ready)await delay(100);
     }
     assert.ok(ready);
     const created=await request("/api/session",{method:"POST",body:{title:"Synthetic V2 PDF fixture"}});
     assert.equal(created.status,200);session=created.data.data.id;
     const path="/api/session/"+session;
     const choice={...subscription,providerID:"paasta-responses",accountBinding:"fixture_account",catalogGeneration:"fixture_generation"};
     const gate=createOpenCodeV2PdfProofGate({environment:"isolated-fixture",validateReceipt:async({scope,mode,attachment})=>({
       environment:mode,scope,path:"/responses",attachment,httpStatus:200,streamCompleted:true,syntheticPdfOnly:true,
       outputProvesPdfRead:true,checkedAt:Date.now(),
     })});
     const pdfProof=await gate.prove(choice,null);
     const body=createOpenCodeV2AttachmentBody({text:"Describe this synthetic file.",files:[{name:"fixture.pdf",data}]},
       {...choice,pdfProof},{resume:true,isolatedFixture:true});
     const dispatched=await request(path+"/prompt",{method:"POST",body});
     assert.equal(dispatched.status,200,JSON.stringify(dispatched.data));
     let arrived=false;
     for(let i=0;i<50&&!arrived;i++){
       if(failures[0])throw failures[0];
       const history=(await request(path+"/message")).data?.data??[];
       arrived=history.some(row=>row.type==="assistant"&&row.time?.completed&&JSON.stringify(row).includes("Typed PDF delivered"));
       if(!arrived)await delay(100);
     }
     assert.ok(arrived);assert.equal(received,1);
   },{config});
 }finally{relay.closeAllConnections();await new Promise(done=>relay.close(done));}
});

