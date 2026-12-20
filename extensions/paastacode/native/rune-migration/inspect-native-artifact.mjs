import {open} from "node:fs/promises";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
const peArch=new Map([[0x8664,"x64"],[0xaa64,"arm64"]]);
const elfArch=new Map([[62,"x64"],[183,"arm64"]]);
const machoArch=new Map([[0x01000007,"x64"],[0x0100000c,"arm64"]]);
function unknown(){throw new Error("Unrecognized supported native desktop binary header");}
export async function inspectNativeArtifact(file){
  const fd=await open(file,"r");
  try{
    const stat=await fd.stat();if(!stat.isFile()||stat.size<64)return unknown();
    const head=Buffer.alloc(64);
    if((await fd.read(head,0,64,0)).bytesRead!==64)return unknown();
    if(head.toString("ascii",0,2)==="MZ"){
      const offset=head.readUInt32LE(60);
      if(offset<64||offset>1048576||offset+26>stat.size)return unknown();
      const pe=Buffer.alloc(26);
      if((await fd.read(pe,0,26,offset)).bytesRead!==26||pe.readUInt32LE(0)!==0x4550||pe.readUInt16LE(24)!==0x20b||
        !(pe.readUInt16LE(22)&2)||pe.readUInt16LE(22)&0x2000)return unknown();
      const arch=peArch.get(pe.readUInt16LE(4));if(!arch)return unknown();
      return {container:"PE",platform:"win32",arch,bytes:stat.size};
    }
    if(head.readUInt32BE(0)===0x7f454c46){
      if(head[4]!==2||head[5]!==1||head[6]!==1||![2,3].includes(head.readUInt16LE(16)))return unknown();
      const arch=elfArch.get(head.readUInt16LE(18));if(!arch)return unknown();
      return {container:"ELF",platform:"linux",arch,bytes:stat.size};
    }
    if(head.readUInt32LE(0)===0xfeedfacf){
      if(head.readUInt32LE(12)!==2)return unknown();
      const arch=machoArch.get(head.readUInt32LE(4));if(!arch)return unknown();
      return {container:"Mach-O",platform:"darwin",arch,bytes:stat.size};
    }
    return unknown();
  }finally{await fd.close();}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  try{
    if(process.argv.length!==3)throw new Error("Usage: node inspect-native-artifact.mjs <candidate binary>");
    console.log(JSON.stringify(await inspectNativeArtifact(process.argv[2])));
  }catch(e){console.error(e.message);process.exitCode=1;}
}

