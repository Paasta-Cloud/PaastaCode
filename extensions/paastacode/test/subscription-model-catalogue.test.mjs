import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {PaastaAccount} from "../src/account.mjs";
const id="z-ai/glm-5.3-flash";
const entitlement=(mode="subscription",tenantId="tenant")=>({account:{id:"owner",tenantId},coding:{mode},
 models:[{id,input_modalities:["text","image","video","file"],name:"GLM",input_toman_per_million:10},
 {id:id+":tee",input_modalities:["text","image"]}]});
test("subscription input modalities bind to the matching key and exact id, and fail closed",async()=>{
 const auth=[];
 let mode="base";
 const remote=createServer((req,res)=>{
   assert.equal(req.method,"GET");assert.equal(req.url,"/api/ai/v1/models");
   auth.push(req.headers.authorization);
   if(mode==="unavailable"){res.writeHead(503).end();return;}
   res.setHeader("Content-Type","application/json");
   const row={id,input_modalities:req.headers.authorization==="Bearer key-b"?["text","image"]:["text","file"]};
   res.end(JSON.stringify({data:mode==="duplicate"?[row,{id,input_modalities:["text","image"]}]:[row]}));
 });
 await new Promise(resolve=>remote.listen(0,"127.0.0.1",resolve));
 const a=new PaastaAccount("http://127.0.0.1:"+remote.address().port);
 try{
  a.credentials={token:"device",aiKey:"key-a"};
  const wallet=entitlement("payg");
  assert.equal(await a.refreshModelModalities(wallet),wallet);assert.deepEqual(auth,[]);
  const sub=entitlement(),[one,two]=await Promise.all([a.refreshModelModalities(sub),a.refreshModelModalities(sub)]);
  assert.deepEqual(one,two);assert.deepEqual(auth,["Bearer key-a"]);
  assert.deepEqual(one.models[0].input_modalities,["text","file"]);
  assert.equal(one.models[0].input_modalities_source,"paasta-subscription");
  assert.equal(one.models[0].input_toman_per_million,10);
  assert.deepEqual(one.models[1].input_modalities,["text"]);assert.equal(one.models[1].input_modalities_source,"unverified-subscription");
  assert.deepEqual(sub.models[0].input_modalities,["text","image","video","file"]);
  a.credentials={token:"device",aiKey:"key-b"};
  assert.deepEqual((await a.refreshModelModalities(sub)).models[0].input_modalities,["text","image"]);
  assert.deepEqual(auth,["Bearer key-a","Bearer key-b"]);
  mode="unavailable";
  assert.deepEqual((await a.refreshModelModalities(sub,{force:true})).models[0].input_modalities,["text"]);
  mode="duplicate";
  assert.equal((await a.refreshModelModalities(entitlement("subscription","new-tenant"))).models[0].input_modalities_source,"unverified-subscription");
  assert.deepEqual(auth,["Bearer key-a",...Array(7).fill("Bearer key-b")]);
 }finally{remote.closeAllConnections();await new Promise(r=>remote.close(r));}
});
