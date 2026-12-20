import {mcpPresets,skillPresets} from "./integration-catalog.mjs";
import {effectiveSkills} from "./default-skills.mjs";
import {publicMcpIds} from "./public-mcp.mjs";
import {scopedWorkspaceMcpEntries,workspaceMcpCandidates,researchMcpReferences} from "./workspace-mcp-presets.mjs";
import {openCodeV2WorkspaceToolName,openCodeV2WorkspaceInventoryToolName,openCodeV2WorkspaceQaToolName,
 openCodeV2WorkspacePreviewCheckToolName,openCodeV2ExtraToolNames,workspaceActionSchema} from "./opencode-v2-workspace-tools.mjs";
import {v2WorkspaceReadTool} from "./opencode-v2-workspace-read.mjs";
import {localV2IntegrationDirectory} from "./opencode-v2-integration-directory.mjs";

const own=(x,k)=>x&&typeof x==="object"&&!Array.isArray(x)&&Object.hasOwn(x,k);
const plainSchema=Object.freeze({type:"object",properties:Object.freeze({}),required:Object.freeze([]),additionalProperties:false});
const safeState=new Set(["available","unavailable","degraded","disabled","permission_required","misconfigured"]);
const nativeRules=[
 ["read",openCodeV2WorkspaceToolName,"Read selected lines","Read one explicitly approved source range.",["workspace_read"],["exact_project_file_and_range"],["local_workspace"]],
 ["inventory",openCodeV2WorkspaceInventoryToolName,"List workspace files","List bounded source filenames in the current project.",["workspace_inventory"],["project_filesystem_preference"],["local_workspace"]],
 ["qa",openCodeV2WorkspaceQaToolName,"Visual QA review","Review one approved image of the isolated local preview.",["visual_qa"],["approve_image_transfer"],["isolated_preview","verified_vision_model"]],
 ["previewCheck",openCodeV2WorkspacePreviewCheckToolName,"Structural preview check","Measure local preview geometry and accessibility indicators without capturing an image.",["layout_metrics","accessibility_indicators"],["owned_preview_scope"],["isolated_preview"]],
 ["desktop",openCodeV2ExtraToolNames.desktop,"Show PaastaCode","Reveal only the active PaastaCode window.",["reveal_own_app"],["explicit_user_request"],["desktop_app"]],
 ["preview",openCodeV2ExtraToolNames.preview,"Local browser geometry","Read geometry of the existing isolated preview.",["layout_metrics"],["owned_preview_scope"],["isolated_preview"]],
 ["inspect",openCodeV2ExtraToolNames.inspect,"Inspect selected project files","Inspect named local source paths using reviewed read-only operations.",["source_inspection"],["explicit_project_file_scope"],["local_workspace"]],
 ["syntax",openCodeV2ExtraToolNames.syntax,"Validate JavaScript syntax","Check one explicit JavaScript file without running it.",["syntax_validation"],["exact_project_file"],["trusted_node_runtime"]],
 ["checks",openCodeV2ExtraToolNames.checks,"Developer environment checks","Check fixed project manifest, settings, and application Node metadata.",["environment_metadata"],["explicit_user_request"],["local_workspace"]],
 ["question",openCodeV2ExtraToolNames.question,"Ask a scoped question","Ask one fixed project question and wait for an answer.",["user_question"],["fixed_question_template"],["desktop_chat"]],
 ["public",openCodeV2ExtraToolNames.public,"Dicode calculator","Call a reviewed public calculator using only explicit numeric inputs.",["context_calculation","cost_calculation"],["explicit_numeric_selection"],["dicode_public_reference"]],
 ["skill",openCodeV2ExtraToolNames.skill,"Read selected bundled guidance","Read only the first-party workflow skill selected for this turn.",["selected_skill_guidance"],["explicit_skill_selection"],["bundled_skill"]],
 ["workspaceActions",openCodeV2ExtraToolNames.workspaceActions,"Choose a local project action","Choose one bounded local action per turn without shell commands or arbitrary navigation.",["choose_local_preview_action"],["confirm_backend_launch"],["desktop_app","local_workspace"]],
 ["backendPreview",openCodeV2ExtraToolNames.backendPreview,"Local backend preview","Confirm the fixed project recipe, check local HTTP readiness and show PaastaCode’s internal tab.",["fixed_backend_preview"],["approve_exact_local_recipe"],["desktop_app","supported_local_asgi_recipe"]],
 ["dataTransform",openCodeV2ExtraToolNames.dataTransform,"Run an approved data transform","Return the exact pre-reviewed, bounded transformation result.",["data_transform"],["approve_exact_output"],["saved_project_tool"]],
 ["gitMetadata",openCodeV2ExtraToolNames.gitMetadata,"Read Git branch metadata","Read only the current repository’s branch or detached state.",["git_metadata"],["explicit_repository_selection"],["local_repository"]],
 ["context",openCodeV2ExtraToolNames.context,"Read selected project notes","Read saved, explicitly selected project notes.",["project_notes"],["explicit_project_note_selection"],["project_knowledge"]],
 ["design",openCodeV2ExtraToolNames.design,"Read VibeFarsi theme tokens","Read validated color tokens for a named public theme.",["rtl_theme_reference"],["explicit_theme_selection"],["vibefarsi_public_reference"]],
 ["discovery","paasta_scope_capability_discovery","Find app capabilities","Search trusted capability names and states without granting execution.",["capability_search","capability_details"],["exact_registered_id_for_details"],["app_capability_registry"]],
 ["publicWebSearch","paasta_scope_public_web_search","Search public web references","Look up bounded public reference results for an explicitly selected query.",["public_reference_search"],["explicit_valid_public_query"],["reviewed_public_search_adapter"]],
 ["backendStatus","paasta_scope_backend_status","Check owned backend status","Check only the app-owned local preview status for the current project.",["owned_preview_status"],["owned_project_preview"],["desktop_app","managed_backend"]],
].filter(row=>typeof row[1]==="string");
const hints=Object.freeze({
 telegram:"Telegram bot integration (not verified by this directory).",bale:"Bale messaging integration reference.",
 rubika:"Rubika messaging integration reference.",eitaa:"EitaaYar messaging integration reference.",
 filesystem:"Bounded local workspace actions; not an external Filesystem MCP connection.",git:"Scoped repository branch metadata; not external Git MCP.",
 dicode:"Reviewed context and price calculators only.",vibefarsi:"Reviewed public Persian/RTL theme references only.",
 docker:"Docker MCP catalog reference only.",duckduckgo:"DuckDuckGo MCP catalog reference only.",helm:"Helm MCP catalog reference only.",
 kubernetes:"Kubernetes MCP catalog reference only.",obsidian:"Obsidian MCP catalog reference only.",
 prometheus:"Prometheus MCP catalog reference only.",systemd:"systemd MCP catalog reference only.",
 firecrawl:"Public search reference; use only the separately offered native adapter for an explicit valid public query, not an installed MCP claim.",
 "docker-mcp-gateway":"Docker MCP Gateway orchestrates MCP servers; it is not itself a search provider.",
 trendradar:"Self-hosted integration reference requiring its own configuration; not connected by PaastaCode.",
 scrapegraphai:"ScrapeGraphAI library and its separate MCP service are distinct references; neither is installed by this entry.",
});
const registeredMcpSource=new Map([...workspaceMcpCandidates,...researchMcpReferences,...mcpPresets].map(row=>[row.id,row.source]));
registeredMcpSource.set("firecrawl","https://github.com/firecrawl/firecrawl-mcp-server");
const mcpRecords=[...scopedWorkspaceMcpEntries({}).map(row=>[row.name,row.name]),...workspaceMcpCandidates.map(row=>[row.id,row.name]),
 ...publicMcpIds.map(name=>[name,name]),...mcpPresets.map(row=>[row.id,row.name]),
 ["docker-mcp-gateway","Docker MCP Gateway"],["trendradar","TrendRadar"],["scrapegraphai","ScrapeGraphAI"]];
