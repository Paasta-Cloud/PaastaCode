import {test} from "node:test";
import assert from "node:assert/strict";
import {localV2IntegrationDirectory,formatV2IntegrationDirectory} from "../src/opencode-v2-integration-directory.mjs";
import {authorizeOpenCodeV2Wire} from "../src/opencode-v2-runtime.mjs";
const state={servers:{
  docker:{enabled:true,command:["PRIVATE_COMMAND"],environment:{TOKEN:"PRIVATE_TOKEN"}},
  prometheus:{enabled:false,url:"https://private.invalid"},
  "customer-secret-alias":{enabled:true,url:"https://private.invalid"},
  git:{enabled:true,command:["PRIVATE_GIT"]},
},messengers:{telegram:{token:"PRIVATE_BOT",tested:true}},skills:{
  ponytail:{enabled:true,instructions:"PRIVATE_SKILL",disk:"D:/PRIVATE_DISK"},
  "paasta-project-docs":{enabled:true,description:"PRIVATE_OVERRIDE"},
},defaultMcpOptOut:{filesystem:true,dicode:true},defaultSkillOptOut:{"paasta-rtl-ui":true}};
test("canonical nine MCP names and scoped skills reflect state without credentials or connection claims",()=>{
 const value=localV2IntegrationDirectory(state,{scoped:true});
 for(const name of ["docker","duckduckgo","filesystem","git","helm","kubernetes","obsidian","prometheus","systemd"])assert(Object.hasOwn(value.mcp,name),name);
 assert.equal(value.mcp.docker,"configured");
 assert.equal(value.mcp.prometheus,"disabled");
 assert.equal(value.mcp.git,"configured");
 assert.equal(value.mcp.filesystem,"disabled");
 assert.equal(value.mcp.duckduckgo,"unavailable");
 assert.equal(value.mcp.dicode,"disabled");
 assert.equal(value.mcp.vibefarsi,"request");
 assert.equal(value.mcp.telegram,"configured");
 assert.equal(value.skills["paasta-rtl-ui"],"disabled");
 assert.equal(value.skills["paasta-project-docs"],"configured");
 assert.equal(value.skills["paasta-test-planning"],"selected");
 assert.equal(value.skills.ponytail,"configured");
 const defaults=localV2IntegrationDirectory({},{scoped:true});
 assert.equal(defaults.mcp.filesystem,"scope");assert.equal(defaults.mcp.git,"scope");
 assert.equal(defaults.mcp.systemd,"unavailable");
 assert.equal(localV2IntegrationDirectory(state,{cloud:true}),null);
 const text=formatV2IntegrationDirectory(value);
 assert.match(text,/not a connection check/);
 assert.match(text,/filesystem/);assert.match(text,/paasta-test-planning/);
 assert.doesNotMatch(text,/PRIVATE_|https?:|customer-secret-alias|token|installed and connected/i);
 assert.equal(formatV2IntegrationDirectory({mcp:{docker:{url:"https://private.invalid"}},skills:{"private-alias":"selected"}}),"");
});
test("native relay appends only approved same-scope directory, never offers a callable integration by naming it",()=>{
 const id="ses_directory",prompt="what integrations are in the project",modelID="fixture/example";
 const instruction=formatV2IntegrationDirectory(localV2IntegrationDirectory(state,{scoped:true}));
 assert(instruction.length>0&&instruction.length<2000);
 let live=true;
 const candidate={modelID,text:prompt,history:[],stage:0,path:"/chat/completions",expires:Date.now()+10000,directory:{instruction,guard:()=>live}};
 const wire=()=>({model:modelID,stream:true,messages:[{role:"user",content:prompt}]});
 const first=wire();
 assert.equal(authorizeOpenCodeV2Wire({sessionId:id,path:candidate.path,payload:first},new Map([[id,{...candidate}]])),true);
 assert.match(first.messages[0].content,/Local integration directory/);assert.match(first.messages[0].content,/filesystem/);
 assert.equal(first.tools,undefined);assert.equal(first.messages.at(-1).content,prompt);
 live=false;
 const stale=wire();assert.equal(authorizeOpenCodeV2Wire({sessionId:id,path:candidate.path,payload:stale},new Map([[id,{...candidate}]])),true);
 assert.doesNotMatch(stale.messages[0].content,/Local integration directory|docker/);
});