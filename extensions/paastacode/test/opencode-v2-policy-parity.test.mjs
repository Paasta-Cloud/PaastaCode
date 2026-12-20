import test from "node:test";
import assert from "node:assert/strict";
import {auditPaastaV2PermissionParity,buildOpenCodeV2PermissionFixture,openCodeV2PermissionFixtureResource,translateOpenCodeV2StagedText} from "../src/opencode-v2-policy-parity.mjs";
import {withOpenCodeV2Lab} from "../src/opencode-v2-lab.mjs";

test("no Paasta access profile is silently promoted or broadened",()=>{
 for(const phase of ["plan","build"])for(const mode of ["review","full"]){
   const audit=auditPaastaV2PermissionParity({mode,phase,skillPaths:["/synthetic/skills"]});
   assert.equal(audit.ready,false);
   assert(audit.actions.includes("external_directory")||mode==="full"&&phase==="build");
   assert(audit.blockers.includes("v2_skill_directory_allowlist_not_translatable"));
 }
 assert(auditPaastaV2PermissionParity({mode:"full"}).blockers.includes("v2_wildcard_allow_not_translatable"));
 assert.throws(()=>auditPaastaV2PermissionParity({mode:"unknown"}),{status:501});
});
test("prompt cannot acquire an execution, model, tools or attachments via silent translation",()=>{
 assert.deepEqual(translateOpenCodeV2StagedText({parts:[{type:"text",text:"Fixture"}]}),{text:"Fixture",resume:false});
 for(const input of [{parts:[{type:"file",url:"file:///fixture"}]},
   {agent:"unknown",parts:[{type:"text",text:"Fixture"}]},{parts:[{type:"text",text:"Fixture"}],resume:true},
   {parts:[{type:"text",text:"Hi"},{type:"text",text:"World"}]},{parts:[{type:"text",text:"A",synthetic:true}]}]){
   assert.throws(()=>translateOpenCodeV2StagedText(input),{status:501});
 }
});
const binary=process.env.PAASTA_OPENCODE_V2_LAB_BINARY;
test("real V2 accepts only the precise read permission and keeps the prompt staged",{skip:!binary},async()=>{
 await withOpenCodeV2Lab(binary,async({request})=>{
   const body={title:"synthetic",permissions:buildOpenCodeV2PermissionFixture({read:"allow"})};
   const create=await request("/api/session",{method:"POST",body});
   const id=create.data.data.id, route="/api/session/"+id;
   const check=async(action,resource)=>{
     const response=await request(route+"/permission",{method:"POST",body:{action,resources:[resource]}});
     assert.equal(response.status,200);return response.data.data.effect;
   };
   const r=openCodeV2PermissionFixtureResource;
   assert.equal(await check("read",r),"allow");
   assert.equal(await check("read",".env"),"deny");
   assert.equal(await check("read","other/"+r),"deny");
   assert.equal(await check("edit",r),"deny");
   assert.equal(await check("shell",r),"deny");
   assert.equal(await check("external_directory",r),"deny");
   const reply=await request(route+"/prompt",{method:"POST",body:translateOpenCodeV2StagedText({parts:[{type:"text",text:"Synthetic prompt"}]})});
   assert.equal(reply.status,200);
   assert.equal((await request(route+"/inbox")).data.data[0]?.payload.text,"Synthetic prompt");
   assert.deepEqual((await request("/api/session/active")).data.data,{});
 });
});

