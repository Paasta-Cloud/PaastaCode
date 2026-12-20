import {mcpPresets,skillPresets} from "./integration-catalog.mjs";
import {effectiveSkills} from "./default-skills.mjs";
import {publicMcpIds} from "./public-mcp.mjs";
import {scopedWorkspaceMcpEntries,workspaceMcpCandidates} from "./workspace-mcp-presets.mjs";

// A fixed name registry avoids sending user-chosen aliases that may themselves
// contain account identifiers or secrets. No endpoint, packages, files, config,
// skill descriptions/instructions or connection attempts belong in this view.
const internalMcp=scopedWorkspaceMcpEntries({}).filter(row=>row.type!=="remote").map(row=>row.name);
const blockedMcp=workspaceMcpCandidates.map(row=>row.id);
const externalMcp=mcpPresets.map(row=>row.id);
const bundledSkills=Object.keys(effectiveSkills({}));
const presetSkills=skillPresets.map(row=>row.id);
const mcpNames=[...internalMcp,...blockedMcp,...publicMcpIds,'firecrawl',...externalMcp];
const skillNames=[...bundledSkills,...presetSkills];
const own=(x,k)=>!!x&&typeof x==="object"&&!Array.isArray(x)&&Object.hasOwn(x,k);
const states=Object.freeze({
 scope:"scoped app action, not an external MCP connection",
 request:"reviewed explicit request only",
 selected:"bundled skill only when explicitly selected",
 disabled:"disabled",
 configured:"saved but not callable in V2",
 unavailable:"reference only; not callable in V2",
});
const names=Object.freeze({mcp:mcpNames,skills:skillNames});
const disabled=(state,kind,name)=>own(state?.[kind],name)&&state[kind][name]===true;

export function localV2IntegrationDirectory(state,{cloud=false,scoped=false}={}){
 if(cloud||!state||typeof state!=="object"||Array.isArray(state))return null;
 const serverValue=name=>own(state.servers,name)?state.servers[name]:
   own(state.messengers,name)?state.messengers[name]:null;
 const mcp={};
 for(const name of mcpNames){
  const stored=serverValue(name);
  if(stored){mcp[name]=stored.enabled===false?"disabled":"configured";continue;}
  if(disabled(state,"defaultMcpOptOut",name)){mcp[name]="disabled";continue;}
  mcp[name]=internalMcp.includes(name)&&scoped?"scope":(publicMcpIds.includes(name)||name==="firecrawl")?"request":"unavailable";
 }
 const skills={};
 for(const name of bundledSkills){
  if(own(state.skills,name)){skills[name]=state.skills[name]?.enabled===false?"disabled":"configured";continue;}
  skills[name]=disabled(state,"defaultSkillOptOut",name)?"disabled":"selected";
 }
 for(const name of presetSkills)skills[name]=own(state.skills,name)?state.skills[name]?.enabled===false?"disabled":"configured":"unavailable";
 const unseen=(entries,known)=>Math.min(100,Object.keys(entries&&typeof entries==="object"&&!Array.isArray(entries)?entries:{}).filter(id=>!known.includes(id)).length);
 return {mcp,skills,privateAliasCounts:{mcp:unseen(state.servers,mcpNames),skills:unseen(state.skills,skillNames)}};
}
export function formatV2IntegrationDirectory(value){
 if(!value||typeof value!=="object"||Array.isArray(value))return "";
 const sections=[];
 for(const category of ["mcp","skills"]){
  const groups=new Map();
  for(const name of names[category]){
   const state=own(value[category],name)?value[category][name]:null;
   if(typeof state!=="string"||!Object.hasOwn(states,state))continue;
   if(!groups.has(state))groups.set(state,[]);
   groups.get(state).push(name);
  }
  if(groups.size)sections.push((category==="mcp"?"MCP":"Skills")+" "+[...groups].map(([state,list])=>states[state]+": "+list.join(", ")).join("; "));
 }
 const extras=[];
 for(const category of ["mcp","skills"]){
  const count=value.privateAliasCounts?.[category];
  if(Number.isInteger(count)&&count>0&&count<=100)extras.push((count===100?"100+":count)+" "+category);
 }
 if(extras.length)sections.push("Additional custom entries not exposed or callable here: "+extras.join(", "));
 if(!sections.length)return "";
 return "\nLocal integration directory (names and preference states only; not a connection check): "+sections.join(". ")+". Only this turn's offered definitions are callable. Do not fetch, install, or claim a connection from this directory.";
}