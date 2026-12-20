import {readFile} from "node:fs/promises";
import {pathToFileURL} from "node:url";
import {attachOptionalCloudProjectsPipe} from "./inspect-paasta-cloud-private-pipe.mjs";
import {createRuneCloudPanelReader} from "../../src/rune-cloud-panel-reader.mjs";
import {PaastaDeployment} from "../../src/deployment.mjs";
const here=new URL("./",import.meta.url), root=new URL("../../",here);
const origin="https://console.paasta.cloud";
export function syntheticCloudProjects(scenario,isCurrent=()=>true){
 if(!["ready","empty","unlinked","wrong-tenant"].includes(scenario))throw Error("Unknown fixture");
 const uuid={id:"synthetic-account",tenantId:"synthetic-tenant"},calls=[];
 const account={origin,clientId:"paastacode",credentials:{token:"dummy-base"},identity:async()=>uuid};
 const cloud={origin,clientId:"paastacode-deploy",credentials:scenario==="unlinked"?null:{token:"dummy-cloud"},
 identity:async()=>uuid,async load(){},async request(path,opts){
  if(opts.token!=="dummy-cloud")throw Error("Wrong fixture credential");
  calls.push(path);
  if(path==="/api/cli/context")return {tenant:{id:scenario==="wrong-tenant"?"wrong":uuid.tenantId},clusters:[],plans:[]};
  if(path==="/api/projects")return {projects:scenario==="ready"?[{name:"local-fixture-app",status:"ready"}]:[]};
  throw Error("No other routes in fixture");
 }};
 const deployment=new PaastaDeployment({workspace:process.cwd(),account,deploymentAccount:cloud,execute(){throw Error("Fixture CLI disabled");}});
 const read=createRuneCloudPanelReader({deployment,readOwner:async()=>({authenticated:true,accountId:uuid.id,tenantId:uuid.tenantId,revision:1}),
 scopeCurrent:s=>isCurrent()&&s.accountId===uuid.id&&s.tenantId===uuid.tenantId&&s.revision===1,selection:()=>null});
 return {read,counts:()=>({contextReads:calls.filter(x=>x==="/api/cli/context").length,projectsReads:calls.filter(x=>x==="/api/projects").length})};
}
const dataUrl=s=>"data:text/javascript;base64,"+Buffer.from(s).toString("base64");
function replaceOnce(s,a,b){if(s.split(a).length!==2)throw Error("Cloud fixture anchor mismatch");return s.replace(a,b);}
export async function makeLauncher(scenario){

 const binder=dataUrl(replaceOnce(attachOptionalCloudProjectsPipe(await readFile(new URL("src/rune-native-panel-stdio.mjs",root),"utf8")),
 '"./rune-cloud-panel-reader.mjs"',JSON.stringify(new URL("src/rune-cloud-panel-reader.mjs",root).href)));
 let launch=await readFile(new URL("launch-rune-activation-fixture.mjs",here),"utf8");
 launch=replaceOnce(launch,'"./smoke-native-candidate.mjs"',JSON.stringify(new URL("smoke-native-candidate.mjs",here).href));
 launch=replaceOnce(launch,'"../../src/rune-native-panel-stdio.mjs"',JSON.stringify(binder));
 launch=replaceOnce(launch,"{approved=false,scenario,candidate,sha256}={})","{approved=false,scenario,candidate,sha256,syntheticCloudProjects}={})");
 launch=replaceOnce(launch,"  pipe=bindRuneNativePanelStdio({","  const cloud=syntheticCloudProjects("+JSON.stringify(scenario)+",()=>alive);\n  pipe=bindRuneNativePanelStdio({approvedCloudProjects:true,readCloudProjects:cloud.read,");
 launch=replaceOnce(launch,"diagnostics:fixture.diagnostics()","diagnostics:fixture.diagnostics(),cloud:cloud.counts()");
 const module=await import(dataUrl(launch));
 return Object.freeze({launchSyntheticActivationFixture:options=>module.launchSyntheticActivationFixture({...options,syntheticCloudProjects})});
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 const [flag,scenario,candidate,sha256,...extra]=process.argv.slice(2);
 if(flag!=="--opt-in-synthetic-cloud"||!["ready","empty","unlinked","wrong-tenant"].includes(scenario)||extra.length||!candidate||!sha256){console.error("Usage: node launch-rune-cloud-project-fixture.mjs --opt-in-synthetic-cloud <ready|empty|unlinked|wrong-tenant> <absolute exe> <SHA256>");process.exitCode=2;}
 else try{const h=await makeLauncher(scenario);console.log(JSON.stringify(await h.launchSyntheticActivationFixture({approved:true,scenario:"verified",candidate,sha256})));}catch{console.error("Synthetic Cloud fixture could not start.");process.exitCode=1;}
}

