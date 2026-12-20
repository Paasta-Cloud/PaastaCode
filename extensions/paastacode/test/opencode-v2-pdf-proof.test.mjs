import test from "node:test";
import assert from "node:assert/strict";
import {createOpenCodeV2PdfProofGate,hasOpenCodeV2PdfRouteProof} from "../src/opencode-v2-pdf-proof.mjs";
import {createOpenCodeV2AttachmentBody} from "../src/opencode-v2-attachments.mjs";

const route={providerID:"paasta-responses",accountMode:"subscription",modelID:"glm/fixture",
 accountBinding:"synthetic_account",catalogGeneration:"catalog_generation",source:"paasta-subscription",
 inputModalities:["text","file"]};
const pdf={name:"fixture.pdf",data:Buffer.from("%PDF-1.6\n%%EOF").toString("base64")};
const receipt=(checkedAt,overrides={})=>({checkedAt,environment:"provider",scope:route,path:"/responses",
 attachment:"responses.input_file:application/pdf",httpStatus:200,streamCompleted:true,syntheticPdfOnly:true,
 outputProvesPdfRead:true,...overrides});
test("no receipt, boolean, plain object, or cloned proof gives authorization",async()=>{
 const gate=createOpenCodeV2PdfProofGate({validateReceipt:()=>null});
 await assert.rejects(gate.prove(route,{}),{status:415});
 for(const pdfProof of [undefined,true,{},JSON.parse('{"checkedAt":0}'),"yes"]){
   assert.equal(hasOpenCodeV2PdfRouteProof(pdfProof,route),false);
   assert.throws(()=>createOpenCodeV2AttachmentBody({text:"Hi",files:[pdf]},{...route,pdfProof,verifiedPdfResponses:true}),{status:415});
 }
});

test("future receipt verifies typed file, successful completed response and exact credentials/route",async()=>{
 const now=1000000,gate=createOpenCodeV2PdfProofGate({clock:()=>now,validateReceipt:({receipt})=>receipt});
 for(const bad of [{path:"/chat/completions"},{attachment:"data:text/plain"},{httpStatus:400},{streamCompleted:false},
   {syntheticPdfOnly:false},{outputProvesPdfRead:false},{checkedAt:now+1},{checkedAt:now-300000},
   {scope:{...route,modelID:"other"}},{scope:{...route,accountMode:"payg"}},
   {scope:{...route,catalogGeneration:"another_generation"}}]){
   await assert.rejects(gate.prove(route,receipt(now,bad)),{status:415});
 }
 const proof=await gate.prove(route,receipt(now));
 assert.equal(hasOpenCodeV2PdfRouteProof(proof,route),true);
 assert.equal(hasOpenCodeV2PdfRouteProof(JSON.parse(JSON.stringify(proof)),route),false);
});

test("route proof expires, scopes to catalogue generation/account, and cannot be borrowed from an isolated fixture",async()=>{
 let now=1000000;
 const provider=createOpenCodeV2PdfProofGate({clock:()=>now,validateReceipt:({receipt})=>receipt});
 const sample=await provider.prove(route,receipt(now));
 for(const mismatch of [{providerID:"paasta"},{modelID:"other"},{accountMode:"payg"},
   {accountBinding:"another_account"},{catalogGeneration:"another_generation"}]){
   assert.equal(hasOpenCodeV2PdfRouteProof(sample,{...route,...mismatch}),false);
 }
 const fixture=createOpenCodeV2PdfProofGate({environment:"isolated-fixture",clock:()=>now,validateReceipt:({receipt})=>receipt});
 const mock=await fixture.prove(route,receipt(now,{environment:"isolated-fixture"}));
 assert.equal(hasOpenCodeV2PdfRouteProof(mock,route,{isolatedFixture:true}),true);
 assert.equal(hasOpenCodeV2PdfRouteProof(mock,route),false);
 const body=createOpenCodeV2AttachmentBody({text:"Hi",files:[pdf]},{...route,pdfProof:sample});
 assert.equal(body.files[0].uri,"data:application/pdf;base64,"+pdf.data);
 now+=300000;
 assert.equal(hasOpenCodeV2PdfRouteProof(sample,route),false);
 assert.throws(()=>createOpenCodeV2AttachmentBody({text:"Hi",files:[pdf]},{...route,pdfProof:sample}),{status:415});
});

