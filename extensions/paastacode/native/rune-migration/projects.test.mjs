import assert from "node:assert/strict";
import test from "node:test";
import {mkdtemp,mkdir,readFile,realpath,rm,writeFile} from "node:fs/promises";
import {join,resolve,sep} from "node:path";
import {tmpdir} from "node:os";
import {buildManifest,exportProjectReferences,legacyPreferencesPath,makeRuneProjectLink,manifestName} from "./export-paasta-projects.mjs";

const now=new Date("2026-12-19T13:00:00Z");
test("Windows order/current, first 12, cloud and unsafe paths excluded, credentials and history stripped",()=>{
  const preferences={workspace:"D:\\Projects\\Current",recent:["d:/projects/current","D:/Projects/A","D:/Projects/B",
    "C:\\Users\\Someone\\PaastaCode\\cloud-client\\remote","\\\\host\\share","D:\\a\\..\\b","D:\\project\\CON.js","D:\\project\\a:b","D:\\a\\x\u200f",
    ...Array.from({length:20},(_,i)=>"D:/Projects/Extra"+i)],
    account:{token:"fixture-secret"},sessions:["chat"],browser:{bookmark:"sensitive url"},timestamp:21};
  const data=buildManifest(preferences,{sourcePlatform:"win32",now});
  assert.equal(data.version,1);assert.equal(data.projects.length,12);
  assert.deepEqual(data.projects.slice(0,3).map(x=>[x.name,x.current,x.targetPath]),[
    ["Current",true,"D:\\Projects\\Current"],["A",false,"D:\\Projects\\A"],["B",false,"D:\\Projects\\B"]]);
  assert.ok(data.projects.every(x=>x.status==="unchecked-local-path"));
  assert.doesNotMatch(JSON.stringify(data),/fixture-secret|sensitive url|cloud-client|sessions|history/);
});
test("Windows -> Linux and macOS: remaps only explicitly mapped folders, detects collision, uses longest root",()=>{
  const preferences={workspace:"D:/Projects/One/Repository",recent:["D:/Projects/Other","Z:/Somewhere/External","J:/Work/Two"]};
  const maps=[{from:"D:/Projects","to":"/Users/Person/Projects"},{from:"D:/Projects/One","to":"/Users/Person/Top"},
    {from:"J:/Work/Two","to":"/Users/Person/Top/Repository"}];
  const mac=buildManifest(preferences,{sourcePlatform:"win32",targetPlatform:"darwin",mappings:maps,now});
  assert.deepEqual(mac.projects.map(x=>[x.targetPath,x.status]),[
    ["/Users/Person/Top/Repository","unchecked-local-path"],["/Users/Person/Projects/Other","unchecked-local-path"],
    [null,"path-map-required"],[null,"mapping-conflict"]]);
  const linux=buildManifest({workspace:"D:/Projects/One/Repository"},{sourcePlatform:"win32",targetPlatform:"linux",now,
    mappings:[{from:"D:/","to":"/home/owner"}]});
  assert.equal(linux.projects[0].targetPath,"/home/owner/Projects/One/Repository");
  const back=buildManifest({workspace:"/home/owner/folder:unsafe"},{sourcePlatform:"linux",targetPlatform:"win32",now,
    mappings:[{from:"/home/owner","to":"D:/Projects"}]});
  assert.equal(back.projects[0].targetPath,null);
});
test("Rune deep links only refer to valid folders, no command or prompt parameters",()=>{
  const local="/home/test/Foo #100% & سلام";
  const link=new URL(makeRuneProjectLink(local,{platform:"linux"}));
  assert.equal(link.protocol,"opencode-rune:");assert.equal(link.hostname,"open-project");
  assert.deepEqual([...link.searchParams.entries()],[["directory",local]]);assert.equal(link.hash,"");
  assert.throws(()=>makeRuneProjectLink("C:/tmp/../other",{platform:"win32"}));
  assert.throws(()=>makeRuneProjectLink("\\\\host\\folder",{platform:"win32"}));
  assert.throws(()=>makeRuneProjectLink("/net/else/project",{platform:"linux"}));
  assert.throws(()=>makeRuneProjectLink("/home/a",{platform:"darwin",scheme:"https"}));
  assert.equal(legacyPreferencesPath({platform:"win32",home:"C:/Users/Test",env:{APPDATA:"D:/Roaming"}}),"D:\\Roaming\\PaastaCode\\workspace.json");
  assert.equal(legacyPreferencesPath({platform:"darwin",home:"/Users/name",env:{}}),"/Users/name/Library/Application Support/PaastaCode/workspace.json");
  assert.equal(legacyPreferencesPath({platform:"linux",home:"/home/name",env:{XDG_CONFIG_HOME:"/private/config"}}),"/private/config/PaastaCode/workspace.json");
});
test("copy-only export on disk, refuses source-profile paths and preexisting destination",async t=>{
  const temp=await realpath(tmpdir()),root=await mkdtemp(join(temp,"paasta-rune-manifest-"));assert.ok(resolve(root).startsWith(resolve(temp)+sep));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const source=join(root,"PaastaCode"),isolated=join(root,"candidate-files");await mkdir(source);await mkdir(isolated);
  const registry=join(source,"workspace.json"),destination=join(isolated,manifestName);
  const original=JSON.stringify({workspace:"D:/Workspace/Real",recent:["D:/Workspace/Other"],credentials:"fixture-never-include"});
  await writeFile(registry,original);
  const parameters={preferencesPath:registry,sourcePlatform:"win32",targetPlatform:"win32",now};
  await assert.rejects(exportProjectReferences({...parameters,destination:join(source,manifestName)}),/active application profile/);
  const expected=await exportProjectReferences({...parameters,destination});
  const first=await readFile(destination,"utf8");
  assert.deepEqual(JSON.parse(first),expected);assert.doesNotMatch(first,/fixture-never-include/);assert.equal(expected.projects.length,2);
  await assert.rejects(exportProjectReferences({...parameters,destination}),{code:"EEXIST"});
  assert.equal(await readFile(destination,"utf8"),first);
  assert.equal(await readFile(registry,"utf8"),original);
});

