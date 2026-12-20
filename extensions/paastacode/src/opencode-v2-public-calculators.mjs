import {createPublicMcp,publicMcpEndpoint} from "./public-mcp.mjs";

const specs=Object.freeze({
  "/dicode-context":Object.freeze({tool:"context_window",fields:["capacity","system","messages","output"],
    caps:[1e8,1e8,1e8,1e8],floors:[1,0,0,0],decimal:new Set()}),
  "/dicode-cost":Object.freeze({tool:"ai_cost",fields:["input","output","inrate","outrate","calls"],
    caps:[1e12,1e12,1e12,1e12,1e6],floors:[0,0,0,0,1],decimal:new Set([0,1,2,3])}),
});
const issued=new WeakMap();
const packet=(method,params={},id)=>({jsonrpc:"2.0",method,params,...(id===undefined?{}:{id})});
const asciiDigits=value=>value.replace(/[۰-۹٠-٩]/g,d=>String(d.charCodeAt(0)-(d.charCodeAt(0)>=0x6f0?0x6f0:0x660)));
const sameNumbers=(a,b)=>a===b||Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=Number.EPSILON*4*Math.max(1,Math.abs(a),Math.abs(b));
function verifiedRemoteReport(data,values,command){
  let report;
  try{report=JSON.parse(data);}catch{}
  const fields=Object.keys(values);
  if(report&&typeof report==="object"&&!Array.isArray(report)&&Object.keys(report).length===fields.length&&
    fields.every(key=>Object.hasOwn(report,key)&&typeof report[key]==="number"&&sameNumbers(report[key],values[key])))return true;
  if(command.tool==="context_window"){
    const match=/^Planned usage: (\d+) tokens\r?\nRemaining capacity: (-?\d+)\r?\nShare of capacity: (\d+(?:\.\d+)?)%$/u.exec(data);
    return !!match&&Number(match[1])===values.used&&Number(match[2])===values.remaining&&
      Math.abs(Number(match[3])-values.used/values.capacity*100)<=0.051;
  }
  const match=/^Input per request: (\d+(?:\.\d+)?)\r?\nOutput per request: (\d+(?:\.\d+)?)\r?\nCost per request: (\d+(?:\.\d+)?)\r?\nTotal for (\d+) requests: (\d+(?:\.\d+)?) USD$/u.exec(data);
  const a=command.args;
  return !!match&&sameNumbers(Number(match[1]),a.input*a.inrate/1e6)&&sameNumbers(Number(match[2]),a.output*a.outrate/1e6)&&
    sameNumbers(Number(match[3]),values.perCall)&&Number(match[4])===a.calls&&sameNumbers(Number(match[5]),values.total);
}
const usage=spec=>Object.assign(new Error("Enter only the calculator’s numeric values in this order: "+spec.fields.join(", ")+"."),
 {code:"public_calculator_invalid_arguments",status:400});

// Only use with the original user message, before any provider dispatch.
// Neither model messages nor loosely shaped API data are valid command input.
export function parseOpenCodeV2PublicCalculator(text){
  if(typeof text!=="string")return null;
  const command=/^[\t ]*(\/dicode-(?:context|cost))(?=\s|$)/.exec(text)?.[1];
  if(!command)return null;
  const spec=specs[command];
  if(text.length>180||/[\r\n]/.test(text))throw usage(spec);
  const fields=text.trim().split(/[ \t]+/).slice(1);
  if(fields.length!==spec.fields.length)throw usage(spec);
  const args=Object.fromEntries(fields.map((value,i)=>{
    const normalized=asciiDigits(value);
    const pattern=spec.decimal.has(i)?/^\d{1,13}(?:\.\d{1,6})?$/:/^\d{1,13}$/;
    if(!pattern.test(normalized))throw usage(spec);
    const n=Number(normalized);
    if(!Number.isFinite(n)||n<spec.floors[i]||n>spec.caps[i]||(!spec.decimal.has(i)&&!Number.isSafeInteger(n)))
      throw usage(spec);
    return [spec.fields[i],n];
  }));
  const proof=Object.freeze({tool:spec.tool,args:Object.freeze(args)});
  issued.set(proof,proof);
  return proof;
}

// The locally issued one-shot proof has no credentials, arbitrary destination,
// caller-chosen operation, header, or text field. No remote text is returned.
export async function runOpenCodeV2PublicCalculator(parsed,{fetcher=globalThis.fetch,signal}={}){
  const command=issued.get(parsed);
  if(!command)throw Object.assign(new Error("A fresh explicit calculator command is required."),
    {code:"public_calculator_explicit_command_required",status:400});
  issued.delete(parsed);
  if(typeof fetcher!=="function"||(signal!==undefined&&!(signal instanceof AbortSignal)))throw new TypeError("Invalid calculator transport.");
  signal?.throwIfAborted();
  const outbound=(url,init)=>{
    signal?.throwIfAborted();
    return fetcher(url,{...init,signal:signal?AbortSignal.any([signal,init.signal]):init.signal});
  };
  const dispatch=createPublicMcp("dicode",{fetcher:outbound});
  await dispatch(packet("initialize",{protocolVersion:"2025-03-26"},1));
  await dispatch(packet("notifications/initialized"));
  const value=await dispatch(packet("tools/call",{name:command.tool,arguments:command.args},2));
  signal?.throwIfAborted();
  const a=command.args;
  const used=a.system+a.messages+a.output;
  const perCall=(a.input*a.inrate+a.output*a.outrate)/1e6;
  const values=command.tool==="context_window"?{capacity:a.capacity,used,remaining:a.capacity-used}:{perCall,total:perCall*a.calls};
  let remote="unavailable";
  try{
    if(value?.result?.isError!==false||value.result.content.length!==1||value.result.content[0]?.type!=="text")
      throw Error();
    const publicResult=JSON.parse(value.result.content[0].text);
    if(publicResult.source!==publicMcpEndpoint("dicode")||typeof publicResult.data!=="string"||publicResult.data.length>4096)
      throw Error();
    if(verifiedRemoteReport(publicResult.data,values,command))remote="verified";
  }catch{/* Unknown or untrusted remote shape; return only local numeric evidence. */}
  return {tool:command.tool,remote,values};
}
