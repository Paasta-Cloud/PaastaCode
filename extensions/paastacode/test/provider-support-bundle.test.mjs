import {test} from "node:test";
import assert from "node:assert/strict";
import {crc32} from "node:zlib";
import {buildProviderSupportBundle} from "../src/provider-support-bundle.mjs";
const id="01234567-89ab-4cde-8f01-23456789abcd";
const fixture={schema:"paastacode.provider-support.v1",focus:{
  requestUtc:"2026-12-19T13:02:09.000Z",transport:"chat",model:"fixture-model",
  httpStatus:200,outcome:"response",requestId:id,diagnosticId:id,
  streamEnd:"in-band-error",streamFinish:"failed",content:"PRIVATE_PROMPT",
  shape:{bytes:100,requestStructure:{schema:"paastacode.provider-request-structure.v1",
    protocol:"chat",rootFields:["messages","PRIVATE_KEY"],
    sequence:{field:"messages",kind:"parts",total:1,rows:[{index:0,role:"user",content:{kind:"text",text:"PRIVATE_ARGS"}}]}}}
},previousSuccessful:{transport:"responses",model:"PRIVATE_SECRET",requestId:"PRIVATE_ID",requestUtc:"2026-02-31T12:00:00.000Z"}};
function unpack(zip){
  const files={},e=zip.length-22;assert.equal(zip.readUInt32LE(e),0x06054b50);
  let p=zip.readUInt32LE(e+16);
  for(let i=0;i<zip.readUInt16LE(e+10);i++){
    assert.equal(zip.readUInt32LE(p),0x02014b50);
    const n=zip.readUInt16LE(p+28),offset=zip.readUInt32LE(p+42),size=zip.readUInt32LE(p+24);
    const name=zip.toString("utf8",p+46,p+46+n);
    assert.equal(zip.readUInt32LE(offset),0x04034b50);
    const start=offset+30+zip.readUInt16LE(offset+26);
    assert.equal(zip.toString("utf8",offset+30,start),name);
    const data=zip.subarray(start,start+size);
    assert.equal(zip.readUInt32LE(p+16),crc32(data));
    files[name]=data.toString("utf8");p+=46+n;
  }
  assert.equal(p,e);return files;
}
test("support bundle ZIP contains bounded diagnostic and literal synthetic artifacts only",()=>{
  const files=unpack(buildProviderSupportBundle(fixture,{allowedModels:new Set(["fixture-model"]),synthetic:true}));
  assert.deepEqual(Object.keys(files),["receipts.json","README.txt","focus-request-structure.json","synthetic-reproduction.json"]);
  const {focus,previousSuccessful}=JSON.parse(files["receipts.json"]);
  assert.equal(focus.model,"fixture-model");assert.equal(focus.requestId,id);assert.equal(focus.diagnosticId,id);
  assert.equal(focus.streamEnd,"in-band-error");assert.equal(previousSuccessful.model,null);
  assert.equal(previousSuccessful.requestUtc,null);assert.equal(previousSuccessful.requestId,null);
  assert.equal(JSON.parse(files["synthetic-reproduction.json"]).synthetic,true);
  assert.doesNotMatch(JSON.stringify(files),/PRIVATE_/);
});
test("unsupported report or arbitrary reproduction input never enters bundle",()=>{
  assert.throws(()=>buildProviderSupportBundle({schema:"unknown"}),TypeError);
  const files=unpack(buildProviderSupportBundle(fixture,{synthetic:{payload:"PRIVATE_BODY"}}));
  assert.equal(files["synthetic-reproduction.json"],undefined);
  assert.equal(JSON.parse(files["receipts.json"]).focus.model,null);
});
