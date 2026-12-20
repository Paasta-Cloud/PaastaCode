// Offline, loopback-only fake Rune gate; intentionally never imported by the application.
import {createServer} from "node:http";
export const fixtureSession="ses_runeFixture";
export const fixturePrompt="Count the fixed fixture lines.";
export const fixtureTool="paasta_scope_workspace_read";
const answer=["one","two","three","four","five","six","seven"].length;
const isID=id=>typeof id==="string"&&/^msg_[A-Za-z0-9_-]{1,96}$/.test(id);
const base="/api/session/"+fixtureSession;
const json=(res,status,value)=>res.writeHead(status,{"Content-Type":"application/json","Cache-Control":"no-store"}).end(JSON.stringify(value));
const frame=(event)=>"data: "+JSON.stringify(event)+"\n\n";

export async function openRuneChatFixture({dropFirstAck=false,partialTool=false}={}){
 const receipts=new Map(),events=[],streams=new Set();
 let dispatched=0,toolRuns=0,drop=dropFirstAck;
 const attempts=new Set();
 const publish=(type,data)=>{
  const event={id:"evt_fixture"+(events.length+1),type,created:Date.now(),data:{sessionID:fixtureSession,...data}};
  events.push(event);
  for(const client of streams)client.write(frame(event));
 };
 const server=createServer(async(req,res)=>{
  const method=req.method, path=req.url.split('?',1)[0];
  if(attempts.size<25&&/^(GET|POST|PATCH)$/.test(method)&&/^\/api\/[a-zA-Z0-9_/-]{1,120}$/.test(path))attempts.add(method+' '+path);
  if(req.method==="GET"&&req.url==="/api/event"){
   res.writeHead(200,{"Content-Type":"text/event-stream","Cache-Control":"no-store"});
   res.write(frame({type:"server.connected",data:{}}));
   streams.add(res);res.on("close",()=>streams.delete(res));return;
  }
  if(req.method==="GET"&&req.url===base+"/message")return json(res,200,{data:[...receipts.values()],cursor:{next:null}});
  if(req.method!=="POST"||req.url!==base+"/prompt")return json(res,404,{error:"not-a-fixture-route"});
  if(!/^application\/json(?:;|$)/i.test(req.headers["content-type"]??""))return json(res,415,{error:"fixture-json-only"});
  let bytes=0,body="";
  try{
   for await(const chunk of req){bytes+=chunk.length;if(bytes>512){req.destroy();return;}body+=chunk;}
   body=JSON.parse(body);
  }catch{return json(res,400,{error:"invalid-fixture-prompt"});}
  if(!body||typeof body!=="object"||Array.isArray(body)||!isID(body.id)||
     Object.keys(body).some(k=>k!=="id"&&k!=="text"&&k!=="files")||
     body.files!==undefined&&(!Array.isArray(body.files)||body.files.length!==0)||typeof body.text!=="string")
    return json(res,400,{error:"invalid-fixture-prompt"});
  const previous=receipts.get(body.id);
  if(previous&&previous.payload.text!==body.text)return json(res,409,{error:"message-id-conflict"});
  if(body.text!==fixturePrompt)return json(res,400,{error:"fixed-fixture-only"});
  if(previous)return json(res,200,{data:previous});
  if(receipts.size>=8)return json(res,429,{error:"fixture-limit"});
  const receipt={id:body.id,type:"user",sessionID:fixtureSession,payload:{text:fixturePrompt},time:{created:Date.now()}};
  // A commit is made before acknowledgement. For this single-process model,
  // receipt insert and dispatch enqueue are atomic (no await between them).
  receipts.set(body.id,receipt);
  dispatched++;
  const assistantMessageID="msg_fixtureAssistant"+dispatched,step={assistantMessageID,ordinal:0};
  publish("session.prompted",{messageID:body.id,text:fixturePrompt,time:receipt.time});
  publish("session.step.started",{...step,messageID:body.id});
  const tool={...step,id:"call_fixture"+dispatched,name:fixtureTool};
  publish("session.tool.input.started",tool);
  if(partialTool){
   publish("session.step.failed",{...step,error:{message:"Fixture stream ended before tool arguments completed."}});
   publish("session.execution.failed",{...step,messageID:body.id});
  }else{
   publish("session.tool.called",{...tool,input:{path:"fixture.txt",start:1,end:7}});
   toolRuns++;
   publish("session.tool.success",{...tool,metadata:{workspaceRead:{start:1,end:7,lineCount:answer,truncated:false}}});
   publish("session.text.started",step);
   publish("session.text.delta",{...step,delta:String(answer)});
   publish("session.text.ended",{...step,text:String(answer)});
   publish("session.step.ended",step);
   publish("session.execution.succeeded",{...step,messageID:body.id});
  }
  if(drop){drop=false;res.destroy();return;}
  return json(res,200,{data:receipt});
 });
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 return {
  url:"http://127.0.0.1:"+server.address().port,
  counts:()=>({dispatched,toolRuns}),
  observedRoutes:()=>[...attempts],
  async close(){for(const client of streams)client.destroy();server.closeAllConnections();await new Promise(r=>server.close(r));},
 };
}

