import test from "node:test";
import assert from "node:assert/strict";
import {activeScreenshotBinding} from "../src/desktop-screenshot-policy.mjs";
const ses="ses_ScreenshotTest",msg="msg_ScreenshotTest",call="call_fixture";
const model="z-ai/glm-5.3-flash";
function setup(name,fundingMode,modalities=["text","image"],source){
 const runtime={url:"http://127.0.0.1:1",async call(path){
   if(path==="/session/status")return {[ses]:{type:"busy"}};
   return [{info:{role:"assistant",sessionID:ses,id:msg,providerID:"paasta",modelID:name},parts:[
    {type:"tool",tool:"paasta_workspace_desktop",state:{status:"running",input:{action:"screenshot"}},sessionID:ses,messageID:msg,callID:call}
   ]}];
 }};
 return activeScreenshotBinding({runtime,fundingMode,models:[{id:name,input_modalities:modalities,input_modalities_source:source}],engineModels:{[name]:{attachment:true,modalities:{input:["text","image"]}}}});
}
test("subscription screenshot depends on the exact credential-bound catalogue, not public flags or a fixed denylist",async()=>{
 const trusted="paasta-subscription";
 for(const id of [model,model+":tee"]){
  const result=await setup(id,"subscription",["text","file"],trusted);
  assert.equal(result.fallback.reason,"subscription-image-not-supported");assert.equal(result.fallback.imageSent,false);
  assert.equal((await setup(id,"payg")).binding.model,id);
  assert.equal((await setup(id,"subscription")).fallback.reason,"unverified-subscription-catalogue");
  assert.equal((await setup(id,"subscription",["text","image"],trusted)).binding.model,id);
 }
 assert.equal((await setup("vision_control","subscription",["text","image"],trusted)).binding.model,"vision_control");
});
