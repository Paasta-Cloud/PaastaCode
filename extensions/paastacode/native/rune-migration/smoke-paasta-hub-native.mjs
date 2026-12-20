import {spawn} from "node:child_process";
import {createHash} from "node:crypto";
import {createReadStream} from "node:fs";
import {mkdtemp,mkdir,cp,readFile,realpath,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {basename,dirname,isAbsolute,join} from "node:path";
import {isolatedRuneEnv} from "./smoke-native-candidate.mjs";

const [candidate,expectedHash]=process.argv.slice(2);
if(!candidate||!isAbsolute(candidate)||! /^[a-f0-9]{64}$/i.test(expectedHash??""))throw Error("Supply isolated absolute candidate path and SHA-256.");
const executable=await realpath(candidate),hash=createHash("sha256");
for await(const data of createReadStream(executable))hash.update(data);
if(hash.digest("hex")!==expectedHash.toLowerCase())throw Error("Candidate digest mismatch.");
const base=await realpath(tmpdir()), root=await realpath(await mkdtemp(join(base,"paasta-rune-hub-native-")));
const output=[];
function run(argv,options){
  return new Promise((ok,reject)=>{
    const child=spawn(executable,argv,{...options,stdio:["ignore","pipe","pipe"],windowsHide:true,shell:false});
    let timed=false, diagnostics="";
    for(const channel of [child.stdout,child.stderr])channel.on("data",data=>{if(diagnostics.length<16384)diagnostics+=data;});
    const timeout=setTimeout(()=>{timed=true;child.kill();},45000);
    child.once("error",()=>{clearTimeout(timeout);reject(Error("Candidate spawn failed."));});
    child.once("close",code=>{clearTimeout(timeout);if(code===0&&!timed)ok();else reject(Error(timed?"Candidate timed out.":"Candidate exited nonzero ("+code+"): "+diagnostics.slice(-2500)));});
  });
}
try{
  const plugin=join(root,"plugin");
  await cp(new URL("plugins/paasta-hub/",import.meta.url),plugin,{recursive:true,errorOnExist:true,force:false});
  for(const locale of ["en","fa"]){
    const copy=JSON.parse(await readFile(join(plugin,"locales",locale+".json"),"utf8"));
    for(const id of ["cloud","studio","teams"]){
      const lane=locale+"-"+id, profileRoot=join(root,lane),env=isolatedRuneEnv(profileRoot);
      if(dirname(env.RUNE_DIRS_ROOT)!==root||env.HOME!==profileRoot||env.USERPROFILE!==profileRoot)throw Error("Unsafe fixture profile.");
      for(const dir of [profileRoot,env.APPDATA,env.LOCALAPPDATA,env.OPENCODE_CONFIG_DIR,env.TEMP])await mkdir(dir,{recursive:true});
      const tree=join(root,lane+".json"),script=tree+".input";
      const events=[{t:1.5,type:"tap",key:"app-menu"},{t:2.1,type:"tap",key:"app-menu-3"},{t:2.8,type:"tap",key:"app-menu-plugin-paasta-hub."+id}];
      await writeFile(script,JSON.stringify({events}),{flag:"wx"});
      await run(["--server","http://127.0.0.1:9","--no-local-server","--scene","home","--harness-writes","--plugin-dir",plugin,"--language",locale,"--size","1280x800","--scale","1","--script",script,"--at","3.5","--tree",tree],{env,cwd:root});
      const content=await readFile(tree,"utf8"),state=copy["paasta.hub."+id+".state"];
      if(!content.includes(state))throw Error("Native menu did not activate preview: "+lane+"; menu="+content.includes("app-menu-3")+"; entry="+content.includes("app-menu-plugin-paasta-hub."+id)+"; dialog="+content.includes("paasta-hub-view-"+id));
      if(content.includes("paasta-hub-corner"))throw Error("Unexpected corner control.");
      output.push({locale,id,nativeGoItemActivated:true,disconnectedPreview:true});
    }
  }
  console.log(JSON.stringify({ok:true,profile:"synthetic-offscreen",evidence:output}));
}finally{
  if(dirname(root)!==base||!basename(root).startsWith("paasta-rune-hub-native-"))throw Error("Unexpected fixture location.");
  await rm(root,{force:true,recursive:true,maxRetries:5,retryDelay:120});
}