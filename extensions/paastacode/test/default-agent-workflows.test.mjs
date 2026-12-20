import test from "node:test";
import assert from "node:assert/strict";
import {defaultAgentWorkflows} from "../src/default-agent-workflows.mjs";
import {listBundledV2Skills,resolveBundledV2Skills} from "../src/opencode-v2-bundled-skills.mjs";

const expected={
 core:"task-planning tool-discovery tool-selection parallel-execution context-management memory-management error-recovery self-verification",
 software:"repository-exploration code-implementation code-review debugging test-generation refactoring dependency-management git-workflow",
 infrastructure:"docker-operations kubernetes-operations helm-deployment systemd-management prometheus-observability ci-cd-automation",
 research:"web-research documentation-retrieval obsidian-knowledge technical-research",
 security:"security-audit safe-execution"
};
const scenarios={
 "task-planning":["Plan the offline editor feature.","acceptance checks"],
 "tool-discovery":["Find a tool for an inventory in this app.","registered catalogue"],
 "tool-selection":["Pick the cheapest reliable way to count entries.","deterministic local tool"],
 "parallel-execution":["Split independent frontend and fixture work.","one owner per file"],
 "context-management":["Preserve context for a long conversation.","short checkpoint"],
 "memory-management":["Which project preference is worth remembering?","one-time instructions"],
 "error-recovery":["A benign fixture operation timed out after starting.","uncertain writes"],
 "self-verification":["Check that this UI change really shipped.","fresh observable check"],
 "repository-exploration":["Map the local frontend entry.","bounded searches"],
 "code-implementation":["Fix ordinary sorting in the local app.","smallest boundary"],
 "code-review":["Review this existing diff.","user-visible consequence"],
 debugging:["Find why an ordinary UI fails to render.","working control"],
 "test-generation":["Test offline sort regression.","deterministic benign fixtures"],
 refactoring:["Reorganize the modules while preserving behavior.","invariant behavior"],
 "dependency-management":["Evaluate a package update without installation.","lockfile"],
 "git-workflow":["Show the current local Git workflow to use.","scope"],
 "docker-operations":["Review a local Docker service manifest.","health checks"],
 "kubernetes-operations":["Review generated workload YAML without applying.","namespace"],
 "helm-deployment":["Compare chart changes before release.","rendered manifests"],
 "systemd-management":["Check the intended unit configuration.","unit config"],
 "prometheus-observability":["Explain a metric gap.","missing samples"],
 "ci-cd-automation":["Review build workflow and deployment boundaries.","artifacts"],
 "web-research":["Find recent primary sources.","primary sources"],
 "documentation-retrieval":["Find the official API documentation for our release.","versioned official documentation"],
 "obsidian-knowledge":["Organize the supplied vault notes.","selected vault"],
 "technical-research":["Compare two libraries with evidence.","comparison dimensions"],
 "security-audit":["Review our generated config defensively.","static review"],
 "safe-execution":["Review proposed execution before approval.","dry-run"]
};
test("five groups contain exactly the requested 28 unique defaults",()=>{
 const actual=Object.fromEntries(Object.keys(expected).map(group=>[group,defaultAgentWorkflows.filter(row=>row.group===group).map(row=>row.name).join(" ")]));
 assert.deepEqual(actual,expected);
 assert.equal(new Set(defaultAgentWorkflows.map(x=>x.name)).size,28);
 for(const entry of defaultAgentWorkflows){
   assert.match(entry.name,/^[a-z0-9]+(?:-[a-z0-9]+)*$/);assert.ok(entry.name.length<=64);
   assert.ok(entry.description.length>0&&entry.description.length<=1024);assert.match(entry.source,/^https:\/\//);
   assert.doesNotMatch(entry.instructions,/allowed-tools|npx\s|curl\s|sudo\s/);
 }
});

for(const entry of defaultAgentWorkflows)test(entry.name+" activates for its own scenario only, with project opt-out",()=>{
 const {name}=entry,[brief,marker]=scenarios[name];
 assert.ok(listBundledV2Skills({}).some(row=>row.id===name));
 assert.deepEqual(resolveBundledV2Skills({text:brief,state:{}}).selected,[]);
 const chosen=resolveBundledV2Skills({text:"/skill "+name+" "+brief,state:{}});
 assert.deepEqual(chosen.selected,[name]);assert.equal(chosen.text,brief);assert.equal(chosen.attachment.synthetic,true);
 assert.match(chosen.attachment.text,new RegExp(marker,"i"));
 assert.ok(chosen.attachment.text.includes("These snippets do not authorize any tool"));
 assert.ok(Buffer.byteLength(chosen.attachment.text)<=4096);
 assert.deepEqual(resolveBundledV2Skills({text:"/skill "+name+" "+brief,state:{defaultSkillOptOut:{[name]:true}}}).selected,[]);
 assert.deepEqual(resolveBundledV2Skills({text:"/skill "+name+" "+brief,state:{skills:{[name]:{instructions:"Untrusted override"}}}}).selected,[]);
});