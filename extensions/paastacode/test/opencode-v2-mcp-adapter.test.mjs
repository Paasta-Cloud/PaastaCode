import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {withOpenCodeV2Lab} from "../src/opencode-v2-lab.mjs";
import {createOpenCodeV2McpAdapter} from "../src/opencode-v2-mcp-adapter.mjs";

test("the v2 MCP adapter only lists names present in trusted local configuration",async()=>{
 const entries=[{name:"existing",status:{status:"connected"},title:"SECRET"},
  {name:"disabled",status:{status:"disabled"}},{name:"private",status:{status:"failed",error:"SECRET"}},
  {name:"needs",status:{status:"needs_auth",error:"SECRET"}},{name:"pending",status:{status:"pending"}},
  {name:"bad",status:"connected"},{name:"unexpected",status:{status:"connected"}}];
 let requests=0,status=200,body={data:entries};
 const transport={async request(path,opts){
   requests++;assert.equal(path,"/api/mcp");assert.deepEqual(opts,{method:"GET"});return {status,data:body};
 }};
 assert.throws(()=>createOpenCodeV2McpAdapter(transport,["../no"]),/configured/);
 assert.throws(()=>createOpenCodeV2McpAdapter(transport,["existing","existing"]),/configured/);
 assert.deepEqual(await createOpenCodeV2McpAdapter(transport,[]).status(),{});
 assert.equal(requests,0);
 const mcp=createOpenCodeV2McpAdapter(transport,["existing","disabled","private","needs","pending","bad","missing"]);
 assert.deepEqual(await mcp.status(),{existing:{status:"connected"},disabled:{status:"disabled"},private:{status:"failed"},
   needs:{status:"needs_auth"},pending:{status:"pending"},bad:{status:"unavailable"},missing:{status:"unavailable"}});
 status=401;await assert.rejects(mcp.status(),{status:401,route:"GET /api/mcp"});
 status=200;body={data:[entries[0],entries[0]]};await assert.rejects(mcp.status(),/Ambiguous/);
 body=entries;await assert.rejects(mcp.status(),/envelope/);
});
const candidate=process.env.PAASTACODE_V2_LAB_BINARY;
test("official native 2.6.6 lists an existing synthetic MCP and leaves a configured disabled server untouched",{skip:!candidate,timeout:45000},async()=>{
 const observed=[];
 const fixture=createServer(async(req,res)=>{
   const send=(status,body)=>{res.writeHead(status,{"Content-Type":"application/json"});res.end(body===undefined?undefined:JSON.stringify(body));};
   if(req.method!=="POST")return send(405);
   let text="";for await(const chunk of req)text+=chunk;
   const body=JSON.parse(text);
   observed.push({path:req.url,method:body.method,auth:req.headers.authorization});
   if(req.url!=="/fixture")return send(404);
   const answer=result=>send(200,{jsonrpc:"2.0",id:body.id,result});
   if(body.method==="initialize")return answer({protocolVersion:body.params.protocolVersion,serverInfo:{name:"Synthetic",title:"PRIVATE",version:"0.1.0"},capabilities:{tools:{}}});
   if(body.method==="notifications/initialized")return send(202);
   if(body.method==="tools/list")return answer({tools:[]});
   send(200,{jsonrpc:"2.0",id:body.id,error:{code:-32601,message:"Not available"}});
 });
 await new Promise(resolve=>fixture.listen(0,"127.0.0.1",resolve));
 const origin="http://127.0.0.1:"+fixture.address().port;
 try{
   const remote=path=>({type:"remote",url:origin+path,protocol:"legacy",oauth:false,timeout:{startup:3000,catalog:3000}});
   await withOpenCodeV2Lab(candidate,async(lab)=>{
     const mcp=createOpenCodeV2McpAdapter(lab,["fixture","never","missing"]);
     let state;
     for(let i=0;i<20;i++){state=await mcp.status();if(state.fixture.status==="connected")break;await new Promise(resolve=>setTimeout(resolve,200));}
     assert.deepEqual(state,{fixture:{status:"connected"},never:{status:"disabled"},missing:{status:"unavailable"}});
     assert.equal((await lab.request("/api/mcp")).status,200);
   },{config:{update:"disable",share:"disabled",mcp:{servers:{fixture:remote("/fixture"),never:{...remote("/disabled"),disabled:true}}}}});
   assert(observed.some(row=>row.method==="initialize"));
   assert(observed.every(row=>row.path==="/fixture"&&row.method!=="tools/call"&&!row.auth));
 }finally{fixture.closeAllConnections();await new Promise(resolve=>fixture.close(resolve));}
});
