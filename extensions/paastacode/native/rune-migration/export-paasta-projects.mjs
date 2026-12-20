import {createHash} from "node:crypto";
import {constants} from "node:fs";
import {lstat,open,realpath} from "node:fs/promises";
import {homedir} from "node:os";
import {basename,dirname,isAbsolute,join,normalize,posix,relative,resolve,sep,win32} from "node:path";
import {pathToFileURL} from "node:url";

export const manifestName="paastacode-projects.json";
export const maxRecent=12;
const maxInput=65536;
const supported=["win32","linux","darwin"];
const badChars=/[\x00-\x1f\x7f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u;
const reserved=/^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i;
const label=value=>value==="win32"?win32:posix;
const fold=(path,platform)=>platform==="win32"?path.toLowerCase():path;
const digest=value=>createHash("sha256").update(value).digest("hex");
function permission(message){throw new Error(message);}
const inPath=(candidate,root,platform)=>{
  const path=label(platform),rel=path.relative(fold(root,platform),fold(candidate,platform));
  return !rel||(!path.isAbsolute(rel)&&rel!==".."&&!rel.startsWith(".."+path.sep));
};
function checkedPlatform(value){if(!supported.includes(value))permission("Unsupported platform");return value;}
function projectPath(raw,platform,{root=false}={}){
  if(typeof raw!=="string"||!raw||raw.length>2048||badChars.test(raw)||/\p{Surrogate}/u.test(raw))return null;
  const path=label(platform),windows=platform==="win32";
  if(windows?!/^[A-Za-z]:[\\/]/.test(raw):!raw.startsWith("/")||raw.startsWith("//")||raw.includes("\\"))return null;
  const parts=raw.split(windows?/[\\/]/:/\//).slice(1).filter(Boolean);
  if(parts.some(part=>part==="."||part===".."||windows&&(/[<>:"|?*]|[. ]$/.test(part)||reserved.test(part)))||!windows&&parts[0]?.toLowerCase()==="net")return null;
  if(!parts.length&&!root)return null;
  const norm=path.normalize(raw),parsed=path.parse(norm);
  return norm.length>parsed.root.length?norm.replace(windows?/[\\/]+$/:/\/+$/,""):norm;
}
export function legacyPreferencesPath({platform=process.platform,home=homedir(),env=process.env}={}){
  checkedPlatform(platform);
  const path=label(platform);
  const location=platform==="win32"?env.APPDATA||path.join(home,"AppData","Roaming"):
    platform==="darwin"?path.join(home,"Library","Application Support"):
      env.XDG_CONFIG_HOME||path.join(home,".config");
  if(!path.isAbsolute(location))permission("Application-data directory must be absolute");
  return path.join(location,"PaastaCode","workspace.json");
}
function normalizedMappings(parts,source,target){
  if(!Array.isArray(parts)||parts.length>30)permission("At most 30 explicit path maps are accepted");
  const seen=new Set();
  return parts.map(entry=>{
    const from=projectPath(entry?.from,source,{root:true}),to=projectPath(entry?.to,target,{root:true});
    if(!from||!to||seen.has(fold(from,source)))permission("Invalid or duplicate explicit path map");
    seen.add(fold(from,source));return {from,to};
  }).sort((a,b)=>b.from.length-a.from.length);
}
function mapDirectory(directory,mappings,source,target){
  const found=mappings.find(entry=>inPath(directory,entry.from,source));
  if(!found)return source===target?directory:null;
  const from=label(source),to=label(target),suffix=from.relative(found.from,directory);
  // A literal backslash in a POSIX basename would become a Windows separator;
  // projectPath has already rejected it, and target validation covers device/ADS names.
  const path=to.join(found.to,...suffix.split(from.sep));
  return projectPath(path,target);
}
export function buildManifest(preferences,{
  sourcePlatform=process.platform,targetPlatform=sourcePlatform,mappings=[],cloudClient,now=new Date()
}={}){
  checkedPlatform(sourcePlatform);checkedPlatform(targetPlatform);
  if(!preferences||typeof preferences!=="object"||Array.isArray(preferences))permission("Invalid PaastaCode workspace preferences");
  if(!(now instanceof Date)||!Number.isFinite(now.getTime()))permission("Invalid export timestamp");
  const path=label(sourcePlatform),map=normalizedMappings(mappings,sourcePlatform,targetPlatform),
    oldCloud=projectPath(cloudClient,sourcePlatform);
  const candidates=[preferences.workspace,...(Array.isArray(preferences.recent)?preferences.recent.slice(0,100):[])];
  const seen=new Set(),targetSeen=new Set(),projects=[];
  for(const [index,entry] of candidates.entries()){
    if(projects.length>=maxRecent)break;
    const directory=projectPath(entry,sourcePlatform);
    if(!directory||oldCloud&&inPath(directory,oldCloud,sourcePlatform)||seen.has(fold(directory,sourcePlatform)))continue;
    const segments=directory.split(sourcePlatform==="win32"?/[\\/]/:/\//).map(piece=>piece.toLowerCase());
    if(segments.some((piece,i)=>piece==="paastacode"&&segments[i+1]==="cloud-client"))continue;
    const key=fold(directory,sourcePlatform);
    seen.add(key);
    const target=mapDirectory(directory,map,sourcePlatform,targetPlatform);
    const destinationKey=target?fold(target,targetPlatform):null,duplicate=destinationKey&&targetSeen.has(destinationKey);
    if(destinationKey)targetSeen.add(destinationKey);
    projects.push({
      id:digest(JSON.stringify([sourcePlatform,key])).slice(0,24),name:path.basename(directory),sourcePath:directory,
      targetPath:duplicate?null:target,current:index===0,
      status:duplicate?"mapping-conflict":target?"unchecked-local-path":"path-map-required"
    });
  }
  return {format:"cloud.paasta.project-references",version:1,source:"PaastaCode desktop workspace preferences",sourcePlatform,targetPlatform,
    exportedAt:now.toISOString(),projects};
}
export function makeRuneProjectLink(path,{platform=process.platform,scheme="opencode-rune"}={}){
  checkedPlatform(platform);
  if(!["opencode","opencode-rune"].includes(scheme))permission("Unrecognized desktop link scheme");
  const folder=projectPath(path,platform);
  if(!folder)permission("OpenCode Rune needs a local absolute project directory");
  return scheme+"://open-project?directory="+encodeURIComponent(folder);
}
async function readRegistry(file){
  if(typeof file!=="string"||!isAbsolute(file)||basename(file).toLowerCase()!=="workspace.json")
    permission("Select the PaastaCode workspace.json preference file");
  let handle;
  try{
    const stat=await lstat(file,{bigint:true});
    if(!stat.isFile()||stat.isSymbolicLink()||stat.nlink!==1n||stat.size>BigInt(maxInput))
      permission("Workspace preferences are not a bounded standalone regular file");
    const flags=constants.O_RDONLY|(process.platform==="win32"?0:constants.O_NOFOLLOW||0);
    handle=await open(file,flags);
    const opened=await handle.stat({bigint:true});
    if(!opened.isFile()||opened.dev!==stat.dev||opened.ino!==stat.ino||opened.size!==stat.size||opened.nlink!==1n)
      permission("Workspace preferences changed while reading");
    const bytes=Buffer.alloc(Number(stat.size)+1);let length=0;
    while(length<bytes.length){
      const read=await handle.read(bytes,length,bytes.length-length,length);
      if(!read.bytesRead)break;length+=read.bytesRead;
    }
    const after=await handle.stat({bigint:true});
    if(length!==Number(stat.size)||after.size!==stat.size||after.mtimeNs!==stat.mtimeNs||after.ctimeNs!==stat.ctimeNs)
      permission("Workspace preferences changed while reading; use a stable copy");
    try{return JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes.subarray(0,length)));}
    catch{permission("Workspace preferences are not valid UTF-8 JSON");}
  }finally{await handle?.close().catch(()=>{});}
}
function activeProfileRoots(){
  const home=homedir(),roots=[join(home,".paastacode"),dirname(legacyPreferencesPath()),process.env.PAASTACODE_HOME].filter(path=>typeof path==="string");
  if(process.platform==="win32"){
    roots.push(join(home,".local","share","opencode"),join(home,".config","opencode"));
    for(const dir of [process.env.APPDATA,process.env.LOCALAPPDATA])if(dir)
      for(const name of ["ai.opencode.desktop","ai.opencode.rune","opencode","opencode-rune","PaastaCode"])
        roots.push(join(dir,name));
  }else if(process.platform==="darwin"){
    for(const name of ["ai.opencode.desktop","ai.opencode.rune","opencode","opencode-rune","PaastaCode"])roots.push(join(home,"Library","Application Support",name));
  }else{
    for(const root of [process.env.XDG_CONFIG_HOME||join(home,".config"),process.env.XDG_DATA_HOME||join(home,".local","share"),process.env.XDG_STATE_HOME||join(home,".local","state")])
      for(const name of ["opencode","opencode-rune"])roots.push(join(root,name));
  }
  return roots.filter(isAbsolute);
}
export async function exportProjectReferences({
  preferencesPath=legacyPreferencesPath(),destination,sourcePlatform=process.platform,targetPlatform=sourcePlatform,mappings=[],now
}={}){
  if(typeof destination!=="string"||!isAbsolute(destination)||basename(destination)!==manifestName)
    permission("Use a new paastacode-projects.json in a dedicated local output folder");
  const folder=dirname(destination),stat=await lstat(folder,{bigint:true});
  if(!stat.isDirectory()||stat.isSymbolicLink()||fold(await realpath(folder),process.platform)!==fold(normalize(folder),process.platform))
    permission("Output folder must be a normal local directory");
  const protectedRoots=[dirname(preferencesPath),...activeProfileRoots()];
  if(protectedRoots.some(root=>inPath(folder,root,process.platform)))
    permission("Output cannot be inside the source or an active application profile");
  const preferences=await readRegistry(preferencesPath);
  const logical=label(sourcePlatform),cloudClient=sourcePlatform===process.platform?logical.join(dirname(preferencesPath),"cloud-client"):null;
  const manifest=buildManifest(preferences,{sourcePlatform,targetPlatform,mappings,cloudClient,now});
  const handle=await open(destination,"wx",0o600);
  try{await handle.writeFile(JSON.stringify(manifest,null,2)+"\n","utf8");await handle.sync();}
  finally{await handle.close();}
  return manifest;
}

async function cli(argv){
  const args={mappings:[]};
  for(let i=0;i<argv.length;i++){
    const flag=argv[i];
    if(flag==="--help"){
      console.log("Usage: node export-paasta-projects.mjs --out ABSOLUTE/paastacode-projects.json [--preferences ABSOLUTE/workspace.json] [--source-platform win32|darwin|linux] [--target-platform win32|darwin|linux] [--map FROM TO]");
      return;
    }
    if(flag==="--map"){
      const from=argv[++i],to=argv[++i];if(!from||!to)permission("A path map requires FROM and TO");
      args.mappings.push({from,to});continue;
    }
    const key={"--out":"destination","--preferences":"preferencesPath","--source-platform":"sourcePlatform","--target-platform":"targetPlatform"}[flag];
    if(!key||args[key]!==undefined||i+1>=argv.length)permission("Unknown, duplicate or incomplete option");
    args[key]=argv[++i];
  }
  if(!args.destination)permission("Supply an exclusive neutral manifest path with --out");
  if(args.sourcePlatform&&args.sourcePlatform!==process.platform&&!args.preferencesPath)permission("Cross-platform export needs an explicit copied preferences file");
  const manifest=await exportProjectReferences(args);
  console.log("Exported "+manifest.projects.length+" project reference(s); no files or conversations copied.");
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  cli(process.argv.slice(2)).catch(error=>{console.error(error.code==="EEXIST"?"Output already exists; choose a fresh destination.":error.message);process.exitCode=1;});
}

