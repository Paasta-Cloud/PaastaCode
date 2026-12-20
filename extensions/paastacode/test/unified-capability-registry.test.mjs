import {test} from "node:test";
import assert from "node:assert/strict";
import {buildUnifiedCapabilityRegistry,searchCapabilityRegistry,resolveCapabilityDetails,
 capabilityRegistryForModel,unifiedAvailabilityStates} from "../src/unified-capability-registry.mjs";
import {openCodeV2WorkspaceToolName,openCodeV2WorkspaceInventoryToolName,openCodeV2ExtraToolNames} from "../src/opencode-v2-workspace-tools.mjs";
import {effectiveSkills} from "../src/default-skills.mjs";
const idRead=openCodeV2WorkspaceToolName,idList=openCodeV2WorkspaceInventoryToolName,idGit=openCodeV2ExtraToolNames.gitMetadata;
const preference={servers:{docker:{enabled:true,command:["PRIVATE_CMD"],url:"https://private.invalid",headers:{Authorization:"PRIVATE_TOKEN"}}},
 skills:{"paasta-project-docs":{enabled:true,instructions:"PRIVATE_GUIDANCE"}, "private-customer-id":{instructions:"PRIVATE_CUSTOM"}},
 defaultMcpOptOut:{filesystem:true},defaultSkillOptOut:{"paasta-rtl-ui":true}};
const ids=r=>r.entries.map(row=>row.id);
test("registry uses exact trusted native, MCP, skill metadata fields with no private configs or unreviewed content",()=>{
 const registry=buildUnifiedCapabilityRegistry({integrationState:preference,scoped:true,locallyCallable:[idRead,idList,"docker","PRIVATE_ID"]});
 const {entries}=registry;
 assert(Object.isFrozen(registry)&&Object.isFrozen(entries));
 for(const row of entries){
  for(const key of ["id","name","type","description","source","version","capabilities","required_permissions","dependencies","availability","health_status"])assert(Object.hasOwn(row,key),key);
  assert(["native_tool","mcp_tool","skill"].includes(row.type));
  assert(unifiedAvailabilityStates.includes(row.availability));
  assert.equal(Object.hasOwn(row,"input_schema"),false);
  assert(Object.isFrozen(row)&&Object.isFrozen(row.capabilities));
  assert.equal(Object.hasOwn(row,"activation_conditions"),row.type==="skill");
 }
 assert.equal(new Set(ids(registry)).size,entries.length);
 for(const id of ["docker","duckduckgo","filesystem","git","helm","kubernetes","obsidian","prometheus","systemd"])assert(ids(registry).includes(id),id);
 for(const skill of Object.keys(effectiveSkills({})))assert(ids(registry).includes(skill),skill);
 assert.equal(resolveCapabilityDetails(registry,idRead).availability,"available");
 assert.equal(resolveCapabilityDetails(registry,idList).availability,"disabled");
 assert.equal(resolveCapabilityDetails(registry,"docker").availability,"unavailable");
 assert.equal(resolveCapabilityDetails(registry,"paasta-rtl-ui").availability,"disabled");
 assert.equal(resolveCapabilityDetails(registry,"paasta-project-docs").availability,"unavailable");
 assert.doesNotMatch(JSON.stringify(registry),/PRIVATE_|private\.invalid|private-customer-id|instructions|Authorization/);
});
test("availability reflects independently verified current facts, unavailable is not checking, inactive hosts cannot be granted",()=>{
 const registry=buildUnifiedCapabilityRegistry({scoped:true,locallyCallable:[idRead,idGit,idList],checking:["vibefarsi","docker"],
  unavailable:[idGit],degraded:[idRead],misconfigured:[idList]});
 const get=id=>resolveCapabilityDetails(registry,id);
 assert.deepEqual([get(idRead).availability,get(idRead).health_status],["degraded","degraded"]);
 assert.deepEqual([get(idList).availability,get(idList).health_status],["misconfigured","misconfigured"]);
 assert.deepEqual([get(idGit).availability,get(idGit).health_status],["unavailable","unavailable"]);
 assert.deepEqual([get("vibefarsi").availability,get("vibefarsi").health_status],["permission_required","checking"]);
 assert.deepEqual([get("docker").availability,get("docker").health_status],["unavailable","unavailable"]);
 assert.equal(resolveCapabilityDetails(buildUnifiedCapabilityRegistry({cloud:true,scoped:true,locallyCallable:[idRead]}),idRead).availability,"unavailable");
});
test("bounded search and exact available detail never grant or leak schemas by default",()=>{
 const registry=buildUnifiedCapabilityRegistry({scoped:true,locallyCallable:[idRead]});
 const mentions=searchCapabilityRegistry(registry,{query:"source range",limit:999});
 assert(mentions.entries.some(row=>row.id===idRead));assert(mentions.entries.every(row=>!Object.hasOwn(row,"input_schema")));
 assert.deepEqual(searchCapabilityRegistry(registry,{query:"PRIVATE_ALIAS",limit:999}),{total:0,entries:[]});
 assert.equal(searchCapabilityRegistry(registry,{limit:500}).entries.length,32);
 assert.equal(resolveCapabilityDetails(registry,idRead).input_schema,undefined);
 assert.equal(resolveCapabilityDetails(registry,idList,{includeInputSchema:true}).input_schema,undefined);
 assert.equal(resolveCapabilityDetails(registry,"docker",{includeInputSchema:true}).input_schema,undefined);
 assert.equal(resolveCapabilityDetails(registry,idRead,{includeInputSchema:true}).input_schema.type,"object");
 assert.equal(resolveCapabilityDetails(registry,"*",{includeInputSchema:true}),null);
 const model=capabilityRegistryForModel(registry,{limit:200});assert.match(model,/not permission/);
 assert.doesNotMatch(model,/input_schema|additionalProperties|PRIVATE/);
 const forged={entries:[{id:"arbitrary-http",availability:"available",description:"PRIVATE"}]};
 assert.deepEqual(searchCapabilityRegistry(forged),{total:0,entries:[]});assert.equal(capabilityRegistryForModel(forged),"");
 assert.equal(resolveCapabilityDetails(forged,"arbitrary-http",{includeInputSchema:true}),null);
});
test("planned scoped status/search modes and external catalog candidates cannot declare themselves active",()=>{
 const registry=buildUnifiedCapabilityRegistry({scoped:true,locallyCallable:["firecrawl","docker-mcp-gateway","anysearch","trendradar"]});
 for(const id of ["paasta_scope_capability_discovery","paasta_scope_public_web_search","paasta_scope_backend_status"]){
  const row=resolveCapabilityDetails(registry,id,{includeInputSchema:true});
  assert.equal(row.availability,"permission_required");assert.equal(row.input_schema,undefined);
 }
 for(const id of ["firecrawl","docker-mcp-gateway","trendradar","scrapegraphai","anysearch"]){
  const row=resolveCapabilityDetails(registry,id,{includeInputSchema:true});
  assert.equal(row.availability,id==="firecrawl"?"permission_required":"unavailable");assert.equal(row.input_schema,undefined);
 }
 assert.equal(resolveCapabilityDetails(registry,"anysearch").type,"skill");
 assert.match(resolveCapabilityDetails(registry,"docker-mcp-gateway").description,/not itself a search provider/);
 assert.equal(searchCapabilityRegistry(registry,{query:"self-hosted trendradar"}).entries[0]?.id,"trendradar");
});
