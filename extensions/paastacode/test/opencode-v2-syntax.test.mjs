import test from "node:test";
import assert from "node:assert/strict";
import {access,mkdtemp,realpath,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {dirname,join} from "node:path";
import {parseOpenCodeV2SyntaxCommand,prepareOpenCodeV2SyntaxCheck} from "../src/opencode-v2-syntax.mjs";
import {createOpenCodeV2TerminalBroker} from "../src/opencode-v2-terminal-broker.mjs";

test("explicit slash syntax supports only safe relative JavaScript paths",()=>{
 assert.deepEqual(parseOpenCodeV2SyntaxCommand(" /syntax src/main.js "),{action:"node.check-module",source:"src/main.js"});
 assert.deepEqual(parseOpenCodeV2SyntaxCommand("/syntax cli.mjs"),{action:"node.check-module",source:"cli.mjs"});
 assert.deepEqual(parseOpenCodeV2SyntaxCommand("/syntax cli.cjs"),{action:"node.check-commonjs",source:"cli.cjs"});
 for(const suffix of ["../private.js","C:/Users/test.js","/etc/test.js","file.js:other","file.js /more","file.js;whoami","node_modules/demo.js","nul.mjs","src/../file.js","src//file.js","--help","file.json","file.js\n/syntax second.js","a\\b.js","https://x/file.js"])assert.equal(parseOpenCodeV2SyntaxCommand("/syntax "+suffix),null);
 assert.equal(parseOpenCodeV2SyntaxCommand("Try /syntax file.js"),null);
});
test("local fixed Node stdin check never runs sources, and is one use with revision and source checks",async()=>{
 const base=await realpath(tmpdir()),workspace=await realpath(await mkdtemp(join(base,"paasta-syntax-check-")));
 let revision=1;
 const broker=createOpenCodeV2TerminalBroker({
  resolveScope:id=>id==="ses_owned"?{workspace,owner:"fixture",revision}:null,
  consumeApproval:({consent,preview})=>consent==="approve-exact-action-once"&&preview.readOnly===true,
 });
 const prepare=(text,extra)=>prepareOpenCodeV2SyntaxCheck({text,broker,sessionID:"ses_owned",consent:"approve-exact-action-once",...extra});
 try{
  const sideEffect=join(workspace,"must-not-exist");
  await writeFile(join(workspace,"valid.cjs"),"require('node:fs').writeFileSync("+JSON.stringify(sideEffect)+",'run');\n");
  await writeFile(join(workspace,"invalid.mjs"),"// safe fixture\nconst = 2;\n");
  const check=await prepare("/syntax valid.cjs");
  assert.deepEqual(await check({action:"node.test-file",source:"other.js",shell:true}),{valid:true,exitCode:0});
  assert.deepEqual(await check(),{code:"syntax-check-used"});
  await assert.rejects(access(sideEffect),{code:"ENOENT"});
  const bad=await prepare("/syntax invalid.mjs");
  assert.deepEqual(await bad(),{valid:false,exitCode:1,line:2});
  const wrong=await prepare("/syntax invalid.mjs",{sessionID:"ses_unowned"});
  assert.deepEqual(await wrong(),{code:"syntax-check-unavailable"});
  const altered=await prepare("/syntax invalid.mjs");
  await writeFile(join(workspace,"invalid.mjs"),"const valid = 1;");
  assert.deepEqual(await altered(),{code:"syntax-check-unavailable"});
  const loggedOut=await prepare("/syntax invalid.mjs");
  revision=2;assert.deepEqual(await loggedOut(),{code:"syntax-check-unavailable"});
  const signal=new AbortController();
  const stopped=await prepare("/syntax invalid.mjs",{signal:signal.signal});
  signal.abort();assert.deepEqual(await stopped(),{code:"syntax-check-cancelled"});
 }finally{
  if(await realpath(workspace).catch(()=>null)===workspace&&dirname(workspace)===base)await rm(workspace,{recursive:true,force:true});
 }
});
