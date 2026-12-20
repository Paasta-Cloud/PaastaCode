// Migration-only translator, not selected by the desktop runtime.
import {sessionPermissions} from "./access.mjs";

const error=code=>Object.assign(new Error(code),{status:501,code});
const plain=value=>value!==null&&typeof value==="object"&&!Array.isArray(value)&&
  (Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null);
const knownModes=new Set(["review","full"]);
const knownPhases=new Set(["plan","build"]);

// Catalogue, tool discovery, session permissions, the workspace broker, and
// approval replies each have a separate boundary. No single config rename
// is a proof that a v1 permission or wildcard retains its meaning.
export function auditPaastaV2PermissionParity({mode,phase="build",skillPaths=[],questions=true}={}){
 if(!knownModes.has(mode)||!knownPhases.has(phase)||!Array.isArray(skillPaths)||
  skillPaths.some(path=>typeof path!=="string")||typeof questions!=="boolean")throw error("v2_invalid_paasta_access_profile");
 const rules=sessionPermissions(mode,phase,skillPaths,questions);
 const distinct=Object.freeze([...new Set(rules.map(row=>row.permission))]);
 return Object.freeze({
  mode,phase,ready:false,legacyRuleCount:rules.length,actions:distinct,
  blockers:Object.freeze([
    "v2_tool_catalogue_and_config_policies_not_equivalent",
    "v2_native_permission_resource_normalization_not_equivalent",
    "v2_legacy_workspace_mcp_approvals_not_equivalent",
    ...(mode==="full"&&phase==="build"?["v2_wildcard_allow_not_translatable"]:[]),
    ...(skillPaths.length?["v2_skill_directory_allowlist_not_translatable"]:[]),
    ...(questions?["v2_form_and_legacy_question_capability_not_equivalent"]:[]),
  ]),
 });
}

// Exact V2 rules for one deliberately manufactured test resource, no live
// tool or broader wildcard allow. Passed to the isolated lab only.
const fixtureResource="paasta-permission-fixture.txt";
export const openCodeV2PermissionFixtureResource=fixtureResource;
export function buildOpenCodeV2PermissionFixture({read="deny"}={}){
 if(!["deny","ask","allow"].includes(read))throw error("v2_invalid_permission_fixture");
 return [
  {action:"*",resource:"*",effect:"deny"},
  {action:"external_directory",resource:"*",effect:"deny"},
  {action:"read",resource:fixtureResource,effect:read},
 ];
}

// V1 parts are not a V2 prompt body. This shape accepts only one plain
// synthetic text part, locally queues it, and deliberately cannot resume.
export function translateOpenCodeV2StagedText(input){
 if(!plain(input)||Object.keys(input).some(key=>key!=="parts")||
   !Array.isArray(input.parts)||input.parts.length!==1)throw error("v2_legacy_prompt_not_translatable");
 const [part]=input.parts;
 if(!plain(part)||Object.keys(part).some(key=>key!=="type"&&key!=="text")||
   part.type!=="text"||typeof part.text!=="string"||!part.text.trim()||part.text.length>4096||part.text.includes("\0"))
   throw error("v2_legacy_prompt_not_translatable");
 return Object.freeze({text:part.text,resume:false});
}

