// Verifies an official local Windows candidate, never selects or installs it.
import {spawnSync} from "node:child_process";
import {createHash} from "node:crypto";
import {constants,createReadStream} from "node:fs";
import {copyFile,lstat,mkdir,mkdtemp,realpath,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";
import {openCodeV2Contract} from "../src/opencode-v2-contract.mjs";
import {withOpenCodeV2Lab} from "../src/opencode-v2-lab.mjs";

const {version:supportedVersion,sha256:windowsV2Digest,bytes:pinnedExecutableBytes}=openCodeV2Contract;

const root=fileURLToPath(new URL("../",import.meta.url));
const recipe=Object.freeze({
  sessionProtocol:["lab","session-adapter","events-adapter","transcript","runtime-routes","mcp-adapter"],
  historyAndProfile:["history-migration","history-snapshot","history-stage","profile"],
  providerAndApp:["config","text-trial","attachments","app-integration","primary","resume","pdf-proof"],
  approvalsAndReadTools:["authorization","policy-parity","app-review","tool-cycle","workspace-read","workspace-inventory","workspace-qa","terminal-broker","plan-team","workspace-edit","edit-team","change-review","edit-selection","batch-team","manual-command","public-calculators"],
  appParity:["parity-app","parallel-team-app","local-mcp-calculator-app","browser-layout-app","desktop-show-app"],
});
const localExe=p=>typeof p==="string"&&/^[A-Za-z]:[\\/].+\.exe$/i.test(p)&&!/[\0-\x1f]/.test(p)&&p.slice(2).indexOf(":")<0;
const safeEnv=env=>Object.fromEntries(Object.entries(env).filter(([name])=>/^(path|pathext|systemroot|windir|comspec|systemdrive|number_of_processors)$/i.test(name)));
async function digest(path){
  const sum=createHash("sha256");
  for await(const data of createReadStream(path))sum.update(data);
  return sum.digest("hex");
}
export function summarizeCandidateTap(stdout,exitStatus){
  const count=label=>{
    const values=[...String(stdout).matchAll(new RegExp("^# "+label+" ([0-9]+)\\s*$","gm"))];
    return values.length===1?Number(values[0][1]):null;
  };
  const tests=count("tests"),pass=count("pass"),fail=count("fail"),cancelled=count("cancelled"),skipped=count("skipped"),todo=count("todo");
  return {passed:exitStatus===0&&Number.isSafeInteger(tests)&&tests>0&&tests===pass&&fail===0&&cancelled===0&&skipped===0&&todo===0,
    tests,pass,fail,cancelled,skipped,todo};
}
function verifyGroup(files,{exe,work}){
  const env={...safeEnv(process.env),TEMP:work,TMP:work,HOME:work,USERPROFILE:work,APPDATA:join(work,"roaming"),LOCALAPPDATA:join(work,"local"),
    XDG_CONFIG_HOME:join(work,"config"),XDG_DATA_HOME:join(work,"data"),XDG_CACHE_HOME:join(work,"cache"),XDG_STATE_HOME:join(work,"state"),
    PAASTACODE_HOME:join(work,"paasta-test-state"),
    HTTP_PROXY:"http://127.0.0.1:9",HTTPS_PROXY:"http://127.0.0.1:9",NO_PROXY:"localhost,127.0.0.1",
    PAASTACODE_V2_LAB_BINARY:exe,PAASTA_OPENCODE_V2_LAB_BINARY:exe,PAASTACODE_V2_BINARY:exe,PAASTACODE_V2_LIVE_TEST_BINARY:exe};
  const started=spawnSync(process.execPath,["--test","--test-concurrency=2","--test-timeout=90000","--test-reporter=tap",
    ...files.map(f=>join(root,"test","opencode-v2-"+f+".test.mjs"))],{env,cwd:work,timeout:180_000,maxBuffer:4*1024*1024,
      encoding:"utf8",stdio:["ignore","pipe","pipe"],windowsHide:true});
  // TAP can contain temporary paths and assertion content. Do not expose it.
  const summary=summarizeCandidateTap(started.stdout,started.error?null:started.status);
  return {...summary,...(started.error?{failure:started.error.code==="ETIMEDOUT"?"timeout":"test_runner_failed"}:{})};
}
async function smoke(exe){
  return await withOpenCodeV2Lab(exe,async({request,version})=>{
    const info=await request("/api/info"),list=await request("/api/session"),mcp=await request("/api/mcp");
    return {observedVersion:version,apiInfo:info.status===200&&(info.data?.data?.version??info.data?.version)===version,
      sessionJSON:list.status===200&&Array.isArray(list.data?.data),mcpJSON:mcp.status===200&&mcp.data!==null&&typeof mcp.data==="object"};
  });
}
export async function checkOpenCodeCandidate(candidate){
  const summary={schemaVersion:1,supportedVersion,observedVersion:null,artifactVerified:false,
    protocol:null,tests:null,status:"invalid-input",installed:false,profileMigrated:false};
  const finish=(status,exit)=>({exit,summary:{...summary,status}});
  if(!localExe(candidate))return finish("absolute-local-executable-required",1);
  if(process.platform!=="win32"||process.arch!=="x64")return finish("unsupported-platform",2);
  let candidateInfo,path;
  try {
    candidateInfo=await lstat(candidate);
    path=await realpath(candidate);
  }catch{return finish("candidate-not-found",1);}
  if(!candidateInfo.isFile()||!localExe(path))return finish("regular-local-executable-required",1);
  // Unknown builds are not run, even for --version. A mutable version string
  // is not an approval to execute arbitrary bytes.
  if(candidateInfo.size!==pinnedExecutableBytes)return finish("unsupported-or-unverified-candidate",2);
  let work;
  try{
    work=await mkdtemp(join(await realpath(tmpdir()),"paasta-engine-acceptance-"));
    const exe=join(work,"opencode.exe"),testWork=join(work,"tests");
    await copyFile(path,exe,constants.COPYFILE_EXCL);
    if(await digest(exe)!==windowsV2Digest)return finish("unsupported-or-unverified-candidate",2);
    summary.artifactVerified=true;
    let protocol;
    try{protocol=await smoke(exe);}catch{return finish("candidate-protocol-failed",3);}
    const {observedVersion,...checks}=protocol;
    summary.observedVersion=observedVersion;summary.protocol=checks;
    if(observedVersion!==supportedVersion||Object.values(checks).some(v=>v!==true))
      return finish("candidate-protocol-failed",3);
    await mkdir(testWork);
    summary.tests=Object.fromEntries(Object.entries(recipe).map(([name,files])=>[name,verifyGroup(files,{exe,work:testWork})]));
    return Object.values(summary.tests).every(group=>group.passed)?finish("passed",0):finish("candidate-tests-failed",4);
  }catch{return finish("candidate-verification-failed",3);}
  finally{
    if(work&&await realpath(work).catch(()=>null)===work)
      await rm(work,{recursive:true,force:true,maxRetries:4,retryDelay:100}).catch(()=>{});
  }
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const {exit,summary}=await checkOpenCodeCandidate(process.argv.length===3?process.argv[2]:undefined);
  console.log(JSON.stringify(summary,null,2));
  process.exitCode=exit;
}
