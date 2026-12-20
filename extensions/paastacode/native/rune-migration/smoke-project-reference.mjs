import assert from "node:assert/strict";
import {spawn,execFile} from "node:child_process";
import {createHash,randomBytes} from "node:crypto";
import {createReadStream} from "node:fs";
import {lstat,mkdir,mkdtemp,readFile,realpath,rm,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {basename,dirname,isAbsolute,join,normalize,resolve,delimiter} from "node:path";
import {fileURLToPath,pathToFileURL} from "node:url";
import {promisify} from "node:util";
import {openCodeV2Contract} from "../../src/opencode-v2-contract.mjs";
import {waitForEngineReady} from "../../src/engine-ready.mjs";
import {exportProjectReferences,makeRuneProjectLink,manifestName} from "./export-paasta-projects.mjs";
import {isolatedRuneEnv} from "./smoke-native-candidate.mjs";
import {initializeStagedPaastaRegistry,readStagedPaastaRegistry,recordStagedPaastaReceipt,stagedRuneProjectResponse} from "./paasta-project-registry.mjs";

const exec=promisify(execFile),binary=fileURLToPath(new URL("../../engine-v2/opencode.exe",import.meta.url));
const fixtureName=/^paasta-rune-project-smoke-[A-Za-z0-9]+$/;
const linuxWindowsPath=value=>process.platform==="win32"?normalize(value).replace(/^\\\\\?\\/,"").toLowerCase():normalize(value);
async function digest(file){
  const hash=createHash("sha256");for await(const chunk of createReadStream(file))hash.update(chunk);return hash.digest("hex");
}
async function stopChild(child){
  if(!child||child.exitCode!==null||child.signalCode!==null)return true;
  const exited=new Promise(done=>child.once("close",()=>done(true)));
  child.kill();
  let timer;const result=await Promise.race([exited,new Promise(done=>{timer=setTimeout(()=>done(false),5000);})]);clearTimeout(timer);
  return result;
}
async function requestJSON(origin,password,path){
  assert.match(origin,/^http:\/\/127\.0\.0\.1:\d{1,5}$/);
  if(!["/api/info","/api/location","/api/project","/api/session"].includes(path.split("?")[0]))throw Error("Read-only project smoke API route required");
  const response=await fetch(origin+path,{headers:{Authorization:"Basic "+Buffer.from("opencode:"+password).toString("base64"),Accept:"application/json"},
    redirect:"error",signal:AbortSignal.timeout(10000)});
  assert.equal(response.status,200,path.split("?")[0]);
  assert.match(response.headers.get("content-type")||"",/^application\/json\b/i);
  const bytes=[];let total=0;
  for await(const part of response.body){total+=part.byteLength;if(total>2*1024*1024)throw Error("Unexpected smoke response length");bytes.push(part);}
  return JSON.parse(Buffer.concat(bytes,total).toString("utf8"));
}

export async function smokeRuneProjectReference({git}={}){
  if(process.platform!==openCodeV2Contract.platform||process.arch!==openCodeV2Contract.architecture)throw Error("This smoke uses only the pinned x64 Windows engine");
  if(typeof git!=="string"||!isAbsolute(git)||basename(git).toLowerCase()!=="git.exe")throw Error("Supply the local Git executable as an absolute path");
  git=await realpath(git);
  const artifact=await lstat(binary);
  assert.ok(artifact.isFile()&&!artifact.isSymbolicLink()&&artifact.size===openCodeV2Contract.bytes,"Pinned Windows engine is required");
  assert.equal(await digest(binary),openCodeV2Contract.sha256,"Engine must match the pinned digest");
  const temp=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(temp,"paasta-rune-project-smoke-")));
  const profile=join(root,"profile"),launch=join(root,"launch"),workspace=join(root,"Example & One"),legacy=join(root,"legacy"),out=join(root,"manifest"),
    templates=join(root,"empty-templates"),configDir=join(profile,"engine-config"),config=join(configDir,"opencode.json"),gitConfig=join(profile,"git-config");
  let child;
  try{
    await Promise.all([profile,launch,workspace,legacy,out,templates,configDir,join(profile,"tmp")].map(path=>mkdir(path,{recursive:true,mode:0o700})));
    const env=isolatedRuneEnv(profile),password=randomBytes(32).toString("hex");
    delete env.OPENCODE_NO_LOCAL_SERVER;
    Object.assign(env,{PATH:dirname(git)+delimiter+(env.SystemRoot?join(env.SystemRoot,"System32"):""),
      GIT_CONFIG_NOSYSTEM:"1",GIT_CONFIG_GLOBAL:gitConfig,GIT_CONFIG_COUNT:"0",GIT_TERMINAL_PROMPT:"0",
      OPENCODE_CONFIG:config,OPENCODE_CONFIG_DIR:configDir,OPENCODE_PASSWORD:password,OPENCODE_SERVER_PASSWORD:password,
      OPENCODE_DISABLE_MODELS_FETCH:"true",OPENCODE_DISABLE_PROJECT_CONFIG:"true",OPENCODE_CONFIG_PROJECT_DISABLE:"true",
      OPENCODE_DISABLE_CLAUDE_CODE:"true",OPENCODE_DISABLE_AUTOUPDATE:"true",OPENCODE_CONFIG_CONTENT:'{"plugin":[],"autoupdate":false,"share":"disabled"}'});
    await writeFile(config,env.OPENCODE_CONFIG_CONTENT,{flag:"wx",mode:0o600});
    await writeFile(gitConfig,"",{flag:"wx",mode:0o600});
    const gitRun=(...args)=>exec(git,args,{cwd:workspace,env,timeout:15000,windowsHide:true,maxBuffer:16384});
    const marker=join(workspace,"fixture.txt"),text="Synthetic Rune folder reference; never read another workspace.\n";
    await writeFile(marker,text,{flag:"wx",mode:0o600});
    await gitRun("init","--quiet","--template="+templates);
    await gitRun("add","--","fixture.txt");
    await gitRun("-c","user.name=Local Fixture","-c","user.email=fixture@example.invalid","-c","commit.gpgsign=false","commit","-qm","fixture baseline");
    const baseline=(await gitRun("rev-parse","HEAD")).stdout.trim();
    const registry=join(legacy,"workspace.json"),legacyText=JSON.stringify({workspace,recent:[workspace],ignore:"fixture metadata must not appear"});
    await writeFile(registry,legacyText,{flag:"wx",mode:0o600});
    const destination=join(out,manifestName);
    const exported=await exportProjectReferences({preferencesPath:registry,destination});
    assert.equal(exported.projects.length,1);
    const manifest=JSON.parse(await readFile(destination,"utf8"));
    assert.deepEqual(manifest,exported);
    assert.deepEqual(Object.keys(manifest.projects[0]),["id","name","sourcePath","targetPath","current","status"]);
    const pending=await initializeStagedPaastaRegistry({stageDirectory:out,manifest,approved:true});
    const selected=pending.refs[0];
    assert.equal(pending.activeReferenceId,selected.id);
    assert.equal(selected.native,null);
    const projectLink=new URL(makeRuneProjectLink(selected.targetPath));
    const requested=projectLink.searchParams.get("directory");
    assert.equal(requested,workspace);
    assert.deepEqual([...projectLink.searchParams.keys()],["directory"]);
    // No OS URI handler is invoked. Both GETs mirror the pinned Rune open_project
    // client *after* manual confirmation. Only an owned, disposable fixture is sent.
    child=spawn(binary,["serve","--hostname","127.0.0.1","--port","0"],{cwd:launch,env,windowsHide:true,stdio:["ignore","pipe","pipe"]});
    child.stderr.resume();const origin=await waitForEngineReady(child,{timeout:20000});child.stdout.resume();
    const info=await requestJSON(origin,password,"/api/info");
    assert.equal(info.data?.version??info.version,openCodeV2Contract.version);
    const before=await requestJSON(origin,password,"/api/project");
    assert.ok(Array.isArray(before)&&!before.some(project=>linuxWindowsPath(project.canonical)===linuxWindowsPath(workspace)));
    const query=new URLSearchParams({"location[directory]":requested}).toString();
    const location=await requestJSON(origin,password,"/api/location?"+query);
    assert.equal(linuxWindowsPath(location.directory),linuxWindowsPath(workspace));
    assert.equal(linuxWindowsPath(location.project.canonical),linuxWindowsPath(workspace));
    const listed=await requestJSON(origin,password,"/api/project");
    assert.ok(Array.isArray(listed));
    assert.equal(listed.filter(project=>project.id===location.project.id&&linuxWindowsPath(project.canonical)===linuxWindowsPath(workspace)).length,1);
    const bound=await recordStagedPaastaReceipt({stageDirectory:out,approved:true,expectedRevision:pending.revision,referenceId:selected.id,
      location,projects:listed});
    assert.equal(bound.refs[0].native.projectId,location.project.id);
    assert.equal(bound.refs[0].name,selected.name);
    const stockView=stagedRuneProjectResponse({method:"GET",url:new URL(origin+"/api/project"),registry:bound,engineRows:listed,approved:true});
    assert.equal(stockView.status,200);
    assert.deepEqual(stockView.body.map(row=>[row.id,row.name,row.canonical]),[[location.project.id,selected.name,selected.targetPath]]);
    assert.equal(stockView.body[0].time.active,listed.find(row=>row.id===location.project.id).time.active);
    assert.equal(bound.activeReferenceId,selected.id);
    assert.equal((await readStagedPaastaRegistry({stageDirectory:out,revision:1})).refs[0].native,null);
    assert.equal((await readStagedPaastaRegistry({stageDirectory:out})).revision,2);
    const again=await requestJSON(origin,password,"/api/location?"+query);
    assert.equal(again.project.id,location.project.id);
    const sessions=await requestJSON(origin,password,"/api/session?"+query);
    assert.ok(Array.isArray(sessions.data??sessions));
    assert.equal((sessions.data??sessions).length,0);
    assert.equal(await readFile(registry,"utf8"),legacyText);
    assert.equal(await readFile(marker,"utf8"),text);
    assert.equal((await gitRun("rev-parse","HEAD")).stdout.trim(),baseline);
    assert.equal((await gitRun("status","--porcelain")).stdout.trim(),"");
    return {ok:true,engineVersion:openCodeV2Contract.version,syntheticProjects:1,listedAfterLocation:true,
      sameProjectOnReopen:true,sessionsCreated:0,sourceRegistryUnchanged:true,fixtureGitClean:true,nativeWindowOpened:false,
      paastaIdentityPreserved:true,stagedRevisions:2,priorRevisionUnchanged:true,stockRuneIndexEntries:stockView.body.length};
  }finally{
    if(await stopChild(child)){
      const checked=await realpath(root);
      if(dirname(checked)===temp&&fixtureName.test(basename(checked)))await rm(checked,{recursive:true,force:true,maxRetries:4,retryDelay:120});
    }
  }
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const args=process.argv.slice(2);
  if(args.length!==2||args[0]!=="--git"){
    console.error("Usage: node smoke-project-reference.mjs --git ABSOLUTE/git.exe");process.exitCode=2;
  }else smokeRuneProjectReference({git:args[1]}).then(result=>console.log(JSON.stringify(result))).catch(error=>{console.error(error);process.exitCode=1;});
}

