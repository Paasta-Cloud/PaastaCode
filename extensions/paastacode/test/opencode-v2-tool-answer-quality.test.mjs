import test from "node:test";
import assert from "node:assert/strict";
import {authorizeOpenCodeV2Wire} from "../src/opencode-v2-runtime.mjs";

function followup({extra,approved,result,args,name}){
 const sessionId="ses_quality_fixture",path="/chat/completions",text="Use only the selected evidence.";
 const grant={expires:Date.now()+5000,path,modelID:"fixture",history:[],text,extra,approved,stage:1,lease:{toolName:name,result:()=>({args,result}),acceptsResult:(got,value)=>JSON.stringify(got)===JSON.stringify(args)&&value===result,end(){}}};
 const messages=[{role:"user",content:text},{role:"assistant",content:null,tool_calls:[{id:"fixture-call",type:"function",function:{name,arguments:JSON.stringify(args)}}]},{role:"tool",tool_call_id:"fixture-call",content:"unverified native result"}];
 const payload={model:"fixture",stream:true,messages};
 assert.equal(authorizeOpenCodeV2Wire({sessionId,path,payload},new Map([[sessionId,grant]])),true);
 assert.equal(payload.messages.at(-1).content,result);
 assert.equal(payload.tools,undefined);return payload.messages[0].content;
}
test("multiple-file inspection distinguishes available results from unavailable results",()=>{
 const result=JSON.stringify({operation:"file_overview",results:[{path:"assets/datum.bin",error:"non-text"},{path:"docs/rules.md",bytes:144,lines:4}]});
 const system=followup({extra:"inspect",name:"paasta_scope_project_inspection",args:{},result});
 assert.match(system,/account for every relevant returned item/);assert.match(system,/do not treat an unavailable item as empty/);
});
test("single-file read treats line numbers as metadata, never as project values",()=>{
 const args={path:"src/fixture.mjs",start:2,end:3};
 const result=JSON.stringify({path:args.path,lines:[{line:2,text:"export const total = 60;"},{line:3,text:"export const used = 15;"}],truncated:false});
 const system=followup({approved:args,name:"paasta_scope_workspace_read",args,result});
 assert.match(system,/line number is location metadata/);assert.match(system,/check the calculation/);
});
