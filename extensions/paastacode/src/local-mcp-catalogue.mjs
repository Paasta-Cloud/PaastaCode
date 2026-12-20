// Reviewed metadata and calculator-only access to a stateless, local JSON MCP
// endpoint. This module is deliberately not a generic MCP transport.
import {request} from "node:http";

const versions=new Set(["2025-03-26","2025-06-18","2025-11-25"]);
const currentVersion="2025-11-25",jsonrpc="2.0";
const maxPayload=48*1024,maxTools=24,maxRows=128,maxConcurrent=4,deadlineMs=6000;
const uri=/^http:\/\/(127\.0\.0\.1|\[::1\]):([1-9]\d{0,4})(\/[A-Za-z0-9._~/-]{1,160})$/;
const keys=["endpoint","approvedEndpoint","confirmed","scopeCurrent","signal"];
const toolName=/^[A-Za-z][A-Za-z0-9_.-]{0,55}$/;
const credentialName=/(?:paasta(?:_ai)?_[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{24,}|github_pat_[A-Za-z0-9_]{24,}|sk-(?:proj-)?[A-Za-z0-9_-]{24,}|xox[baprs]-[A-Za-z0-9-]{18,}|AKIA[A-Z0-9]{16})/;
const record=x=>x!==null&&typeof x==="object"&&!Array.isArray(x)&&[Object.prototype,null].includes(Object.getPrototypeOf(x));
let busy=0;
const fail=(code,status)=>Object.assign(new Error("Local MCP metadata preview is unavailable."),{code,status});

function parseEndpoint(endpoint){
 if(typeof endpoint!=="string"||endpoint.length>192||/[^\x21-\x7e]/.test(endpoint))throw fail("local_mcp_endpoint_invalid",400);
 const parsed=uri.exec(endpoint),port=Number(parsed?.[2]),path=parsed?.[3];
 if(!parsed||!Number.isInteger(port)||port<1024||port>65535||
   path.slice(1).split("/").some(part=>!part||part==="."||part===".."))throw fail("local_mcp_endpoint_invalid",400);
 const ip=parsed[1]==="127.0.0.1"?"127.0.0.1":"::1";
 return {ip,port,path};
}
export function validateLocalMcpCatalogueEndpoint(endpoint){
 parseEndpoint(endpoint);
 return endpoint;
}

function waitWithAbort(fn,signal){
 if(signal.aborted)return Promise.reject(fail("local_mcp_preview_interrupted",409));
 let stop;
 const ended=new Promise((_,reject)=>{
   stop=()=>reject(fail("local_mcp_preview_interrupted",409));
   signal.addEventListener("abort",stop,{once:true});
 });
 return Promise.race([Promise.resolve().then(fn),ended]).finally(()=>signal.removeEventListener("abort",stop));
}

function post(target,body,signal,{notification=false,protocol}={}){
 const data=Buffer.from(JSON.stringify(body));
 return new Promise((resolve,reject)=>{
   let settled=false,res,bytes=0,chunks=[];
   const unavailable=code=>fail(code||"local_mcp_transport_unavailable",502);
   function finish(error,value){
     if(settled)return;
     settled=true;
     chunks=[];
     if(error){res?.destroy();req.destroy();reject(error);}
     else resolve(value);
   }
   const req=request({
     hostname:target.ip,port:target.port,path:target.path,
     method:"POST",family:target.ip==="::1"?6:4,agent:false,signal,maxHeaderSize:4096,
     // Numeric hosts do not use lookup. Treat any unexpected lookup as denial.
     lookup(_hostname,_options,callback){callback(unavailable("local_mcp_dns_forbidden"));},
     headers:{Accept:"application/json","Content-Type":"application/json","Content-Length":String(data.length),
       ...(protocol?{"MCP-Protocol-Version":protocol}:{})},
   },incoming=>{
     res=incoming;
     if(res.socket.remoteAddress!==target.ip)return finish(unavailable("local_mcp_remote_address_mismatch"));
     if(res.headers["mcp-session-id"]!==undefined||res.headers["set-cookie"]!==undefined||
        res.headers["www-authenticate"]!==undefined)return finish(unavailable("local_mcp_stateful_or_authenticated"));
     if(res.headers.location!==undefined||res.statusCode>=300&&res.statusCode<400)
       return finish(unavailable("local_mcp_redirect_forbidden"));
     const expected=notification?202:200;
     if(res.statusCode!==expected)return finish(unavailable("local_mcp_http_rejected"));
     if(res.headers["content-encoding"]!==undefined||
        !notification&&!/^application\/json(?:\s*;\s*charset\s*=\s*(?:"utf-8"|utf-8))?$/i.test(res.headers["content-type"]??""))
       return finish(unavailable("local_mcp_json_required"));
     if(res.headers["content-length"]!==undefined&&(!/^\d{1,8}$/.test(res.headers["content-length"])||
        Number(res.headers["content-length"])>(notification?0:maxPayload)))
       return finish(unavailable("local_mcp_response_limit"));
     res.on("data",chunk=>{
       if(settled)return;
       bytes+=chunk.length;
       if(bytes>(notification?0:maxPayload))return finish(unavailable("local_mcp_response_limit"));
       chunks.push(chunk);
     });
     res.on("error",()=>finish(unavailable()));
     res.on("aborted",()=>finish(unavailable()));
     res.on("end",()=>{
       if(settled)return;
       if(notification)return finish(null,null);
       try{
         const value=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(Buffer.concat(chunks,bytes)));
         finish(null,value);
       }catch{return finish(unavailable("local_mcp_json_required"));}
     });
   });
   req.on("error",()=>finish(signal.aborted?fail("local_mcp_preview_interrupted",409):unavailable()));
   req.end(data);
 });
}
function rpcResult(response,id){
 if(!record(response)||response.jsonrpc!==jsonrpc||response.id!==id||!record(response.result)||
   Object.hasOwn(response,"error")||Object.hasOwn(response,"method"))throw fail("local_mcp_protocol_invalid",502);
 return response.result;
}

