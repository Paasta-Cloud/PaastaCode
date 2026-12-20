import {effectiveSkills} from "./default-skills.mjs";
// Resolve explicit composer mentions using trusted per-account integration
// metadata. These hints never activate a connector or grant tool permissions.
const pattern=/(?<![\p{L}\p{N}_.@/-])@(mcp|skill):([a-z0-9]+(?:-[a-z0-9]+)*)(?![a-z0-9_.-])/giu;
const safeName=/^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const safeAlias=/^[a-z0-9_][a-z0-9_-]{1,63}$/;
export function explicitChatMentions(text){
  if(typeof text!=="string")return [];
  // Ignore quoted code; only the person's actual current message is examined.
  let fenced=null;
  const source=text.slice(0,50000).split(/\r?\n/).flatMap(line=>{
    const token=/^[ \t]{0,3}(\x60{3,}|~{3,})(.*)$/u.exec(line);
    if(fenced){
      if(token&&token[1][0]===fenced.char&&token[1].length>=fenced.length&&!token[2].trim())fenced=null;
      return [];
    }
    if(token){fenced={char:token[1][0],length:token[1].length};return [];}
    if(/^(?:[ \t]{4,}|[ \t]*>)/u.test(line))return [];
    return [line.replace(/\x60+[^\r\n\x60]*\x60+/g," ")];
  }).join("\n");
  const entries=[],seen=new Set();
  for(const [,kind,raw] of source.matchAll(pattern)){
    const name=raw.toLowerCase(),type=kind.toLowerCase(),key=type+":"+name;
    if(name.length>64||seen.has(key))continue;
    seen.add(key);entries.push({kind:type,name});if(entries.length>=8)break;
  }
  return entries;
}
export async function chatMentionBinding(text,manager){
  const entries=explicitChatMentions(text);
  if(!entries.length)return null;
  const state=await manager.read(),rows=[];
  const skills=effectiveSkills(state,{cloud:manager.cloud===true});
  const defaults=new Map(manager.defaultMcpEntries?.(state)??[]);
  for(const {kind,name} of entries){
    if(!safeName.test(name))continue;
    if(kind==="skill"&&Object.hasOwn(skills,name)&&skills[name]?.enabled===true){
      rows.push("@skill:"+name+" → skill name "+name);continue;
    }
    const server=state.servers&&Object.hasOwn(state.servers,name)?state.servers[name]:null;
    if(kind==="mcp"&&(server?.enabled===true||(!server&&defaults.get(name)===true))){
      const alias=manager.engineName(name);
      if(typeof alias==="string"&&safeAlias.test(alias)){rows.push("@mcp:"+name+" → registered MCP namespace "+alias);continue;}
    }
    rows.push("@"+kind+":"+name+" → unavailable in this workspace; do not activate or substitute another connection");
  }
  if(!rows.length)return null;
  return {type:"text",synthetic:true,text:"PaastaCode resolved the user's explicit tool selections for this message. Use only if relevant, subject to existing tool permissions and connectivity. A mention is not approval for data transfer or a write action. Do not invent results.\n"+rows.join("\n")};
}
