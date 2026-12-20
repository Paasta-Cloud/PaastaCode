import {test} from "node:test";
import assert from "node:assert/strict";
import {terminalReport} from "../web/workbench.js";

const end="\n\n<shell_metadata>\nshell tool terminated command after exceeding timeout 4000 ms. If this command is expected to take longer and is not waiting for interactive input, retry with a larger timeout value in milliseconds.\n</shell_metadata>";
test("OpenCode stdout while running, final output on completion, and independent error details",()=>{
 const line="first\n";
 assert.deepEqual(terminalReport({state:{status:"running",metadata:{output:line},output:"stale"}}),
   {raw:line,error:"",exit:null,timeoutMs:null});
 assert.deepEqual(terminalReport({state:{status:"completed",metadata:{output:line,exit:1},output:line+"second",error:"Failure"}}),
   {raw:line+"second",error:"Failure",exit:1,timeoutMs:null});
});
test("only distinguish timeout if native wrapper follows transcript rather than mimicking it inside stdout",()=>{
 const sample={status:"completed",input:{timeout:4000},metadata:{output:"first\n",exit:null},output:"first\n"+end};
 assert.deepEqual(terminalReport({state:sample}),{raw:"first\n",error:"",exit:null,timeoutMs:4000});
 assert.equal(terminalReport({state:{...sample,metadata:{...sample.metadata,output:sample.output}}}).timeoutMs,null);
 assert.equal(terminalReport({state:{...sample,input:{timeout:5000}}}).timeoutMs,null);
 assert.equal(terminalReport({state:{...sample,metadata:{...sample.metadata,exit:0}}}).timeoutMs,null);
});
