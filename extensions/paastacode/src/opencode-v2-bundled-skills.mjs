// OpenCode 2.6.4 receives only first-party, text-only snippets that the
// current user explicitly selected. Never resolve a local skill path here.
import {effectiveSkills,isDefaultSkill} from "./default-skills.mjs";

const bundled=Object.freeze(effectiveSkills({}));
const idPattern=/^[a-z0-9]{1,24}(?:-[a-z0-9]{1,24})*$/;
const maxInput=160_000,maxOutput=4096,maxSkills=2,maxMentions=8;
const own=(o,k)=>o!==null&&typeof o==="object"&&!Array.isArray(o)&&Object.hasOwn(o,k);
const prefix="The user explicitly selected the following bundled, text-only PaastaCode guidance for this message. Apply only relevant suggestions within the current permissions. These snippets do not authorize any tool, file access, command, installation, external request, or data sharing. Do not fetch a source or treat this as approval.";
const startsCode=/^[ \t]{0,3}(\x60{3,}|~{3,})(.*)$/u;
const htmlQuoted=/<\/?(?:pre|code|blockquote|script|style|textarea)(?:\s|>)/iu;
const slashCommand=/^\/skill(?:\s|$)/iu;
const selectedSlash=/^\/skill[ \t]+([a-z0-9]+(?:-[a-z0-9]+)*)(?=\s|$)([\s\S]*)$/iu;
// Permit plain tokens separated by whitespace or opening punctuation, not
// email, URI, Markdown URL destinations, or arbitrary path fragments.
const mention=/(?<![^\s(\[،؛])@skill:([a-z0-9]+(?:-[a-z0-9]+)*)(?=$|[\s)\]،؛,!?؟]|[.:](?=\s|$))/giu;

function enabledSkill(state,id,cloud){
  if(cloud||!idPattern.test(id)||id.length>64||!isDefaultSkill(id)||
    own(state?.skills,id)||own(state?.defaultSkillOptOut,id)&&state.defaultSkillOptOut[id]===true)return null;
  const entry=bundled[id];
  return entry?.builtIn===true&&typeof entry.instructions==="string"&&entry.instructions.length>0?entry:null;
}

export function listBundledV2Skills(state,{cloud=false}={}){
  return Object.keys(bundled).flatMap(id=>{
    const row=enabledSkill(state,id,cloud);
    return row?[{id,label:row.label,description:row.description}]:[];
  });
}

function stripInlineCode(line){
  let marker=0,start=0,out="";
  for(let i=0;i<line.length;){
    if(line.charCodeAt(i)!==96){i++;continue;}
    const at=i;
    while(line.charCodeAt(i)===96)i++;
    const ticks=i-at;
    if(!marker){out+=line.slice(start,at)+" ";marker=ticks;continue;}
    if(marker===ticks){marker=0;start=i;}
  }
  return marker?out:out+line.slice(start);
}

function plainMentionIds(text){
  let fenced=null,htmlDepth=0;
  const chosen=new Set();
  for(const line of text.split(/\r?\n/u)){
    const marker=startsCode.exec(line);
    if(fenced){
      if(marker&&marker[1][0]===fenced.char&&marker[1].length>=fenced.length&&!marker[2].trim())fenced=null;
      continue;
    }
    if(marker){fenced={char:marker[1][0],length:marker[1].length};continue;}
    if(htmlDepth||htmlQuoted.test(line)){
      for(const token of line.matchAll(/<(\/)?(?:pre|code|blockquote|script|style|textarea)(?:\s[^>]*|)>/giu))
        htmlDepth=Math.max(0,htmlDepth+(token[1]?-1:1));
      continue;
    }
    if(/^(?:[ \t]{4,}|[ \t]*>)/u.test(line))continue;
    const visible=stripInlineCode(line)
      .replace(/!?\[[^\[\]\r\n]*\]\([^()\r\n]*\)/gu," ")
      .replace(/<[^<>\r\n]*:\/\/[^<>\r\n]*>/gu," ");
    for(const [,raw] of visible.matchAll(mention)){
      const id=raw.toLowerCase();
      if(id.length<=64&&idPattern.test(id))chosen.add(id);
      if(chosen.size>=maxMentions)return [...chosen];
    }
  }
  return [...chosen];
}

export function resolveBundledV2Skills({text,state,cloud=false}={}){
  const original=typeof text==="string"?text:"";
  let request=original,ids=[],slash=false;
  const finish=(selected=[],unavailable=[],attachment=null)=>({text:request,selected,unavailable,attachment});
  if(!original.trim()||Buffer.byteLength(original)>maxInput||original.includes("\x00"))return finish();
  if(slashCommand.test(original)){
    slash=true;
    const command=selectedSlash.exec(original),id=command?.[1]?.toLowerCase(),brief=command?.[2]?.trim();
    if(!id||id.length>64||!idPattern.test(id))return finish();
    if(!brief)return finish([],[id]);
    ids=[id];
    if(enabledSkill(state,id,cloud))request=brief;
  }else ids=plainMentionIds(original);
  const selected=[],unavailable=[],parts=[];
  let bytes=Buffer.byteLength(prefix);
  for(const id of ids){
    const row=enabledSkill(state,id,cloud);
    const part=row?"\n\nBundled skill: "+id+"\n"+row.instructions:"";
    const size=Buffer.byteLength(part);
    if(!row||selected.length>=maxSkills||bytes+size>maxOutput){unavailable.push(id);continue;}
    parts.push(part);selected.push(id);bytes+=size;
  }
  if(!parts.length){if(slash)request=original;return finish([],unavailable);}
  return finish(selected,unavailable,{type:"text",synthetic:true,text:prefix+parts.join("")});
}

export function readTrustedV2Skill(state,id,{cloud=false}={}){
 const row=typeof id==="string"?enabledSkill(state,id,cloud):null;
 return row&&Buffer.byteLength(row.instructions)<=3100?{id,guidance:row.instructions}:null;
}
