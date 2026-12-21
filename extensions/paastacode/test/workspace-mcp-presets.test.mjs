import test from "node:test";
import assert from "node:assert/strict";
import {isScopedWorkspaceMcp,scopedWorkspaceMcpEntries,workspaceMcpCandidates} from "../src/workspace-mcp-presets.mjs";
test("the two repo-scoped tools are on by default and respect existing opt-outs",()=>{
  assert.deepEqual(scopedWorkspaceMcpEntries({}).map(x=>[x.name,x.enabled]),[["paasta",true],["microsoft-learn",true],["firecrawl",true],["filesystem",true],["git",true]]);
  const rows=scopedWorkspaceMcpEntries({defaultMcpOptOut:{git:true}});
  assert.equal(rows.find(x=>x.name==="git").enabled,false);
  assert.deepEqual(scopedWorkspaceMcpEntries({servers:{filesystem:{type:"remote",url:"https://private.invalid",headers:{Token:"never"}}}}).map(x=>x.name),["paasta","microsoft-learn","firecrawl","git"]);
  assert.equal(isScopedWorkspaceMcp("constructor"),false);
});
test("the requested seven others remain distinct named reference entries, not installs",()=>{
 assert.deepEqual(workspaceMcpCandidates.map(x=>x.id),["docker","duckduckgo","helm","kubernetes","obsidian","prometheus","systemd"]);
 assert.ok(workspaceMcpCandidates.every(x=>x.referenceOnly&&x.status==="preset-not-configured"&&!Object.hasOwn(x,"enabled")&&new URL(x.source).protocol==="https:"));
});
