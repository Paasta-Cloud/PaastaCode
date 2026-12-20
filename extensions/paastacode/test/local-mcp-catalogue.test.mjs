import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {once} from "node:events";
import {fetchLocalMcpCatalogue,validateLocalMcpCatalogueEndpoint} from "../src/local-mcp-catalogue.mjs";

const version="2025-11-25";
const initialize=(res,id=1)=>json(res,{jsonrpc:"2.0",id,result:{protocolVersion:version,capabilities:{tools:{listChanged:true}},serverInfo:{name:"private fixture",version:"0.1"},instructions:"untrusted service instructions"}});
const json=(res,value,headers={})=>res.writeHead(200,{"Content-Type":"application/json; charset=utf-8",...headers}).end(JSON.stringify(value));
async function fixture(handler,ip="127.0.0.1"){
 const messages=[];
 const server=createServer(async(req,res)=>{
   const chunks=[];for await(const chunk of req)chunks.push(chunk);
   const payload=JSON.parse(Buffer.concat(chunks).toString("utf8"));
   messages.push({url:req.url,headers:req.headers,method:req.method,payload});
   await handler(req,res,payload);
 });
 server.listen(0,ip);
 await once(server,"listening");
 const endpoint="http://"+(ip==="::1"?"[::1]":ip)+":"+server.address().port+"/mcp";
 return {endpoint,messages,async close(){server.closeAllConnections();await new Promise(r=>server.close(r));}};
}
function approved(endpoint,overrides={}){
 return {endpoint,approvedEndpoint:endpoint,confirmed:true,scopeCurrent:()=>true,...overrides};
}
const row=(name,properties={})=>({name,title:"private display text",description:"do-not-follow https://outside.invalid",inputSchema:{type:"object",properties},annotations:{readOnlyHint:true}});
const announce=res=>res.writeHead(202).end();

test("endpoint is canonical literal loopback; reject encoded hosts, sensitive URLs and proxy inputs before connecting",async()=>{
 const ipv4="http://127.0.0.1:38001/mcp",ipv6="http://[::1]:38001/team/mcp";
 assert.equal(validateLocalMcpCatalogueEndpoint(ipv4),ipv4);
 assert.equal(validateLocalMcpCatalogueEndpoint(ipv6),ipv6);
 const rejected=["http://localhost:38001/mcp","http://127.000.0.1:38001/mcp","http://127.1:38001/mcp","http://127.0.0.2:38001/mcp","http://0x7f000001:38001/mcp","http://[::ffff:127.0.0.1]:38001/mcp","https://127.0.0.1:38001/mcp","http://private.invalid:38001/mcp","http://192.168.1.1:38001/mcp","http://[0:0:0:0:0:0:0:1]:38001/mcp","http://127.0.0.1:443/mcp","http://127.0.0.1:038001/mcp","http://user:pass@127.0.0.1:38001/mcp",ipv4+"?api_key=abc",ipv4+"#foo",ipv4+"&token=secret",ipv4+"/../other",ipv4+"/%2e%2e/other",ipv4+"//other",ipv4+"\n"];
 for(const endpoint of rejected)assert.throws(()=>validateLocalMcpCatalogueEndpoint(endpoint),{code:"local_mcp_endpoint_invalid"});
 const service=await fixture(()=>{throw Error("must not connect");});
 try{
   for(const changed of [{confirmed:false},{approvedEndpoint:service.endpoint+"/other"},{headers:{Authorization:"Bearer hidden"}},{scopeCurrent:()=>false}]){
     await assert.rejects(fetchLocalMcpCatalogue(approved(service.endpoint,changed)));
   }
   assert.deepEqual(service.messages,[]);
 }finally{await service.close();}
});

