import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,realpath,rm,writeFile} from "node:fs/promises";
import {dirname,join} from "node:path";
import {tmpdir} from "node:os";
import {inspectNativeArtifact} from "./inspect-native-artifact.mjs";
test("recognizes pinned desktop executable formats, rejects libraries and truncated headers",async()=>{
 const base=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(base,"paasta-rune-native-proof-")));
 try{
   const candidate=join(root,"candidate.bin"),h=Buffer.alloc(128);
   h.write("MZ");h.writeUInt32LE(64,60);h.writeUInt32LE(0x4550,64);h.writeUInt16LE(0x8664,68);h.writeUInt16LE(2,86);h.writeUInt16LE(0x20b,88);
   await writeFile(candidate,h);assert.deepEqual(await inspectNativeArtifact(candidate),{container:"PE",platform:"win32",arch:"x64",bytes:128});
   h.writeUInt16LE(0x2002,86);await writeFile(candidate,h);await assert.rejects(inspectNativeArtifact(candidate));
   h.fill(0);h.writeUInt32BE(0x7f454c46);h[4]=2;h[5]=1;h[6]=1;h.writeUInt16LE(3,16);h.writeUInt16LE(183,18);
   await writeFile(candidate,h);assert.deepEqual(await inspectNativeArtifact(candidate),{container:"ELF",platform:"linux",arch:"arm64",bytes:128});
   h.fill(0);h.writeUInt32LE(0xfeedfacf,0);h.writeUInt32LE(0x0100000c,4);h.writeUInt32LE(2,12);
   await writeFile(candidate,h);assert.deepEqual(await inspectNativeArtifact(candidate),{container:"Mach-O",platform:"darwin",arch:"arm64",bytes:128});
   await writeFile(candidate,"not bytes");await assert.rejects(inspectNativeArtifact(candidate));
 }finally{if(dirname(root)===base&&await realpath(root).catch(()=>null)===root)await rm(root,{recursive:true,force:true});}
});

