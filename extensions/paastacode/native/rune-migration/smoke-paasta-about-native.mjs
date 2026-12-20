import {spawn} from "node:child_process";
import {createHash} from "node:crypto";
import {createReadStream} from "node:fs";
import {mkdtemp,mkdir,readFile,realpath,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {basename,dirname,isAbsolute,join} from "node:path";
import {isolatedRuneEnv} from "./smoke-native-candidate.mjs";

const [candidate,expectedHash]=process.argv.slice(2);
if(!candidate||!isAbsolute(candidate)||! /^[a-f0-9]{64}$/i.test(expectedHash??""))throw Error("Supply isolated absolute candidate path and SHA-256.");
const executable=await realpath(candidate),hash=createHash("sha256");
for await(const data of createReadStream(executable))hash.update(data);
if(hash.digest("hex")!==expectedHash.toLowerCase())throw Error("Candidate digest mismatch.");
const base=await realpath(tmpdir()), root=await realpath(await mkdtemp(join(base,"paasta-rune-about-native-")));
const output=[];
function run(argv,options){
  return new Promise((ok,reject)=>{
    const child=spawn(executable,argv,{...options,stdio:"ignore",windowsHide:true,shell:false});
    let timed=false;
    const timeout=setTimeout(()=>{timed=true;child.kill();},45000);
    child.once("error",()=>{clearTimeout(timeout);reject(Error("Candidate spawn failed."));});
    child.once("close",code=>{clearTimeout(timeout);if(code===0&&!timed)ok();else reject(Error(timed?"Candidate timed out.":"Candidate exited nonzero."));});
  });
}
try{
  for(const locale of ["en","fa"]){
    const localization=JSON.parse(await readFile(new URL("plugins/paasta-about/locales/"+locale+".json",import.meta.url),"utf8"));
    const profileRoot=join(root,locale);
    const env=isolatedRuneEnv(profileRoot);
    if(dirname(env.RUNE_DIRS_ROOT)!==root||env.HOME!==profileRoot||env.USERPROFILE!==profileRoot)throw Error("Unsafe fixture profile.");
    for(const dir of [profileRoot,env.APPDATA,env.LOCALAPPDATA,env.OPENCODE_CONFIG_DIR,env.TEMP])await mkdir(dir,{recursive:true});
    const title=localization["paasta.about.title"],description=localization["paasta.about.description"],status=localization["paasta.about.status"];
    async function draw(activation){
      const tree=join(root,locale+(activation?"-activate":"-list")+".json"),script=tree+".input";
      const events=[{t:1.5,type:"key",name:"p",cmd:true,shift:true},{t:2,type:"type",text:title,every:.025}];
      if(activation)events.push({t:3.3,type:"key",name:"Enter"});
      await writeFile(script,JSON.stringify({events}),{flag:"wx"});
      await run(["--server","http://127.0.0.1:9","--no-local-server","--scene","home","--harness-writes","--language",locale,"--script",script,"--at","3.8","--tree",tree],{env,cwd:root});
      return await readFile(tree,"utf8");
    }
    const palette=await draw(false);
    if(!palette.includes(description)||!palette.includes(title))throw Error("Localized command palette result not verified: "+locale);
    const activated=await draw(true);
    output.push({locale,nativeCommandListed:true,nativeStatusToastShown:activated.includes(status)});
  }
  console.log(JSON.stringify({ok:true,profile:"synthetic-offscreen",locales:output}));
}finally{
  if(dirname(root)!==base||!basename(root).startsWith("paasta-rune-about-native-"))throw Error("Unexpected fixture location.");
  await rm(root,{force:true,recursive:true,maxRetries:5,retryDelay:120});
}
