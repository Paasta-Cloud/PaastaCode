/** Read-only projection of actual legacy PaastaCode stores, for a trusted native host.
 * No prompts, task bodies, transport credentials, MCP arguments, results, jobs,
 * provider lookups, writes, or assumed workflow/model entitlement.
 * Callbacks must be bound to the same authenticated owner as current().
 */
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const phantom=/[\p{Cc}\u202a-\u202e\u2066-\u2069]/u;
const confidential=/(?:-----BEGIN |\bBearer\s+\S+|(?:paasta(?:_ai)?_|sk-(?:proj-)?|github_pat_|gh[pousr]_)[A-Za-z0-9_-]{8,}|\b\d{7,15}:[A-Za-z0-9_-]{22,}|\b(?:api[_ -]?key|access[_ -]?token|password|secret)\s*[:=])/i;
const modes=new Set(["parallel","sequence","review"]);
const text=(value,n)=>typeof value==="string"&&value.trim()&&[...value].length<=n&&
 !phantom.test(value)&&!confidential.test(value)?value.trim():null;
const timestamp=v=>Number.isSafeInteger(v)&&v>=0&&v<=8.64e15?v:null;
function items(rows,project){
 const used=new Set();
 return rows.map(project).filter(row=>{
   if(!row||used.has(row.id))return false;
   used.add(row.id);return true;
 });
}
function studioRow(row){
 if(typeof row?.id!=="string"||!uuid.test(row.id)||!["image","video"].includes(row.kind))return null;
 return {id:row.id,kind:row.kind,title:text(row.title,80)};
}
function templateRow(row){
 if(typeof row?.id!=="string"||!uuid.test(row.id)||!modes.has(row.mode)||!Array.isArray(row.members)||row.members.length<2||row.members.length>6)return null;
 const members=[];
 for(const item of row.members){
  const kind=item?.kind??"agent";
  if(!item||!["agent","mcp"].includes(kind))return null;
  members.push({kind,role:text(item.role,60)});
 }
 return {id:row.id,name:text(row.name,60),mode:row.mode,updatedAt:timestamp(row.updated),members};
}
export async function readRuneHubResources({area,readStudioProjects,readTeamTemplates,current}={}){
 if(area!=="studio"&&area!=="teams")return {state:"unavailable"};
 if(typeof current!=="function"||current()!==true)return {state:"account-unavailable"};
 const read=area==="studio"?readStudioProjects:readTeamTemplates;
 if(typeof read!=="function")return {state:"unavailable"};
 let data;
 try{data=await read();}catch{return current()!==true?{state:"account-changed"}:{state:"unavailable"};}
 if(current()!==true)return {state:"account-changed"};
 if(area==="studio"){
  if(!Array.isArray(data?.projects)||data.projects.length>40)return {state:"unavailable"};
  return {state:"ready",area,source:"account-local-stored-projects",projects:items(data.projects,studioRow)};
 }
 if(!Array.isArray(data?.templates)||data.templates.length>30)return {state:"unavailable"};
 return {state:"ready",area,source:"account-local-saved-templates",templates:items(data.templates,templateRow)};
}
