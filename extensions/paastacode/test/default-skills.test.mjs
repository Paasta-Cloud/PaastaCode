import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,readFile,realpath,readdir,rm} from "node:fs/promises";
import {basename,dirname,join} from "node:path";
import {tmpdir} from "node:os";
import {defaultAgentWorkflows} from "../src/default-agent-workflows.mjs";
import {WorkspaceIntegrations,parseSkillMarkdown} from "../src/integrations.mjs";
const names=["paasta-rtl-ui","paasta-test-planning","paasta-frontend-performance","paasta-project-docs",...defaultAgentWorkflows.map(row=>row.name)];
test("default skills are discoverable, text-only and honor local opt-out",async()=>{
 const home=await mkdtemp(join(tmpdir(),"paasta-default-skills-"));
 const local=(owner="owner")=>new WorkspaceIntegrations("/fixture",owner,{home});
 const fake={call:async()=>({})};
 try{
  const a=local(), state=await a.publicState(fake);
  assert.deepEqual(state.skills.map(x=>x.name),names);
  assert(state.skills.every(x=>x.enabled&&x.builtIn&&x.source.startsWith("https://")));
  const first=(await a.config()).skills.paths[0];
  for(const name of names){
   assert.deepEqual(await readdir(join(first,name)),["SKILL.md"]);
   const file=await readFile(join(first,name,"SKILL.md"),"utf8");
   assert.match(file,new RegExp("name: "+name));
   const parsed=parseSkillMarkdown(file);
   assert.equal(parsed.name,name);
   assert.equal(parsed.description,state.skills.find(skill=>skill.name===name).description);
   assert.ok(parsed.instructions.trim().length>0);
   assert.doesNotMatch(file,/^allowed-tools:/m);
  }
  await a.update({kind:"skill",action:"toggle",name:names[0],enabled:false});
  assert.equal((await local().publicState(fake)).skills.find(x=>x.name===names[0]).enabled,false);
  assert.equal((await local("other").publicState(fake)).skills.find(x=>x.name===names[0]).enabled,true);
  const next=(await a.config()).skills.paths[0];
  await assert.rejects(readFile(join(next,names[0],"SKILL.md")),{code:"ENOENT"});
  await a.update({kind:"skill",action:"toggle",name:names[0],enabled:true});
  assert.equal((await local().publicState(fake)).skills.find(x=>x.name===names[0]).enabled,true);
  await a.update({kind:"skill",action:"remove",name:names[0]});
  assert.equal((await local().publicState(fake)).skills.find(x=>x.name===names[0]).enabled,false);
  const cloud=new WorkspaceIntegrations("/fixture","owner",{home,cloud:true});
  assert.deepEqual((await cloud.publicState(fake)).skills,[]);
 }finally{
  const absolute=await realpath(home);
  assert.equal(dirname(absolute),await realpath(tmpdir()));assert.match(basename(absolute),/^paasta-default-skills-/);
  await rm(absolute,{recursive:true,force:true,maxRetries:5,retryDelay:200});
 }
});
