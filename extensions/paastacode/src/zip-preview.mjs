import {inflateRawSync,crc32} from "node:zlib";
const kb=1024, scanLimit=18000, perFile=8*1024*kb, textLimit=88*kb, entryTextLimit=20*kb;
const malformed=()=>Error("ZIP قابل خواندن نیست؛ آرشیو سالم و تک‌قسمتی انتخاب کن.");
const textDecoder=new TextDecoder("utf-8",{fatal:true});
const displayable=/\.(?:txt|log|out|err|md|json|jsonl|ndjson|yaml|yml|xml|csv|tsv|toml|ini|cfg|conf|properties|js|mjs|cjs|ts|jsx|tsx|css|scss|html|py|go|rs|cs|java|kt|c|h|cpp|sh|ps1|sql|dart|php|rb|lua)(?:\.[0-9]+)?$/i;
const blocked=/^(?:\.env(?:\..*)?|\.npmrc|\.pypirc|\.netrc|\.git|node_modules|__MACOSX|id_(?:rsa|ed25519|ecdsa)(?:\..*)?|.*(?:private.?key|credentials?|secrets?)(?:\..*)?|.+\.(?:pem|pfx|p12|key))$/i;
const safePath=name=>name.length<=280&&!/[\x00-\x1f\x7f\\:\u202a-\u202e\u2066-\u2069]/u.test(name)&&name.split("/").every(p=>p&&p!=="."&&p!==".."&&!blocked.test(p));
const isLog=name=>/\.(?:log|out|err|jsonl|ndjson)(?:\.[0-9]+)?$/i.test(name)||/(?:debug|diagnostic|error|trace|report|log)[-_./]/i.test(name);
const fileRank=e=>isLog(e.name)?0:/(?:^|\/)(?:README(?:\.[^/]+)?|package\.json|Cargo\.toml|go\.mod)$/i.test(e.name)?1:2;
function entries(bytes,work){
  let end=-1;
  for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--)if(bytes.readUInt32LE(i)===0x06054b50&&i+22+bytes.readUInt16LE(i+20)===bytes.length){end=i;break;}
  if(end<0||bytes.readUInt16LE(end+4)||bytes.readUInt16LE(end+6))throw malformed();
  const count=bytes.readUInt16LE(end+10),size=bytes.readUInt32LE(end+12),start=bytes.readUInt32LE(end+16);
  if(count!==bytes.readUInt16LE(end+8)||start+size!==end)throw malformed();
  const remaining=Math.max(0,work?.entries??scanLimit);
  const scan=Math.min(count,scanLimit,remaining);
  if(work)work.entries-=scan;
  const kept=[],seen=new Set();let offset=start;
  for(let i=0;i<scan;i++){
    if(offset+46>end||bytes.readUInt32LE(offset)!==0x02014b50)throw malformed();
    const flags=bytes.readUInt16LE(offset+8),method=bytes.readUInt16LE(offset+10),sum=bytes.readUInt32LE(offset+16),compressed=bytes.readUInt32LE(offset+20),size=bytes.readUInt32LE(offset+24),nameLength=bytes.readUInt16LE(offset+28),extAttrs=bytes.readUInt32LE(offset+38),local=bytes.readUInt32LE(offset+42);
    const raw=bytes.subarray(offset+46,offset+46+nameLength);
    offset+=46+nameLength+bytes.readUInt16LE(offset+30)+bytes.readUInt16LE(offset+32);
    if(offset>end)throw malformed();
    let name;try{name=textDecoder.decode(raw);}catch{continue;}
    if(!safePath(name)||seen.has(name)||(extAttrs>>>28)===0xa||(flags&0x41))continue;
    seen.add(name);
    kept.push({name,raw,method,sum,size,compressed,local,start});
  }
  if(scan===count&&offset!==end)throw malformed();
  return {kept,count};
}
function content(bytes,e){
  if(e.size===0||e.size>perFile||![0,8].includes(e.method)||e.local+30>e.start||bytes.readUInt32LE(e.local)!==0x04034b50)return "";
  const nameLength=bytes.readUInt16LE(e.local+26),off=e.local+30+nameLength+bytes.readUInt16LE(e.local+28);
  if(off+e.compressed>e.start||!bytes.subarray(e.local+30,e.local+30+nameLength).equals(e.raw)||e.method!==bytes.readUInt16LE(e.local+8)||(bytes.readUInt16LE(e.local+6)&0x41))return "";
  try{
    const raw=bytes.subarray(off,off+e.compressed);
    const out=e.method===8?inflateRawSync(raw,{maxOutputLength:e.size}):raw;
    if(out.length!==e.size||crc32(out)!==e.sum)return "";
    const hasUtf16LE=out[0]===255&&out[1]===254,hasUtf16BE=out[0]===254&&out[1]===255;
    const text=(hasUtf16LE||hasUtf16BE?new TextDecoder(hasUtf16LE?"utf-16le":"utf-16be",{fatal:true}):textDecoder).decode(out);
    if(text.includes("\0"))return "";
    return /[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text)?text.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g,"").replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g,""):text;
  }catch{return "";}
}
// Cut only between Unicode scalars. Both halves of a surrogate pair
// represent one character, including when a diagnostic keeps the log tail.
function scalarBoundary(value,offset,direction){
  if(offset>0&&offset<value.length){
    const previous=value.charCodeAt(offset-1),next=value.charCodeAt(offset);
    if(previous>=0xd800&&previous<=0xdbff&&next>=0xdc00&&next<=0xdfff)return offset+direction;
  }
  return offset;
}
export function archivePreview(bytes,{budget=textLimit,work}={}){
  if(budget<180)return "برای این ZIP متنی در ظرفیت این درخواست جا نشد.";
  const {kept,count}=entries(bytes,work);
  const items=kept.filter(e=>displayable.test(e.name)||/(?:^|\/)(?:README|Makefile|Dockerfile|CHANGELOG)$/i.test(e.name)).sort((a,b)=>fileRank(a)-fileRank(b)||a.name.length-b.name.length);
  const excerpts=[],names=[];
  const pathBudget=Math.min(10000,Math.floor(budget/5));
  let nameChars=0;
  for(const entry of kept){
    const len=JSON.stringify(entry.name).length+1;
    if(names.length>=180||nameChars+len>pathBudget)break;
    names.push(entry.name);nameChars+=len;
  }
  let left=Math.max(0,budget-nameChars-135), inspected=0, attemptedBytes=0;
  for(const entry of items){
    if(excerpts.length>=18||left<120||inspected>=50||attemptedBytes>=40*1024*kb)break;
    if(entry.size>perFile||work&&entry.size>work.bytes)continue;
    inspected++;attemptedBytes+=entry.size;
    if(work)work.bytes-=entry.size;
    const value=content(bytes,entry);
    if(!value)continue;
    const max=Math.min(left,entryTextLimit);
    const pack=chars=>{
      const partial=value.length>chars;
      const head=n=>value.slice(0,scalarBoundary(value,n,-1));
      const tail=n=>value.slice(scalarBoundary(value,value.length-n,1));
      const sample=!partial?value:isLog(entry.name)?head(Math.floor(chars/5))+"\n[… میانه حذف شد؛ انتهای لاگ …]\n"+tail(Math.max(1,Math.floor(chars*4/5))):head(chars)+"\n[… ادامه حذف شد …]";
      return JSON.stringify({path:entry.name,partial,text:sample});
    };
    let chars=max,line=pack(chars);
    while(line.length+1>left&&chars>32){chars=Math.floor(chars/2);line=pack(chars);}
    if(line.length+1>left)continue;
    left-=line.length+1;
    excerpts.push(line);
  }
  return JSON.stringify({entries:count,listed:names.length,paths:names,previewed:excerpts.length,partial:count!==excerpts.length||excerpts.some(value=>value.includes('"partial":true'))})+"\n"+excerpts.join("\n");
}
