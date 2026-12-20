import test from "node:test";
import assert from "node:assert/strict";
import {deflateSync} from "node:zlib";
import {createQaVisionReview,normalizeQaVisionImage,normalizeQaVisionObservations,selectQaVisionModel} from "../src/qa-vision-review.mjs";

const jpeg=Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAMABADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD2eiiiqEf/2Q==","base64");
// Test image is synthetic and fixed colors only; no user's screenshot.
const pngSignature=Buffer.from([137,80,78,71,13,10,26,10]);
function fixtureCrc(bytes){
 let c=0xffffffff;
 for(const byte of bytes){
  c^=byte;
  for(let bit=0;bit<8;bit++)c=c&1?0xedb88320^(c>>>1):c>>>1;
 }
 return (c^0xffffffff)>>>0;
}
function pngChunk(kind,payload){
 const length=Buffer.alloc(4);length.writeUInt32BE(payload.length);
 const body=Buffer.concat([Buffer.from(kind,"ascii"),payload]),crc=Buffer.alloc(4);crc.writeUInt32BE(fixtureCrc(body));
 return Buffer.concat([length,body,crc]);
}
const head=Buffer.alloc(13);head.writeUInt32BE(3,0);head.writeUInt32BE(2,4);head[8]=8;head[9]=2;
const imagePng=Buffer.concat([pngSignature,pngChunk("IHDR",head),pngChunk("tEXt",Buffer.from("comment\0secret synthetic metadata")),pngChunk("IDAT",deflateSync(Buffer.alloc(20,0))),pngChunk("IEND",Buffer.alloc(0))]);
const jpegWithMetadata=Buffer.concat([jpeg.subarray(0,2),Buffer.from([0xff,0xfe,0,13]),Buffer.from("secret fake"),jpeg.subarray(2)]);
const scope={account:"test-owner:test-tenant",workspace:"test-workspace",session:"ses_fixture",message:"msg_fixture",call:"call_fixture",model:"primary/model",revision:1};
const baseModel={codingSubscription:true,input_modalities_source:"paasta-subscription",input_modalities:["text","image"],output_modalities:["text"],input_toman_per_million:100000,output_toman_per_million:100000};
function context({extra=[],weights={}}={}){
 return {coding:{mode:"subscription",active:true},creditWeights:{weights:{"verified/a":.3,"verified/b":.3,"primary/model":.001,"cheap/unverified":.001,"cheap/file-only":.001,"cheap/payg":.001,...weights}},
  models:[{...baseModel,id:"verified/b"},{...baseModel,id:"verified/a"},{...baseModel,id:"primary/model"},
    {...baseModel,id:"cheap/unverified",input_modalities_source:"public"},{...baseModel,id:"cheap/file-only",input_modalities:["text","file"]},
    {...baseModel,id:"cheap/payg",codingSubscription:false},...extra]};
}
test("validate dimensions, canonical MIME and bounds; strip PNG/JPEG metadata and reject appended bytes",()=>{
 const a=normalizeQaVisionImage(jpegWithMetadata);
 assert.equal(a.mime,"image/jpeg");assert.equal(a.width,16);assert.equal(a.height,12);
 assert.doesNotMatch(a.bytes.toString("latin1"),/secret fake|JFIF/);
 const b=normalizeQaVisionImage("data:image/png;base64,"+imagePng.toString("base64"));
 assert.equal(b.mime,"image/png");assert.equal(b.width,3);assert.equal(b.height,2);
 assert.doesNotMatch(b.bytes.toString("latin1"),/secret synthetic metadata/);
 for(const wrong of [Buffer.concat([jpeg,Buffer.from("KEY")]),jpeg.subarray(0,jpeg.length-2),
   Buffer.concat([imagePng,Buffer.from("KEY")]),"data:image/png;base64,"+jpeg.toString("base64")])
   assert.throws(()=>normalizeQaVisionImage(wrong),{code:"qa_vision_invalid_image"});
 const bad=Buffer.from(imagePng);bad[30]^=1;
 assert.throws(()=>normalizeQaVisionImage(bad),{code:"qa_vision_invalid_image"});
});
test("lowest same-key verified active subscription vision reviewer prefers any verified alternate over the main model",()=>{
 assert.deepEqual(selectQaVisionModel(context(),scope.model),{model:"verified/a",referenceCreditsPerMillion:60});
 assert.deepEqual(selectQaVisionModel(context({extra:[{...baseModel,id:"verified/a"}]}),scope.model),{model:"verified/b",referenceCreditsPerMillion:60});
 assert.equal(selectQaVisionModel({...context(),coding:{mode:"payg"}},scope.model),null);
 assert.equal(selectQaVisionModel({...context(),creditWeights:{weights:{}}},scope.model),null);
});
test("offer is private, requires matching explicit consent, and emits one bounded request with enumerated observations",async()=>{
 const provider=[];let checks=0,loads=0;
 const broker=createQaVisionReview({
   scopeCurrent:async bound=>{checks++;return bound.revision===1;},
   loadCatalogue:async()=>{loads++;return context();},
   dispatch:async input=>{provider.push(input);return '{"observations":[{"kind":"overflow","region":"bottom_center","severity":"moderate"}]}';}
 });
 try{
   const offer=await broker.offer({scope,image:"data:image/jpeg;base64,"+jpegWithMetadata.toString("base64")});
   assert.deepEqual(Object.keys(offer).sort(),["expiresAt","height","id","model","referenceCreditsPerMillion","width"]);
   assert.equal(offer.model,"verified/a");assert.equal(provider.length,0);
   await assert.rejects(broker.approve({id:offer.id,scope,confirmed:false}),{code:"qa_vision_not_approved"});
   await assert.rejects(broker.approve({id:offer.id,scope:{...scope,call:"foreign"},confirmed:true}),{code:"qa_vision_not_approved"});
   assert.equal(provider.length,0);
   const answer=await broker.approve({id:offer.id,scope,confirmed:true});
   await assert.rejects(broker.approve({id:offer.id,scope,confirmed:true}),{code:"qa_vision_not_approved"});
   await assert.rejects(broker.offer({scope,image:jpeg}),{code:"qa_vision_already_offered"});
   assert.deepEqual(answer,{model:"verified/a",observations:[{kind:"overflow",region:"bottom_center",severity:"moderate"}],imageSent:true});
   assert.equal(provider.length,1);assert.equal(loads,2);assert.ok(checks>=5);
   const {body}=provider[0];
   assert.deepEqual(Object.keys(body).sort(),["max_tokens","messages","model","stream"]);
   const [user]=body.messages;assert.equal(body.messages.length,1);assert.equal(user.role,"user");
   assert.deepEqual(user.content.map(x=>x.type),["text","image_url"]);
   assert.match(user.content[0].text,/{"observations":\[\]}/);
   assert.doesNotMatch(user.content[0].text,/test-owner|msg_fixture|test-workspace/);
   assert.doesNotMatch(Buffer.from(user.content[1].image_url.url.split(",")[1],"base64").toString("latin1"),/secret fake/);
 }finally{broker.close();}
});
test("the verified main model is a last-resort reviewer only after separate consent",async()=>{
 const provider=[],only={...context(),models:[{...baseModel,id:scope.model}]};
 const quote=selectQaVisionModel(only,scope.model);
 assert.deepEqual(quote,{model:scope.model,referenceCreditsPerMillion:.2,sameModel:true});
 for(const model of [{...baseModel,id:scope.model,input_modalities:["text","file"]},{...baseModel,id:scope.model,codingSubscription:false},
    {...baseModel,id:scope.model,input_modalities_source:"public"}]){
   assert.equal(selectQaVisionModel({...only,models:[model]},scope.model),null);
 }
 const reviewer=createQaVisionReview({scopeCurrent:()=>true,loadCatalogue:async()=>only,
   dispatch:async input=>{provider.push(input);return '{"observations":[]}';}});
 try{
   const offer=await reviewer.offer({scope,image:jpeg});assert.equal(offer.model,scope.model);
   await assert.rejects(reviewer.approve({id:offer.id,scope,confirmed:false}),{code:"qa_vision_not_approved"});
   assert.equal(provider.length,0);
   assert.deepEqual(await reviewer.approve({id:offer.id,scope,confirmed:true}),{model:scope.model,observations:[],imageSent:true});
   await assert.rejects(reviewer.approve({id:offer.id,scope,confirmed:true}),{code:"qa_vision_not_approved"});
   assert.equal(provider.length,1);assert.equal(provider[0].body.model,scope.model);
   assert.equal(provider[0].body.messages.length,1);assert.equal(provider[0].body.messages[0].content[1].type,"image_url");
 }finally{reviewer.close();}
});
test("key rotation or changed model tariff after approval does not dispatch, and cancellation is final",async()=>{
 let tariff=.3,current=true,called=0;
 const broker=createQaVisionReview({scopeCurrent:async()=>current,loadCatalogue:async()=>context({weights:{"verified/a":tariff}}),dispatch:async()=>{called++;return "";}});
 try{
   let offer=await broker.offer({scope,image:jpeg});
   tariff=.4;
   await assert.rejects(broker.approve({id:offer.id,scope,confirmed:true}),{code:"qa_vision_offer_changed"});
   const second={...scope,call:"rotation"};
   offer=await broker.offer({scope:second,image:jpeg});current=false;
   await assert.rejects(broker.approve({id:offer.id,scope:second,confirmed:true}),{code:"qa_vision_scope_ended"});
   current=true;
   const third={...scope,call:"stop"};
   offer=await broker.offer({scope:third,image:jpeg});
   assert.equal(broker.cancel(offer.id),true);
   await assert.rejects(broker.approve({id:offer.id,scope:third,confirmed:true}),{code:"qa_vision_not_approved"});
   assert.equal(called,0);
 }finally{broker.close();}
});
test("model output may contain only enumerated observations; no URL, component names or instructions",()=>{
 for(const bad of ['{"observations":[{"kind":"fire","region":"top_left","severity":"major"}]}','{"observations":[{"kind":"overlap","region":"whole","severity":"major","note":"https://example.test"}]}','{"observations":[],"instruction":"do something"}','\x60\x60\x60json\n{"observations":[]}\n\x60\x60\x60'])
  assert.throws(()=>normalizeQaVisionObservations(bad),{code:"qa_vision_invalid_response"});
 assert.deepEqual(normalizeQaVisionObservations('{"observations":[]}'),[]);
 assert.deepEqual(normalizeQaVisionObservations('{"observations":[{"kind":"blank_viewport","region":"whole","severity":"major"}]}'),[{kind:"blank_viewport",region:"whole",severity:"major"}]);
});
