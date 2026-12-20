import {spawn} from "node:child_process";
import {createHash} from "node:crypto";
import {createReadStream} from "node:fs";
import {mkdtemp,mkdir,readFile,realpath,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {basename,dirname,isAbsolute,join} from "node:path";
import {isolatedRuneEnv,inspectRunePng} from "./smoke-native-candidate.mjs";

const [candidate,expectedHash,requestedOutput]=process.argv.slice(2);
if(!candidate||!isAbsolute(candidate)||! /^[a-f0-9]{64}$/i.test(expectedHash??""))throw Error("Supply isolated absolute candidate path and SHA-256.");
if(requestedOutput&&!isAbsolute(requestedOutput))throw Error("Use a new absolute evidence directory.");
const exe=await realpath(candidate),hash=createHash("sha256");
for await(const data of createReadStream(exe))hash.update(data);
if(hash.digest("hex")!==expectedHash.toLowerCase())throw Error("Candidate digest mismatch.");
const base=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(base,"paasta-rune-brand-native-")));
const output=[];
function run(argv,options){
  return new Promise((ok,reject)=>{
    const child=spawn(exe,argv,{...options,stdio:"ignore",windowsHide:true,shell:false});
    let timed=false;
    const timeout=setTimeout(()=>{timed=true;child.kill();},45000);
    child.once("error",()=>{clearTimeout(timeout);reject(Error("Candidate spawn failed."));});
    child.once("close",code=>{
      clearTimeout(timeout);
      if(code===0&&!timed)ok();
      else reject(Error(timed?"Candidate timed out.":"Candidate exited nonzero."));
    });
  });
}
try{
  if(requestedOutput)await mkdir(requestedOutput);
  let faStock=null,faBranded=null;
  for(const flow of [
    {stage:"fa-stock-home",locale:"fa",scene:"home",brand:false,required:["home-sessions-header"]},
    {stage:"fa-paasta-home",locale:"fa",scene:"home",brand:true,required:["home-sessions-header"]},
    {stage:"fa-unavailable",locale:"fa",scene:"no-server",brand:true,required:["no-server","ارتباط پاستاکد با سرویس برقرار نشد"]},
    {stage:"en-unavailable",locale:"en",scene:"no-server",brand:true,required:["no-server","PaastaCode couldn’t reach the service"]},
    {stage:"paasta-splash",locale:"fa",scene:"home",brand:true,splash:true,required:["first-launch-splash-mark"]},
  ]){
    const profileRoot=join(root,flow.stage),env=isolatedRuneEnv(profileRoot);
    if(dirname(env.RUNE_DIRS_ROOT)!==root||env.HOME!==profileRoot||env.USERPROFILE!==profileRoot)throw Error("Unsafe fixture profile.");
    for(const dir of [profileRoot,env.APPDATA,env.LOCALAPPDATA,env.OPENCODE_CONFIG_DIR,env.TEMP])await mkdir(dir,{recursive:true});
    const tree=join(root,flow.stage+".json"),snap=join(root,flow.stage+".png");
    await run(["--server","http://127.0.0.1:9","--no-local-server","--no-plugins","--scene",flow.scene,"--language",flow.locale,
      "--size","1280x800","--scale","1","--at","1.2",...(flow.brand?["--paasta-brand"]:[]),
      ...(flow.splash?["--paasta-splash-fixture"]:[]),"--tree",tree,"--snap",snap],{env,cwd:root});
    const content=await readFile(tree,"utf8");
    for(const expected of flow.required)if(!content.includes(expected))throw Error("Native UI marker missing: "+flow.stage+" / "+expected);
    const png=await readFile(snap),frame=inspectRunePng(png);
    if(requestedOutput)await writeFile(join(requestedOutput,flow.stage+".png"),png,{flag:"wx"});
    const frameDigest=createHash("sha256").update(png).digest("hex");
    if(flow.stage==="fa-stock-home")faStock=frameDigest;
    if(flow.stage==="fa-paasta-home")faBranded=frameDigest;
    output.push({stage:flow.stage,frame});
  }
  if(!faStock||!faBranded||faStock===faBranded)throw Error("Expected distinct Persian frames with and without branding.");
  console.log(JSON.stringify({ok:true,profile:"synthetic-offscreen",stockNavigationPreserved:true,persianFrameChanged:true,evidence:output}));
}finally{
  if(dirname(root)!==base||!basename(root).startsWith("paasta-rune-brand-native-"))throw Error("Unexpected fixture location.");
  await rm(root,{force:true,recursive:true,maxRetries:5,retryDelay:120});
}