test("only three fixed POSTs, bounded first-page names and counts; no headers, instructions, values or tool calls",async()=>{
 const service=await fixture((_req,res,payload)=>{
   if(payload.method==="initialize")return initialize(res);
   if(payload.method==="notifications/initialized")return announce(res);
   if(payload.method==="tools/list")return json(res,{jsonrpc:"2.0",id:2,result:{tools:[
      row("project_summary",{param:{type:"string",default:"private fixture payload"}}),row("read.me"),
      row("duplicate"),row("duplicate"),row("credential:unsafe"),row("ghp_"+"l".repeat(26)),
      row("xss<script>"),{name:"invalid-schema",inputSchema:{type:["string"]}},
   ],nextCursor:"private-opaque-cursor"}});
   res.writeHead(500).end();
 });
 try{
   let checks=0;
   const result=await fetchLocalMcpCatalogue(approved(service.endpoint,{scopeCurrent:()=>{checks++;return true;}}));
   assert.deepEqual(result,{tools:[{name:"project_summary",inputPropertyCount:1},{name:"read.me",inputPropertyCount:0}],truncated:true});
   assert.equal(checks,4);
   assert.deepEqual(service.messages.map(x=>x.payload.method),["initialize","notifications/initialized","tools/list"]);
   for(const {url,method,headers} of service.messages){
     assert.equal(url,"/mcp");assert.equal(method,"POST");
     for(const key of ["authorization","cookie","proxy-authorization","origin","referer","mcp-session-id","x-forwarded-for"])assert.equal(headers[key],undefined);
   }
   assert.deepEqual(service.messages[0].payload.params.capabilities,{});
   assert.equal(service.messages[0].headers["mcp-protocol-version"],undefined);
   assert.equal(service.messages[1].headers["mcp-protocol-version"],version);
   assert.deepEqual(service.messages[2].payload.params,{});
   assert.doesNotMatch(JSON.stringify(result),/private|untrusted|opaque|script|duplicate|credential/);
 }finally{await service.close();}
});

test("no redirects, session IDs, authentication challenges, SSE, or oversized results",async()=>{
 const destination=await fixture(()=>{throw Error("redirect reached destination");});
 try{
   const cases=[
     ["local_mcp_redirect_forbidden",res=>res.writeHead(307,{Location:destination.endpoint}).end()],
     ["local_mcp_stateful_or_authenticated",res=>json(res,{},{"Mcp-Session-Id":"opaque-private-session"})],
     ["local_mcp_stateful_or_authenticated",res=>res.writeHead(401,{"WWW-Authenticate":"Bearer realm=local"}).end()],
     ["local_mcp_json_required",res=>res.writeHead(200,{"Content-Type":"text/event-stream"}).end("data: private\n\n")],
     ["local_mcp_response_limit",res=>res.writeHead(200,{"Content-Type":"application/json"}).end(" ".repeat(50000))],
     ["local_mcp_protocol_invalid",res=>initialize(res,999)],
   ];
   for(const [code,respond] of cases){
     const service=await fixture((_req,res)=>respond(res));
     try{
       await assert.rejects(fetchLocalMcpCatalogue(approved(service.endpoint)),{code});
       assert.equal(service.messages.length,1);
     }finally{await service.close();}
   }
   assert.equal(destination.messages.length,0);
 }finally{await destination.close();}
});

test("scope loss or cancellation between requests stops the remaining catalogue exchange",async()=>{
 let owns=true;
 const revoked=await fixture((_req,res)=>{owns=false;initialize(res);});
 try{
   await assert.rejects(fetchLocalMcpCatalogue(approved(revoked.endpoint,{scopeCurrent:()=>owns})),{code:"local_mcp_scope_ended"});
   assert.equal(revoked.messages.length,1);
 }finally{await revoked.close();}
 const cancel=new AbortController();
 const interrupted=await fixture(()=>cancel.abort());
 try{
   await assert.rejects(fetchLocalMcpCatalogue(approved(interrupted.endpoint,{signal:cancel.signal})),{code:"local_mcp_preview_interrupted"});
   assert.equal(interrupted.messages.length,1);
 }finally{await interrupted.close();}
});
