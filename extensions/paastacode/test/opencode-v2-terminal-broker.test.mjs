import test from "node:test";
import assert from "node:assert/strict";
import {lstat,mkdtemp,mkdir,readFile,realpath,rm,writeFile,link} from "node:fs/promises";
import {tmpdir} from "node:os";
import {dirname,join} from "node:path";
import {createOpenCodeV2TerminalBroker} from "../src/opencode-v2-terminal-broker.mjs";

test("one-shot terminal uses trusted executable and bounded local manifest reads",async()=>{
 const root=await realpath(await mkdtemp(join(tmpdir(),"paasta-terminal-broker-")));
 const sessionID="ses_terminal",workspace=join(root,"repo");await mkdir(workspace);
 let owner="test",revision=1,now=0,consumed=0;
 const broker=createOpenCodeV2TerminalBroker({
   resolveScope:id=>id===sessionID?{owner,revision,workspace}:null,
   consumeApproval:({consent,preview,owner,revision})=>{consumed++;return consent===preview.ticket+":confirmed"&&owner==="test"&&revision===1;},
   clock:()=>now,
 });
 const preview=action=>broker.preview({sessionID,action});
 const request=(p,extra={})=>({...{sessionID:p.sessionID,action:p.action,ticket:p.ticket,consent:p.ticket+":confirmed"},...extra});
 try{
   assert.equal(broker.catalog().length,10);assert(!JSON.stringify(broker.catalog()).includes("native"));
   await assert.rejects(preview("node --eval arbitrary"),{status:400});
   await assert.rejects(broker.preview({sessionID,action:"node.version",command:"powershell"}),{status:400});
   const before=await preview("node.version");
   assert.equal(consumed,0);
   await assert.rejects(broker.run(request(before,{action:"node.help"})),{status:403});
   await assert.rejects(broker.run(request(before,{sessionID:"ses_other"})),{status:403});
   await assert.rejects(broker.run(request(before,{consent:"fake"})),{status:403});
   await assert.rejects(broker.run(request(before)),{status:403});
   const valid=await preview("node.version");
   const replies=await Promise.allSettled([broker.run(request(valid)),broker.run(request(valid))]);
   assert.equal(replies.filter(x=>x.status==="fulfilled").length,1);
   const one=replies.find(x=>x.status==="fulfilled").value;
   assert.deepEqual(one,{action:"node.version",readOnly:true,result:{exitCode:0,stdout:process.version,stderr:""}});
   const help=await broker.run(request(await preview("node.help")));
   assert.match(help.result.stdout,/Usage: node/);
   assert(help.result.stdout.length<48*1024);
   const stale=await preview("node.version");owner="another";await assert.rejects(broker.run(request(stale)),{status:409});owner="test";
   const expired=await preview("node.version");now=120001;await assert.rejects(broker.run(request(expired)),{status:403});
   const metadata=async action=>(await broker.run(request(await preview(action)))).result;
   assert.deepEqual(await metadata("project.package-info"),{available:false,reason:"missing"});
   const pkg=join(workspace,"package.json");
   await writeFile(pkg,JSON.stringify({name:"PRIVATE_PACKAGE",dependencies:{private_dependency:"PRIVATE"},scripts:{postinstall:"PRIVATE_SCRIPT"},engines:{node:">=20"}}));
   const summary=await metadata("project.package-info");
   assert.deepEqual(summary,{available:true,dependencies:1,devDependencies:0,scripts:1,declaresNodeEngine:true,workspaceConfigured:false});
   assert.doesNotMatch(JSON.stringify(summary),/PRIVATE|private_dependency/);
   const config=join(workspace,"tsconfig.json");
   const privatePath=join(root,"outside.json");
   await writeFile(privatePath,'{"compilerOptions":{"strict":true},"extends":"PRIVATE"}');
   await link(privatePath,config);
   await assert.rejects(metadata("project.tsconfig-info"),{status:422});
   await rm(config);assert.equal((await lstat(privatePath)).nlink,1);
   await writeFile(config,'{"compilerOptions":{"strict":true,"noEmit":true},"extends":"PRIVATE"}');
   assert.deepEqual(await metadata("project.tsconfig-info"),{available:true,compilerOptionCount:2,strict:true,noEmit:true,extendsConfigured:true});
   await writeFile(config,"{"+ " ".repeat(192*1024)+"}");
   await assert.rejects(metadata("project.tsconfig-info"),{status:422});
   assert.match(await readFile(privatePath,"utf8"),/PRIVATE/);
   const source=join(workspace,"fixture.mjs");
   const check=(action,at)=>broker.preview({sessionID,action,...(at===undefined?{}:{source:at})});
   const doCheck=async(action,at)=>broker.run(request(await check(action,at),at===undefined?{}:{source:at}));
   await writeFile(source,'throw new Error("DO_NOT_EXECUTE"); import "./missing-module.mjs";');
   const validSyntax=await doCheck("node.check-module","fixture.mjs");
   assert.deepEqual(validSyntax.result,{exitCode:0,valid:true});
   await writeFile(source,'// private-1\nconst PRIVATE_IDENTIFIER = ;');
   const invalidSyntax=await doCheck("node.check-module","fixture.mjs");
   assert.deepEqual(invalidSyntax.result,{exitCode:1,valid:false,line:2});
   assert.doesNotMatch(JSON.stringify(invalidSyntax),/PRIVATE|fixture[.]mjs/);
   await assert.rejects(check("node.check-commonjs","fixture.mjs"),{status:400});
   await assert.rejects(check("node.check-module","../fixture.mjs"),{status:400});
   await assert.rejects(check("node.check-module",".env.js"),{status:400});
   await assert.rejects(check("node.check-module","node_modules/demo.js"),{status:400});
   const planned=await check("node.check-module","fixture.mjs");
   await assert.rejects(broker.run(request(planned,{source:"different.mjs"})),{status:403});
   await writeFile(source,"const stale = true;");
   await assert.rejects(broker.run(request(planned,{source:"fixture.mjs"})),{status:409,code:"terminal_source_changed"});
   const tree=await doCheck("project.tree",undefined);
   assert(tree.result.entries.some(item=>item.path==="fixture.mjs"));
   await writeFile(join(workspace,"view.py"),"import pathlib\ndef render():\n    return 42\n");
   const outline=await doCheck("source.outline","view.py");
   assert.match(JSON.stringify(outline.result),/render/);
   assert.doesNotMatch(JSON.stringify(outline.result),/return 42/);
   const imports=await doCheck("source.imports","view.py");
   assert.match(JSON.stringify(imports.result),/pathlib/);
   const prior=await check("source.outline","view.py");
   await writeFile(join(workspace,"view.py"),"def updated():\n    pass\n");
   await assert.rejects(broker.run(request(prior,{source:"view.py"})),{status:409,code:"terminal_source_changed"});
   await writeFile(join(workspace,".env"),"SECRET=hidden");
   assert.doesNotMatch(JSON.stringify((await doCheck("project.tree",undefined)).result),/\.env|SECRET/);
   const testFile="project.test.mjs";
   await writeFile(join(workspace,testFile),'import test from "node:test"; test("benign fixture",()=>{console.log("PRIVATE_TEST_OUTPUT")});');
   await assert.rejects(check("node.test-file","fixture.mjs"),{status:400});
   const testPreview=await check("node.test-file",testFile);
   assert.equal(testPreview.executesProjectCode,true);
   assert.equal(testPreview.readOnly,false);
   const testResult=await broker.run(request(testPreview,{source:testFile}));
   assert.deepEqual(testResult,{action:"node.test-file",readOnly:false,result:{exitCode:0,passed:true}});
   await assert.rejects(broker.run(request(testPreview,{source:testFile})),{status:403});
   await writeFile(join(workspace,testFile),'import test from "node:test"; test("failure fixture",()=>{throw Error("PRIVATE_TEST_OUTPUT")});');
   assert.deepEqual((await doCheck("node.test-file",testFile)).result,{exitCode:1,passed:false});
   const external=join(root,"outside.js");await writeFile(external,"const outside = true;");
   await link(external,join(workspace,"linked.js"));
   await assert.rejects(check("node.check-module","linked.js"),{status:422});

 }finally{
   const current=await realpath(root);
   if(dirname(current)===await realpath(tmpdir())&&/paasta-terminal-broker-[a-zA-Z0-9]+$/.test(current))await rm(current,{recursive:true,force:true});
 }
});