function projectTools(result){
 if(!Array.isArray(result.tools)||result.tools.length>2048||
   (Object.hasOwn(result,"nextCursor")&&typeof result.nextCursor!=="string"))throw fail("local_mcp_protocol_invalid",502);
 const rows=result.tools.slice(0,maxRows),seen=new Map(),output=[];
 let truncated=rows.length!==result.tools.length||!!result.nextCursor;
 // Duplicate tool names cannot be safely disambiguated. Never surface either.
 for(const row of result.tools)if(record(row)&&typeof row.name==="string"&&toolName.test(row.name))
   seen.set(row.name,1+(seen.get(row.name)||0));
 for(const row of rows){
   const schema=row?.inputSchema,props=schema?.properties;
   if(!record(row)||typeof row.name!=="string"||!toolName.test(row.name)||credentialName.test(row.name)||
     seen.get(row.name)!==1||!record(schema)||schema.type!=="object"||
     (props!==undefined&&!record(props))||output.length>=maxTools){truncated=true;continue;}
   const inputPropertyCount=Object.keys(props??{}).length;
   if(inputPropertyCount>128){truncated=true;continue;}
   output.push({name:row.name,inputPropertyCount});
 }
 return {tools:output,truncated};
}

const calculatorTools=new Set(["add","sum"]);
const operandLimit=1_000_000;
const finite=(value,limit)=>typeof value==="number"&&Number.isFinite(value)&&Math.abs(value)<=limit&&!Object.is(value,-0);
export function validateLocalMcpCalculatorValues(input){
 if(!record(input)||Object.keys(input).sort().join(",")!=="a,b,tool"||!calculatorTools.has(input.tool)||
   !finite(input.a,operandLimit)||!finite(input.b,operandLimit))throw fail("local_mcp_calculator_values_invalid",400);
 return {tool:input.tool,a:input.a,b:input.b};
}
function verifiedCalculator(list,tool,a,b){
 if(!Array.isArray(list.tools)||list.tools.length>2048||Object.hasOwn(list,"nextCursor"))return false;
 const matches=list.tools.filter(row=>record(row)&&row.name===tool);
 if(matches.length!==1)return false;
 const input=matches[0].inputSchema;
 const validProp=(row,value)=>record(row)&&Object.keys(row).every(key=>["type","description","title"].includes(key))&&
   (row.type==="number"||row.type==="integer"&&Number.isSafeInteger(value));
 if(!record(input)||Object.keys(input).some(key=>!["type","properties","required","additionalProperties","description","title","$schema"].includes(key))||
    input.type!=="object"||input.additionalProperties!==false||!Array.isArray(input.required)||input.required.length!==2||
    !input.required.includes("a")||!input.required.includes("b")||!record(input.properties)||Object.keys(input.properties).sort().join(",")!=="a,b")return false;
 return validProp(input.properties.a,a)&&validProp(input.properties.b,b);
}
function calculatorValue(result,a,b){
 const malformed=()=>fail("local_mcp_calculator_result_invalid",502);
 if(Object.hasOwn(result,"isError")&&result.isError!==false)throw malformed();
 let value;
 if(Object.hasOwn(result,"structuredContent")){
   const content=result.structuredContent;
   if(!record(content)||Object.keys(content).join(",")!=="value")throw malformed();
   value=content.value;
 }else{
   if(!Array.isArray(result.content)||result.content.length!==1||result.content[0]?.type!=="text"||
      typeof result.content[0].text!=="string"||result.content[0].text.length>64)throw malformed();
   const text=result.content[0].text.trim();
   if(!/^-?(?:0|[1-9]\d{0,6})(?:\.\d{1,20})?(?:e[+-]?\d{1,3})?$/i.test(text))throw malformed();
   value=Number(text);
 }
 const expected=a+b,margin=Math.max(Math.abs(expected),Math.abs(value))*Number.EPSILON;
 if(!finite(value,operandLimit*2)||Math.abs(value-expected)>margin)throw malformed();
 return {value};
}

