import {createHash} from "node:crypto";
import {lstat,mkdir,readFile,realpath,writeFile} from "node:fs/promises";
import {dirname,join,relative,resolve,sep} from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";
const here=dirname(fileURLToPath(import.meta.url));
export const runeCommit="0762f0724dee1661040455f44d7d7178e71410d8";
export const psychoscriptCommit="8e22e3f360341c831c7483b6fa3589da310fd180";
const allowed=["plugin.toml","init.js","locales/en.json","locales/fa.json"];
function contained(root,target){const rel=relative(root,target);return rel!==""&&rel!==".."&&!rel.startsWith(".."+sep)&&resolve(root,rel)===target;}
const digest=bytes=>createHash("sha256").update(bytes).digest("hex");
async function exact(root,path,kind="file"){
 const abs=resolve(root,path);
 if(!contained(root,abs)||await realpath(abs)!==abs)throw Error("Path leaves source or passes through a link");
 const s=await lstat(abs);
 if(kind==="directory"? !s.isDirectory():!s.isFile()||s.size>2_000_000)throw Error("Invalid candidate stage entry");
 return abs;
}
export async function inspectRuneSource(directory){
 const root=await realpath(resolve(directory));
 const desktop=await exact(root,"packages/desktop","directory");
 const lock=await readFile(await exact(desktop,"Cargo.lock"));
 const toolchain=await readFile(await exact(desktop,"rust-toolchain.toml"),"utf8");
 const manifest=await readFile(await exact(desktop,"Cargo.toml"),"utf8");
 if(!manifest.includes("apps/desktop")||!lock.includes("git+https://github.com/anomalyco/rune?rev="+runeCommit+"#"+runeCommit)||
    !lock.includes("git+https://github.com/anomalyco/psychoscript?rev="+psychoscriptCommit+"#"+psychoscriptCommit)||
    !/^channel\s*=\s*"1\.99\.1"\s*$/m.test(toolchain))throw Error("Unexpected upstream Rune pins");
 return {desktop,lockSha256:digest(lock)};
}
export async function prepareRuneCandidate(directory){
 const {desktop,lockSha256}=await inspectRuneSource(directory);
 const plugins=await exact(desktop,"plugins","directory");
 const plugin=join(plugins,"paasta-about");
 const sources=await Promise.all(allowed.map(async name=>[name,await readFile(await exact(here,"plugins/paasta-about/"+name))]));
 // Require a previously unused candidate directory; never replace any existing plugin or the active app.
 await mkdir(plugin,{mode:0o700});
 await mkdir(join(plugin,"locales"),{mode:0o700});
 for(const [name,bytes] of sources)await writeFile(join(plugin,name),bytes,{flag:"wx",mode:0o600});
 return {lockSha256,files:sources.map(([name,bytes])=>({name,sha256:digest(bytes)}))};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 try{
   if(process.argv.length!==3)throw Error("Usage: node prepare-rune-candidate.mjs <isolated upstream checkout>");
   console.log(JSON.stringify(await prepareRuneCandidate(process.argv[2]),null,2));
 }catch(e){console.error(e.message);process.exitCode=1;}
}

