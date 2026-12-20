import {spawn} from "node:child_process";
import {createHash} from "node:crypto";
import {createReadStream} from "node:fs";
import {cp,mkdtemp,mkdir,readFile,realpath,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {basename,dirname,isAbsolute,join} from "node:path";
import {fileURLToPath} from "node:url";
import {isolatedRuneEnv,inspectRunePng} from "./smoke-native-candidate.mjs";
import {buildManifest} from "./export-paasta-projects.mjs";
import {preparePaastaProjectRegistry,projectRegistryHomeRows} from "./paasta-project-registry.mjs";

const [candidate,expectedHash,requestedOutput,mode,...extra]=process.argv.slice(2);
if(extra.length||(mode!==undefined&&mode!=="--primary"))throw Error("Unknown fixture options.");
const primary=mode==="--primary";
if(!candidate||!isAbsolute(candidate)||! /^[a-f0-9]{64}$/i.test(expectedHash??""))throw Error("Supply isolated absolute candidate path and SHA-256.");
if(requestedOutput&&!isAbsolute(requestedOutput))throw Error("Use a new absolute evidence directory.");
const exe=await realpath(candidate),hash=createHash("sha256");
for await(const data of createReadStream(exe))hash.update(data);
if(hash.digest("hex")!==expectedHash.toLowerCase())throw Error("Candidate digest mismatch.");
const base=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(base,"paasta-rune-product-native-")));
const plugin=join(root,"paasta-workspace");
const output=[];
function run(argv,options){
  return new Promise((ok,reject)=>{
    const child=spawn(exe,argv,{...options,stdio:["ignore","ignore","pipe"],windowsHide:true,shell:false});
    let timed=false,diagnostic="";
    child.stderr.on("data",c=>{if(diagnostic.length<16384)diagnostic+=(c.toString("utf8"));});
    const timeout=setTimeout(()=>{timed=true;child.kill();},45000);
    child.once("error",()=>{clearTimeout(timeout);reject(Error("Candidate spawn failed."));});
    child.once("close",code=>{
      clearTimeout(timeout);
      if(code===0&&!timed)ok(diagnostic);
      else reject(Error(timed?"Candidate timed out.":"Candidate exited nonzero."));
    });
  });
}
try{
  await cp(fileURLToPath(new URL("plugins/paasta-workspace/",import.meta.url)),plugin,{recursive:true,errorOnExist:true,force:false});
  let fixtureProjects=[];
  if(primary){
    fixtureProjects=projectRegistryHomeRows(preparePaastaProjectRegistry(buildManifest({
      workspace:"C:/SyntheticPaasta/Docs Lab",recent:["C:/SyntheticPaasta/QA Fixture","Z:/SyntheticPaasta/Needs Mapping"],
    },{sourcePlatform:"win32",targetPlatform:"linux",mappings:[{from:"C:/SyntheticPaasta",to:"/tmp/paasta-synthetic"}],now:new Date(0)})));
    await writeFile(join(plugin,"project-rows.js"),"module.exports = "+JSON.stringify(fixtureProjects)+";\n",{flag:"wx"});
  }
  if(requestedOutput)await mkdir(requestedOutput);
  for(const locale of ["en","fa"]){
    const copy=JSON.parse(await readFile(join(plugin,"locales",locale+".json"),"utf8"));
    const t=key=>copy["paasta.workspace."+key];
    const demo=locale==="fa"?"نمونهٔ محلی پاستاکد":"Paasta fixture workspace";
    const start=primary?[]:[{t:1.5,type:"key",name:"p",cmd:true,shift:true},{t:2,type:"type",text:t("title"),every:.025},{t:3.3,type:"key",name:"Enter"}];
    const edit=[...start,{t:4,type:"tap",key:"paasta-nav-workspace"},{t:4.5,type:"tap",key:"paasta-workspace-name"},
      {t:4.8,type:"type",text:demo,every:.025},{t:5.7,type:"tap",key:"paasta-save-workspace"}];
    const flows=[
      {stage:"home",events:start,at:3.9,evidence:["home.title","nav.workspace","nav.settings"]},
      {stage:"edit",profile:"edit",events:edit,at:6.1,evidence:["name.saved"],exact:[demo]},
      {stage:"reopen",profile:"edit",events:start,at:3.9,evidence:["home.title"],exact:[demo]},
      {stage:"settings",events:[...start,{t:4,type:"tap",key:"paasta-nav-settings"},{t:4.6,type:"tap",key:"paasta-scheme-dark"}],at:5.3,evidence:["settings.title","settings.saved"]},
    ];
    if(primary)flows.push({stage:"projects",events:[{t:2.6,type:"tap",key:"paasta-project-"+fixtureProjects[2].id}],at:3.3,
      evidence:["projects.title","projects.state.path-map-required"],exact:[fixtureProjects[0].name,fixtureProjects[2].name]});
    for(const flow of flows){
      const lane=locale+"-"+flow.stage;
      const profileRoot=join(root,locale+"-"+(flow.profile||flow.stage));
      const env=isolatedRuneEnv(profileRoot);
      if(dirname(env.RUNE_DIRS_ROOT)!==root||env.HOME!==profileRoot||env.USERPROFILE!==profileRoot)throw Error("Unsafe fixture profile.");
      for(const dir of [profileRoot,env.APPDATA,env.LOCALAPPDATA,env.OPENCODE_CONFIG_DIR,env.TEMP])await mkdir(dir,{recursive:true});
      const tree=join(root,lane+".json"),script=tree+".input",snap=join(root,lane+".png");
      await writeFile(script,JSON.stringify({events:flow.events}),{flag:"wx"});
      const evidence=await run(["--server","http://127.0.0.1:9","--no-local-server","--scene","home","--harness-writes","--plugin-dir",plugin,
        ...(primary?["--paasta-product-home"]:[]),"--language",locale,"--size","1280x800","--scale","1","--script",script,"--at",String(flow.at),"--tree",tree,"--snap",snap],{env,cwd:root});
      const content=await readFile(tree,"utf8");
      for(const expected of [...flow.evidence.map(t),...(flow.exact??[])])if(!content.includes(expected)){
        const pluginError=evidence.split(/\r?\n/).find(line=>line.startsWith("plugin paasta-workspace:"));
        throw Error("Native UI marker missing: "+lane+" / "+expected+(pluginError?" / "+pluginError:""));
      }
      if(primary&&(!content.includes("paasta-primary-home")||content.includes("home-sessions-header")||
         content.includes("C:/SyntheticPaasta")||content.includes("/tmp/paasta-synthetic")))
        throw Error("Primary Home substitution not clean: "+lane);
      const png=await readFile(snap),frame=inspectRunePng(png);
      if(requestedOutput)await writeFile(join(requestedOutput,lane+".png"),png,{flag:"wx"});
      output.push({locale,stage:flow.stage,frame});
    }
  }
  console.log(JSON.stringify({ok:true,profile:"synthetic-offscreen",source:"local-product-plugin",primaryHomeVerified:primary,evidence:output}));
}finally{
  if(dirname(root)!==base||!basename(root).startsWith("paasta-rune-product-native-"))throw Error("Unexpected fixture location.");
  await rm(root,{force:true,recursive:true,maxRetries:5,retryDelay:120});
}
