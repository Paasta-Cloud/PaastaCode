import {createHash} from "node:crypto";
import {lstat,readFile} from "node:fs/promises";
import {isAbsolute,resolve} from "node:path";
import {pathToFileURL} from "node:url";

const productIco="0504131ef6cb869f17d5bde43d888d24de6b56822bfe650c34b66f4439b52c08";
export function productIconInPe(binary,ico){
  if(createHash("sha256").update(ico).digest("hex")!==productIco)throw Error("Product icon digest mismatch.");
  if(binary.length<256||binary.toString("ascii",0,2)!=="MZ")throw Error("Expected Windows PE.");
  const pe=binary.readUInt32LE(60);
  if(pe+24>binary.length||binary.toString("binary",pe,pe+4)!=="PE\x00\x00")throw Error("Invalid PE signature.");
  const number=binary.readUInt16LE(pe+6),optional=binary.readUInt16LE(pe+20),start=pe+24+optional;
  if(!number||number>96||start+number*40>binary.length)throw Error("Invalid PE section table.");
  let resource;
  for(let n=0;n<number;n++){
    const section=start+n*40, name=binary.toString("ascii",section,section+8).split("\0")[0];
    if(name!==".rsrc")continue;
    const size=binary.readUInt32LE(section+16),offset=binary.readUInt32LE(section+20);
    if(!size||offset+size>binary.length)throw Error("Invalid PE resource section.");
    resource=binary.subarray(offset,offset+size);
    break;
  }
  if(!resource)throw Error("No PE resource section.");
  if(ico.length<22||ico.readUInt16LE(0)!==0||ico.readUInt16LE(2)!==1)throw Error("Not an ICO.");
  const n=ico.readUInt16LE(4);
  if(n<1||n>32||6+16*n>ico.length)throw Error("Invalid ICO directory.");
  for(let i=0;i<n;i++){
    const entry=6+i*16,size=ico.readUInt32LE(entry+8),offset=ico.readUInt32LE(entry+12);
    if(size<64||offset<6+16*n||offset+size>ico.length||resource.indexOf(ico.subarray(offset,offset+size))<0)
      throw Error("Native resource lacks one or more exact PaastaCode icon images.");
  }
  return {ok:true,productIconImages:n,container:"PE",section:".rsrc"};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const [path]=process.argv.slice(2);
  if(!path||!isAbsolute(path))throw Error("Provide an absolute Windows binary path.");
  const stat=await lstat(path);
  if(!stat.isFile()||stat.isSymbolicLink()||stat.size>1024*1024*1024)throw Error("Unexpected Windows binary.");
  const binary=await readFile(path);
  const icon=productIconInPe(binary,await readFile(new URL("../../desktop/icon.ico",import.meta.url)));
  const assets={originalPngBundled:"../../desktop/icon.png",vazirmatnWoff2Bundled:"../../web/fonts/Vazirmatn.woff2"};
  for(const [key,url] of Object.entries(assets)){
    const bytes=await readFile(new URL(url,import.meta.url));
    if(binary.indexOf(bytes)<0)throw Error("Native executable lacks "+key);
    icon[key]=true;
  }
  console.log(JSON.stringify(icon));
}
