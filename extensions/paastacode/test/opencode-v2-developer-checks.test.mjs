import test from "node:test";
import assert from "node:assert/strict";
import {access,link,mkdtemp,realpath,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {dirname,join} from "node:path";
import {createOpenCodeV2DeveloperChecks,v2DeveloperChecksTool} from "../src/opencode-v2-developer-checks.mjs";

const sessionID="ses_developerChecksFixture";
const tool=v2DeveloperChecksTool.name;
const parameters=workspace=>({workspace,sessionID,expires:Date.now()+10000,ownsWorkspace:(id,root)=>id===sessionID&&root===workspace});
async function project(run){
 const temp=await realpath(tmpdir()),workspace=await realpath(await mkdtemp(join(temp,"paasta-dev-checks-")));
 try{return await run(workspace);}
 finally{if(await realpath(workspace).catch(()=>null)===workspace&&dirname(workspace)===temp)await rm(workspace,{recursive:true,force:true});}
}

test("fixed developer checks expose only the application Node version and basic manifest counts",async()=>project(async workspace=>{
 const sideEffect="unexpected-script-execution.txt";
 await writeFile(join(workspace,"package.json"),JSON.stringify({
  dependencies:{"private-fixture-a":"file:/private-fixture-link","package-b":"1"},
  devDependencies:{"private-fixture-c":"2"},
  scripts:{test:"node -e \"require('fs').writeFileSync('"+sideEffect+"','no')\""},
  engines:{node:">=22"},workspaces:["packages/*"],privateValue:"private-fixture-secret"
 }));
 await writeFile(join(workspace,"tsconfig.json"),JSON.stringify({extends:"./nonexistent-private-config",compilerOptions:{strict:true,noEmit:true,lib:["ESNext"]}}));
 const broker=await createOpenCodeV2DeveloperChecks(parameters(workspace));
 try{
   assert.deepEqual(v2DeveloperChecksTool.inputSchema,{type:"object",additionalProperties:false,required:[],properties:{}});
   await assert.rejects(broker.call({sessionID},"node.test-file",{}),{code:"v2_invalid_developer_checks_call"});
   await assert.rejects(broker.call({sessionID},tool,{action:"node.test-file",source:"anything.test.js"}),{code:"v2_invalid_developer_checks_call"});
   await assert.rejects(broker.call({sessionID:"ses_foreign"},tool,{}),{code:"v2_invalid_developer_checks_call"});
   const p=broker.call({sessionID},tool,{});
   await assert.rejects(broker.call({sessionID},tool,{}),{code:"v2_developer_checks_scope_ended"});
   const result=await p;
   assert.deepEqual(result,{
     node:{available:true,version:process.version},
     package:{available:true,dependencies:2,devDependencies:1,scripts:1,declaresNodeEngine:true,workspaceConfigured:true},
     typescript:{available:true,compilerOptionCount:3,strict:true,noEmit:true,extendsConfigured:true}
   });
   assert.doesNotMatch(JSON.stringify(result),/private-fixture|nonexistent-private|writeFileSync|node -e/);
   await assert.rejects(access(join(workspace,sideEffect)),{code:"ENOENT"});
 }finally{broker.close();}
}));
test("developer checks do not read linked or malformed config data",async()=>project(async workspace=>{
 await writeFile(join(workspace,"secret-fixture.txt"),'{"scripts":{"secret":"not returned"}}');
 await link(join(workspace,"secret-fixture.txt"),join(workspace,"package.json"));
 await writeFile(join(workspace,"tsconfig.json"),'// not strict JSON\n{"compilerOptions":{}}');
 const broker=await createOpenCodeV2DeveloperChecks(parameters(workspace));
 try{
   const result=await broker.call({sessionID},tool,{});
   assert.deepEqual(result.package,{available:false,reason:"unavailable"});
   assert.deepEqual(result.typescript,{available:false,reason:"not-strict-json"});
   assert.doesNotMatch(JSON.stringify(result),/secret|fixture|strict JSON/);
 }finally{broker.close();}
}));
test("no diagnostic after ownership changes; approval scope cannot be replayed",async()=>project(async workspace=>{
 let owned=true;
 const broker=await createOpenCodeV2DeveloperChecks({...parameters(workspace),ownsWorkspace:()=>owned});
 try{
   owned=false;
   await assert.rejects(broker.call({sessionID},tool,{}),{code:"v2_developer_checks_scope_ended"});
   owned=true;
   await assert.rejects(broker.call({sessionID},tool,{}),{code:"v2_developer_checks_scope_ended"});
 }finally{broker.close();}
}));