// The trusted caller obtains approval for a registered endpoint independently
// of model/user prompt text. Never accept arbitrary headers, URL options or
// alternative RPC methods supplied by a caller.
export function fetchLocalMcpCatalogue(input){return fetchApproved(input);}
export function fetchLocalMcpCalculator(input){return fetchApproved(input,true);}
async function fetchApproved(input,calculator=false){
 const fields=calculator?[...keys,"tool","a","b"]:keys;
 if(!record(input)||Object.keys(input).some(k=>!fields.includes(k))||Object.getOwnPropertySymbols(input).length||
   input.confirmed!==true||typeof input.scopeCurrent!=="function"||typeof input.endpoint!=="string"||
   input.endpoint!==input.approvedEndpoint||input.signal!==undefined&&!(input.signal instanceof AbortSignal))
   throw fail("local_mcp_review_required",403);
 const target=parseEndpoint(input.endpoint);
 const args=calculator?validateLocalMcpCalculatorValues({tool:input.tool,a:input.a,b:input.b}):null;
 if(busy>=maxConcurrent)throw fail("local_mcp_preview_busy",409);
 const deadline=AbortSignal.timeout(deadlineMs);
 const signal=input.signal?AbortSignal.any([input.signal,deadline]):deadline;
 const scopeCurrent=input.scopeCurrent;
 async function check(){
   const current=await waitWithAbort(scopeCurrent,signal).catch(()=>false);
   if(current!==true||signal.aborted)throw fail("local_mcp_scope_ended",409);
 }
 busy++;
 try{
   await check();
   const open=rpcResult(await post(target,{
       jsonrpc,id:1,method:"initialize",params:{protocolVersion:currentVersion,capabilities:{},
          clientInfo:{name:calculator?"paastacode-local-calculator":"paastacode-local-catalogue-review",version:"1.0.0"}}
     },signal),1);
   const protocol=open.protocolVersion;
   if(!versions.has(protocol)||!record(open.capabilities)||!record(open.capabilities.tools))
     throw fail("local_mcp_tools_not_advertised",502);
   await check();
   await post(target,{jsonrpc,method:"notifications/initialized"},signal,{notification:true,protocol});
   await check();
   const list=rpcResult(await post(target,{jsonrpc,id:2,method:"tools/list",params:{}},signal,{protocol}),2);
   await check();
   if(!calculator)return projectTools(list);
   if(!verifiedCalculator(list,args.tool,args.a,args.b))throw fail("local_mcp_calculator_not_verified",422);
   const reply=rpcResult(await post(target,{jsonrpc,id:3,method:"tools/call",params:{
     name:args.tool,arguments:{a:args.a,b:args.b},
   }},signal,{protocol}),3);
   await check();
   return calculatorValue(reply,args.a,args.b);
 }finally{busy--;}
}
