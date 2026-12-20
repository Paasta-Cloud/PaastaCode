import assert from "node:assert/strict";
import test from "node:test";
import {directPdfModel,directPdfModels,validateDirectPdfPart} from "../src/direct-pdf.mjs";
import {maxDirectPdfBytes} from "../web/attachment-policy.js";
import {authorizeOpenCodeV2Wire} from "../src/opencode-v2-runtime.mjs";

const origin="https://console.paasta.cloud",sessionId="ses_direct_fixture";
const subscription={coding:{mode:"subscription"},models:[{id:directPdfModel,input_modalities:["text","file"],input_modalities_source:"paasta-subscription"}]};
const raw=Buffer.from("%PDF-1.4\n% synthetic one-page attachment\n%%EOF\n");
const file={filename:"sample.pdf",mime:"application/pdf",url:"data:application/pdf;base64,"+raw.toString("base64")};
test("direct PDF requires the tested Paasta subscription catalogue and a bounded PDF",()=>{
 assert.deepEqual(directPdfModels(origin,subscription),[directPdfModel]);
 assert.deepEqual(directPdfModels(origin,{...subscription,coding:{mode:"payg"}}),[]);
 assert.deepEqual(directPdfModels("https://external.test",subscription),[]);
 assert.deepEqual(directPdfModels(origin,{...subscription,models:[{...subscription.models[0],input_modalities_source:"unverified-subscription"}]}),[]);
 assert.deepEqual(validateDirectPdfPart(file),file);
 assert.throws(()=>validateDirectPdfPart({...file,filename:"../sample.pdf"}),{code:"invalid_direct_pdf"});
 assert.throws(()=>validateDirectPdfPart({...file,url:"data:application/pdf;base64,"+Buffer.from("not pdf").toString("base64")}),{code:"invalid_direct_pdf"});
 assert.throws(()=>validateDirectPdfPart({...file,url:"data:application/pdf;base64,"+"A".repeat(maxDirectPdfBytes*2)}),{code:"invalid_direct_pdf"});
});
test("approved direct PDF is inserted into exactly one current provider call and never native history",()=>{
 const pending=new Map([[sessionId,{modelID:directPdfModel,text:"Read the approved PDF.",history:[{role:"user",content:"Earlier text"}],pdf:validateDirectPdfPart(file),path:"/chat/completions",expires:Date.now()+10_000}]]);
 const make=()=>({model:directPdfModel,stream:true,messages:[{role:"user",content:[{type:"text",text:"Read the approved PDF."}]}]});
 for(const shape of [{path:"/responses",payload:make()},{path:"/chat/completions",payload:{...make(),model:"other"}},{path:"/chat/completions",payload:{...make(),messages:[{role:"user",content:"changed"}]}},{path:"/chat/completions",payload:{...make(),messages:[{role:"user",content:[{type:"text",text:"Read the approved PDF."},{type:"file",file:{filename:"untrusted.pdf",file_data:file.url}}]}]}}]){
   assert.equal(authorizeOpenCodeV2Wire({sessionId,...shape},pending),false);
 }
 const payload=make();
 assert.equal(authorizeOpenCodeV2Wire({sessionId,path:"/chat/completions",payload},pending),true);
 assert.equal(payload.messages[1].content,"Earlier text");
 assert.deepEqual(payload.messages.at(-1).content,[{type:"text",text:"Read the approved PDF."},{type:"file",file:{filename:file.filename,file_data:file.url}}]);
 assert.equal(authorizeOpenCodeV2Wire({sessionId,path:"/chat/completions",payload:make()},pending),false);
});
