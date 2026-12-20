import test from "node:test";
import assert from "node:assert/strict";
import {verificationEvidence,attestVerification,classifyVerificationCommand} from "../src/aura-evidence.mjs";
const user=(id="msg_o",time=5)=>({info:{id,role:"user",time:{created:time}},parts:[{type:"text",text:"Improve tests"}]});
const assistant=(...parts)=>({info:{role:"assistant"},parts});
const shell=(command="node --test",exit=0,extra={})=>({id:"prt_a",type:"tool",tool:"bash",
  state:{input:{command},status:"completed",metadata:{exit},output:"TAP version 13\n# tests 3\n# pass 3",time:{start:10,end:15},...extra}});
test("native numeric exit is necessary; user, tool payloads and agent prose cannot confer success",()=>{
 const fake={type:"tool",tool:"made_up",state:{status:"completed",metadata:{exit:0},output:"all checks passed"}};
 assert.equal(verificationEvidence([user(),assistant({type:"text",text:"Tests passed"},fake)]).status,"NOT_VERIFIED");
 assert.equal(verificationEvidence([user(),assistant(shell("node --test","0"))]).status,"NOT_VERIFIED");
 assert.equal(verificationEvidence([user(),assistant(shell("node --test",0,{metadata:{output:"exit: 0"}}))]).status,"NOT_VERIFIED");
 assert.equal(verificationEvidence([user(),assistant(shell("node --test",0,{output:"Warning: node:test run() is being called recursively within a test file. skipping running files."}))]).status,"NOT_VERIFIED");
 assert.equal(verificationEvidence([user(),assistant(shell("node --test",0,{output:"# tests 0\n# pass 0"}))]).status,"NOT_VERIFIED");
 assert.equal(verificationEvidence([user(),assistant(shell("node --test",7))]).status,"FAILED");
 const good=verificationEvidence([user(),assistant(shell())]);
 assert.equal(good.status,"PASSED");assert.equal(good.verifiedLevel,2);assert.equal(good.checks[0].reason,"zero-exit");
 assert(!JSON.stringify(good).includes("TAP version"));assert(!JSON.stringify(good).includes("node --test"));
 assert.equal(verificationEvidence([user(),assistant(shell())],{requiredLevel:3}).status,"NOT_VERIFIED");
});
test("new edit makes older check stale, newer check again qualifies; scope latest user",()=>{
 const mutation={type:"tool",tool:"edit",state:{status:"completed",time:{start:16,end:22}}};
 const current=shell("node --test",0,{time:{start:23,end:25}});
 assert.equal(verificationEvidence([user(),assistant(shell(),mutation)]).staleCount,1);
 assert.equal(verificationEvidence([user(),assistant(shell(),mutation)]).status,"NOT_VERIFIED");
 assert.equal(verificationEvidence([user(),assistant(shell(),mutation,current)]).status,"PASSED");
 assert.equal(verificationEvidence([user(),assistant(shell(),{...mutation,state:{status:"running"}},current)]).status,"NOT_VERIFIED");
 assert.equal(verificationEvidence([user(),assistant(shell()),user("msg_next",30)]).status,"NOT_VERIFIED");
 assert.equal(verificationEvidence([user(),assistant(shell()),user("msg_next",30)],{afterMessageId:"msg_o"}).status,"PASSED");
});
test("do not count commands targeting another workspace or running wrapper chains",()=>{
 assert.equal(verificationEvidence([user(),assistant(shell("npm run build",0,{input:{command:"npm run build",workdir:"D:\\other"}}))],{workspace:"D:\\work"}).status,"NOT_VERIFIED");
 for(const bad of ["npm test || true","node --test & exit 0","npm test -- --passWithNoTests","pytest --collect-only","npm.cmd run lint -- --fix","eslint --fix","tsc --version","playwright test --list","node --test; echo pass","./node --test","go test ./... && npm test"])
   assert.equal(classifyVerificationCommand(bad),null,bad);
 for(const [cmd,kind] of [["npm.cmd run lint","lint"],["node --test test/f.mjs","unit"],["python -m pytest","unit"],["npm run test:integration","integration"],["playwright test","browser"],["ruff check .","lint"],["go test ./...","unit"]])
   assert.equal(classifyVerificationCommand(cmd),kind,cmd);
});
test("actor observations need trusted in-process attestation and are never inferred from parsed JSON",()=>{
 const atom=attestVerification({kind:"browser",status:"PASSED",timestamp:25,startedAt:20});
 const history=[user(),assistant(shell())];
 assert.equal(verificationEvidence(history,{actorChecks:[JSON.parse(JSON.stringify(atom))],requiredLevel:4}).status,"NOT_VERIFIED");
 assert.equal(verificationEvidence(history,{actorChecks:[atom],requiredLevel:4}).status,"PASSED");
 const observer=attestVerification({kind:"independent",status:"PASSED",timestamp:25});
 const mutation={type:"tool",tool:"edit",state:{status:"completed",time:{start:16,end:30}}};
 assert.equal(verificationEvidence([...history,assistant(mutation)],{actorChecks:[observer],requiredLevel:5}).status,"NOT_VERIFIED");
 assert.throws(()=>attestVerification({kind:"browser",status:"PASSED",timestamp:8,startedAt:20}),TypeError);
});
