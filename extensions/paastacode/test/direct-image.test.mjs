
import assert from "node:assert/strict";
import test from "node:test";
import {directImageModels,validateDirectImagePart} from "../src/direct-image.mjs";
import {authorizeOpenCodeV2Wire} from "../src/opencode-v2-runtime.mjs";
import {maxInlineFile} from "../web/attachment-policy.js";
const origin="https://console.paasta.cloud",id="z-ai/glm-5.3-flash",sessionId="ses_image_fixture";
const model={id,codingSubscription:true,input_modalities_source:"paasta-subscription",input_modalities:["text","image"]};
const context={coding:{mode:"subscription",active:true},models:[model]};
const png=Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLttAAAAABJRU5ErkJggg==","base64");
const file=(filename,mime,bytes)=>({type:"file",filename,mime,url:"data:"+mime+";base64,"+bytes.toString("base64")});
test("only active official same-key subscription catalogue exposes direct image",()=>{
 assert.deepEqual(directImageModels(origin,context),[id]);
 for(const x of [{...context,coding:{mode:"payg",active:true}},{...context,coding:{mode:"subscription",active:false}},
  {...context,models:[model,model]},{...context,models:[{...model,codingSubscription:false}]},
  {...context,models:[{...model,input_modalities:["text","file"]}]},{...context,models:[{...model,input_modalities_source:"public"}]}])
  assert.deepEqual(directImageModels(origin,x),[]);
 assert.deepEqual(directImageModels("https://elsewhere.test",context),[]);
});
test("three formats, matching file signature, canonical base64 and exact size ceiling",()=>{
 for(const item of [file("a.PNG","image/png",png),file("x.jpeg","image/jpeg",Buffer.from("ffd8ff00","hex")),
  file("x.webp","image/webp",Buffer.from("RIFF____WEBP","ascii"))])
  assert.deepEqual(validateDirectImagePart(item),item);
 const sized=n=>{const b=Buffer.alloc(n);png.copy(b);return file("boundary.png","image/png",b);};
 assert.doesNotThrow(()=>validateDirectImagePart(sized(maxInlineFile)));
 for(const bad of [sized(maxInlineFile+1),file("../x.png","image/png",png),file("x.jpg","image/jpeg",png),file("x.gif","image/gif",Buffer.from("GIF89a"))])
  assert.throws(()=>validateDirectImagePart(bad),{code:"invalid_direct_image"});
});
test("image only enters exactly one same-model Chat Completions user message, not unrelated history",()=>{
 const approved=validateDirectImagePart(file("fixture.png","image/png",png)), text="What color is shown?";
 const p=new Map([[sessionId,{modelID:id,text,history:[{role:"user",content:"Earlier question"}],directImage:approved,path:"/chat/completions",expires:Date.now()+10000}]]);
 const chat=()=>({model:id,stream:true,messages:[{role:"user",content:"native unrelated prior message"},{role:"user",content:text}]});
 const scope={sessionId,path:"/chat/completions"};
 assert.equal(authorizeOpenCodeV2Wire({...scope,path:"/responses",payload:chat()},p),false);
 assert.equal(authorizeOpenCodeV2Wire({...scope,payload:{...chat(),model:"other"}},p),false);
 assert.equal(authorizeOpenCodeV2Wire({...scope,payload:{...chat(),messages:[{role:"user",content:[{type:"text",text},{type:"image_url",image_url:{url:approved.url}}]}]}},p),false);
 const payload=chat();
 assert.equal(authorizeOpenCodeV2Wire({...scope,payload},p),true);
 assert.equal(payload.messages[1].content,"Earlier question");
 assert.deepEqual(payload.messages.at(-1),{role:"user",content:[{type:"text",text},{type:"image_url",image_url:{url:approved.url}}]});
 assert.equal(authorizeOpenCodeV2Wire({...scope,payload:chat()},p),false);
});

