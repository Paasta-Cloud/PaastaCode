import {isAbsolute,normalize} from "node:path";

const query=new Map([["parentID","null"],["archived","false"],["order","desc"],["limit","500"]]);
const idPattern=/^ses_[A-Za-z0-9]{1,120}$/;
const pathKey=path=>process.platform==="win32"?normalize(path).toLowerCase():normalize(path);
const validTime=time=>Number.isSafeInteger(time)&&time>=0;

export function isRuneReadIndexRequest({method,url}={}){
 return method==="GET"&&url?.pathname==="/api/session"&&url.searchParams.size===query.size&&
   [...query].every(([key,want])=>url.searchParams.getAll(key).length===1&&url.searchParams.get(key)===want);
}
// These rows must already have passed the application's visibility and ownership filtering.
export function runeReadIndex(rows,workspace){
 if(!Array.isArray(rows)||typeof workspace!=="string"||!isAbsolute(workspace))throw new TypeError("Invalid Rune index input");
 const key=pathKey(workspace),seen=new Set(),data=[];
 for(const item of rows){
  if(typeof item?.id!=="string"||!idPattern.test(item.id)||seen.has(item.id)||
     typeof item.title!=="string"||![...item.title].length||[...item.title].length>256||
     /[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/u.test(item.title)||
     typeof item.directory!=="string"||!isAbsolute(item.directory)||pathKey(item.directory)!==key||
     item.parentID!=null||item.archived===true||item.time?.archived!=null||
     !validTime(item.time?.created)||!validTime(item.time.updated)||item.time.updated<item.time.created)continue;
  seen.add(item.id);
  data.push({id:item.id,title:item.title,location:{directory:workspace},time:{created:item.time.created,updated:item.time.updated}});
 }
 data.sort((a,b)=>b.time.updated-a.time.updated||a.id.localeCompare(b.id));
 return {data:data.slice(0,500),cursor:{next:null}};
}

