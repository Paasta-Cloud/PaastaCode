import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {binaryHashLimit,inspectLocalBinary,parseBinaryMetadata} from "../web/binary-metadata.js";

const u8=(size,fn)=>{const a=new Uint8Array(size);fn(new DataView(a.buffer));return a;};
const pe=u8(344,v=>{
  v.setUint16(0,0x4d5a);v.setUint32(60,0x80,true);v.setUint32(128,0x50450000);
  v.setUint16(132,0x8664,true);v.setUint16(134,1,true);v.setUint16(148,112,true);v.setUint16(152,0x20b,true);
});
const elf=(little)=>u8(128,v=>{
  v.setUint32(0,0x7f454c46);v.setUint8(4,2);v.setUint8(5,little?1:2);v.setUint8(6,1);
  v.setUint16(18,183,little);v.setUint32(20,1,little);v.setBigUint64(40,64n,little);
  v.setUint16(52,64,little);v.setUint16(58,64,little);v.setUint16(60,1,little);
});
const mach=u8(32,v=>{v.setUint32(0,0xcffaedfe);v.setUint32(4,0x0100000c,true);});
const fat=u8(64,v=>{v.setUint32(0,0xcafebabe);v.setUint32(4,1);v.setUint32(8,0x0100000c);});
const wasm=new Uint8Array([0,97,115,109,1,0,0,0]);

test("recognized build formats yield only bounded format, architecture, bits and container inventory",()=>{
  assert.deepEqual(parseBinaryMetadata(pe),{format:"PE",architecture:"x86-64",bits:64,byteOrder:"little",sections:1,variants:null});
  assert.equal(parseBinaryMetadata(elf(true)).architecture,"ARM64");
  assert.equal(parseBinaryMetadata(elf(false)).byteOrder,"big");
  assert.equal(parseBinaryMetadata(elf(false)).sections,1);
  assert.equal(parseBinaryMetadata(mach).architecture,"ARM64");
  assert.equal(parseBinaryMetadata(fat).variants,1);
  assert.equal(parseBinaryMetadata(wasm).format,"WebAssembly");
});
test("unsupported, truncated, out-of-bounds, and shared signatures fail closed",()=>{
  assert.throws(()=>parseBinaryMetadata(new Uint8Array([1,2,3,4])),{code:"unsupported"});
  assert.throws(()=>parseBinaryMetadata(pe.subarray(0,128)),{code:"malformed"});
  assert.throws(()=>parseBinaryMetadata(pe.subarray(0,128),pe.length),{code:"header-limit"});
  const bad=elf(true);new DataView(bad.buffer).setBigUint64(40,0xffffffffffffffffn,true);
  assert.throws(()=>parseBinaryMetadata(bad),{code:"malformed"});
  const java=u8(256,v=>{v.setUint32(0,0xcafebabe);v.setUint32(4,61);});
  assert.throws(()=>parseBinaryMetadata(java),{code:"unsupported"});
});
test("hash is calculated only below size limit without reading the whole large file",async()=>{
  const results=await inspectLocalBinary(new Blob([wasm]));
  assert.equal(results.sha256,createHash("sha256").update(wasm).digest("hex"));
  let full=false,requested;
  const oversized={size:binaryHashLimit+1,slice(start,end){requested=[start,end];return new Blob([wasm]);},arrayBuffer(){full=true;throw Error("must not read full");}};
  const large=await inspectLocalBinary(oversized);
  assert.equal(large.sha256,null);assert.equal(full,false);assert.deepEqual(requested,[0,256*1024]);
});
