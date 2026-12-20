import {crc32} from "node:zlib";
import {serializeProviderStructure} from "./provider-diagnostics.mjs";

const schema="paastacode.provider-support.v1";
const str=(v,re)=>typeof v==="string"&&re.test(v)?v:null;
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const utc=v=>str(v,/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/)&&
  Number.isFinite(Date.parse(v))&&new Date(v).toISOString()===v?v:null;
const tag=(v,list)=>list.includes(v)?v:null;
const count=(v,m=1e9)=>Number.isSafeInteger(v)&&v>=0&&v<=m?v:null;
function receipt(row,allowedModels){
  if(!row||typeof row!=="object")return null;
  const model=str(row.model,/^[a-zA-Z0-9._:/-]{1,160}$/);
  const transport=tag(row.transport,["chat","responses"]);
  return {requestUtc:utc(row.requestUtc),providerResponseUtc:utc(row.providerResponseUtc),
    model:model&&allowedModels?.has(model)?model:null,transport,
    endpoint:transport==="chat"?"/chat/completions":transport==="responses"?"/responses":null,
    httpStatus:row.httpStatus>=100?count(row.httpStatus,599):null,
    outcome:tag(row.outcome,["response","transport-error","stream-error"]),
    requestId:str(row.requestId,uuid),diagnosticId:str(row.diagnosticId,uuid),
    streamEnd:tag(row.streamEnd,["complete","done-only","finish-only","in-band-error","socket-closed","incomplete","invalid-tool-input","framing-incomplete","missing-terminal"]),
    streamFinish:tag(row.streamFinish,["stop","length","tool_calls","function_call","content_filter","completed","cancelled","failed","incomplete"]),
    streamEvents:count(row.streamEvents),requestBytes:count(row.shape?.bytes)};
}
function storedZip(files){
  const local=[],central=[];let offset=0,centralSize=0;
  for(const [name,text] of files){
    const key=Buffer.from(name),data=Buffer.from(text),sum=crc32(data);
    const head=Buffer.alloc(30),entry=Buffer.alloc(46);
    head.writeUInt32LE(0x04034b50);head.writeUInt16LE(20,4);head.writeUInt16LE(33,12);
    head.writeUInt32LE(sum,14);head.writeUInt32LE(data.length,18);head.writeUInt32LE(data.length,22);head.writeUInt16LE(key.length,26);
    entry.writeUInt32LE(0x02014b50);entry.writeUInt16LE(20,4);entry.writeUInt16LE(20,6);entry.writeUInt16LE(33,14);
    entry.writeUInt32LE(sum,16);entry.writeUInt32LE(data.length,20);entry.writeUInt32LE(data.length,24);
    entry.writeUInt16LE(key.length,28);entry.writeUInt32LE(offset,42);
    local.push(head,key,data);central.push(entry,key);offset+=head.length+key.length+data.length;centralSize+=entry.length+key.length;
  }
  const end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(files.length,8);end.writeUInt16LE(files.length,10);
  end.writeUInt32LE(centralSize,12);end.writeUInt32LE(offset,16);return Buffer.concat([...local,...central,end]);
}
const pretty=value=>JSON.stringify(value,null,2)+"\n";
export function buildProviderSupportBundle(report,{synthetic=false,allowedModels}={}){
  if(report?.schema!==schema||!report.focus)throw new TypeError("A scoped PaastaCode support report is required.");
  const focus=receipt(report.focus,allowedModels),previousSuccessful=receipt(report.previousSuccessful,allowedModels);
  const files=[["receipts.json",pretty({schema:"paastacode.provider-support-bundle.v1",focus,previousSuccessful})],
    ["README.txt","Observed diagnostic metadata only; missing IDs or markers do not establish cause or billing.\nSynthetic examples are illustrative, not the original request, and are not submitted.\n"]];
  for(const [name,row] of [["focus",report.focus],["previous",report.previousSuccessful]]){
    const safe=serializeProviderStructure(row?.shape?.requestStructure);
    if(safe)files.push([name+"-request-structure.json",safe]);
  }
  if(synthetic===true){
    const sample={role:"user",content:"Synthetic support fixture."};
    files.push(["synthetic-reproduction.json",pretty({synthetic:true,endpoint:focus.endpoint,
      payload:{model:"fixture-model",...(focus.transport==="responses"?{input:[sample]}:{messages:[sample]}),stream:true}})]);
  }
  return storedZip(files);
}