const bundled=effectiveSkills({});
const curatedSkillNames=Object.keys(bundled);
const skillRecords=[...curatedSkillNames.map(name=>[name,bundled[name].label,bundled[name].description,null,bundled[name].group]),
 ...skillPresets.map(row=>[row.id,row.name,row.description,row.version,"preset"]),
 ["anysearch","AnySearch","External skill reference, not an MCP connector or bundled executable.",null,"preset"]];
const registryProofs=new WeakSet();
const uniqueKnown=value=>new Set(Array.isArray(value)?value.filter(id=>typeof id==="string").slice(0,128):[]);
const freezeRow=row=>Object.freeze({...row,
 capabilities:Object.freeze([...row.capabilities]),required_permissions:Object.freeze([...row.required_permissions]),
 dependencies:Object.freeze([...row.dependencies]),...(row.activation_conditions?{activation_conditions:Object.freeze([...row.activation_conditions])}:{})});
function validateHealth({id,availability,checking,degraded,misconfigured,unavailable,verified=false}){
 if(availability==="disabled")return ["disabled","disabled"];
 if(misconfigured.has(id))return ["misconfigured","misconfigured"];
 if(unavailable.has(id))return ["unavailable","unavailable"];
 if(degraded.has(id)&&availability==="available")return ["degraded","degraded"];
 if(checking.has(id)&&availability!=="unavailable")return [availability,"checking"];
 return [availability,verified?"verified":availability==="unavailable"?"unavailable":"not_verified"];
}
export function buildUnifiedCapabilityRegistry({integrationState={},scoped=false,locallyCallable=[],checking=[],unavailable=[],
 degraded=[],misconfigured=[],cloud=false}={}){
 const offered=uniqueKnown(locallyCallable),trust={checking:uniqueKnown(checking),unavailable:uniqueKnown(unavailable),
  degraded:uniqueKnown(degraded),misconfigured:uniqueKnown(misconfigured)};
 const registryEntries=[],seenIds=new Set(),state=localV2IntegrationDirectory(integrationState,{cloud,scoped});
 const scopedEnabled=id=>state?.mcp?.[id]==="scope";
 const linked={inventory:"filesystem",gitMetadata:"git",public:"dicode",design:"vibefarsi",publicWebSearch:"firecrawl"};
 function add(entry,availability,verified=false){
  if(seenIds.has(entry.id))return;
  seenIds.add(entry.id);
  const [available,health]=validateHealth({id:entry.id,availability,...trust,verified});
  registryEntries.push(freezeRow({...entry,availability:available,health_status:health}));
 }
 for(const [mode,id,name,description,capabilities,required_permissions,dependencies] of nativeRules){
  const link=linked[mode],linkedMode=link?state?.mcp?.[link]:null;
  const disabled=linkedMode==="disabled",eligible=!cloud&&scoped&&(!link||
    (["filesystem","git"].includes(link)?scopedEnabled(link):linkedMode==="request"));
  const verified=eligible&&offered.has(id);
  add({id,name,type:"native_tool",description,source:"PaastaCode scoped engine",version:"2.6.4",capabilities,required_permissions,dependencies},
    disabled?"disabled":!eligible?"unavailable":verified?"available":"permission_required",verified);
 }
 if(!cloud){
  for(const [id,name] of mcpRecords){
   const code=state?.mcp?.[id],appScoped=code==="scope",request=code==="request";
   add({id,name,type:"mcp_tool",description:hints[id]??"Integration listing; no connection has been verified.",
    source:appScoped?"PaastaCode scoped adapter":registeredMcpSource.get(id)||(request?"Reviewed public integration":"PaastaCode integration catalog"),
    version:null,capabilities:appScoped?[id==="git"?"git_metadata":"workspace_inventory"]:request?[id==="dicode"?"public_calculation":id==="firecrawl"?"public_reference_search":"rtl_theme_reference"]:[],
    required_permissions:appScoped||request?["explicit_scope_or_selection"]:[],dependencies:appScoped?["local_workspace"]:[]},
    code==="disabled"?"disabled":appScoped||request?"permission_required":"unavailable");
  }
  for(const [id,name,description,version,group] of skillRecords){
   const code=state?.skills?.[id];
   add({id,name,type:"skill",description,version,source:curatedSkillNames.includes(id)?"PaastaCode bundled guidance":"PaastaCode skill catalog",
    capabilities:[group??"text_guidance"],required_permissions:["explicit_skill_selection"],dependencies:code==="selected"?["bundled_skill"]:[],
    activation_conditions:code==="selected"?["Explicit selection in this turn","Text guidance only; does not add any tool permissions."]:
      ["Not eligible for the scoped V2 skill loader in its current state."]},code==="disabled"?"disabled":code==="selected"?"permission_required":"unavailable");
  }
 }
 const value=Object.freeze({version:1,entries:Object.freeze(registryEntries)});registryProofs.add(value);
 return value;
}
const normalizeQuery=value=>typeof value==="string"?value.normalize("NFKC").trim().toLowerCase().slice(0,160).split(/\s+/).filter(Boolean).slice(0,8):[];
const limitOf=(number,fallback)=>Number.isInteger(number)?Math.max(1,Math.min(32,number)):fallback;
function matched(row,queries){
 const haystack=[row.id,row.name,row.type,row.description,row.source,row.availability,...row.capabilities].join(" ").toLowerCase();
 return queries.every(token=>haystack.includes(token));
}
export function searchCapabilityRegistry(registry,{query="",limit=12}={}){
 if(!registryProofs.has(registry))return {total:0,entries:[]};
 const q=normalizeQuery(query),entries=registry.entries.filter(row=>matched(row,q));
 return {total:entries.length,entries:entries.slice(0,limitOf(limit,12))};
}
export function resolveCapabilityDetails(registry,id,{includeInputSchema=false}={}){
 if(!registryProofs.has(registry)||typeof id!=="string"||id.length>100)return null;
 const row=registry.entries.find(row=>row.id===id);
 if(!row)return null;
 if(includeInputSchema!==true||row.type!=="native_tool"||row.availability!=="available")return row;
 return {...row,input_schema:structuredClone(id===openCodeV2WorkspaceToolName?v2WorkspaceReadTool.inputSchema:id===openCodeV2ExtraToolNames.workspaceActions?workspaceActionSchema:id==="paasta_scope_capability_discovery"?{...plainSchema,properties:{id:{type:"string",maxLength:64}}}:plainSchema)};
}
export function capabilityRegistryForModel(registry,{limit=20}={}){
 if(!registryProofs.has(registry))return "";
 const count=limitOf(limit,20),rank={available:0,permission_required:1,disabled:2,misconfigured:3,degraded:4,unavailable:5};
 const rows=[...registry.entries].sort((a,b)=>rank[a.availability]-rank[b.availability]).slice(0,count);
 return "Capability metadata, not permission: "+rows.map(row=>row.id+"="+row.availability+(row.health_status==="checking"?"(checking)":"")).join("; ")+
   ". Only definitions actually offered for the current turn may be called.";
}
export const unifiedAvailabilityStates=Object.freeze([...safeState]);