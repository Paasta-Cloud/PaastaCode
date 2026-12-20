import {test} from "node:test";
import assert from "node:assert/strict";
import {createRequire} from "node:module";
import {mkdtemp,mkdir,readFile,realpath,readdir,writeFile,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
const require=createRequire(import.meta.url);
const {recentFolders,startupWorkspace,writeWorkspacePreferences}=require("../desktop/startup-workspace.cjs");
await test("explicit local path wins, malformed explicit path does not silently select a different project", async()=>{
  const root=await mkdtemp(join(tmpdir(),"paasta-startup-"));
  try{
    const cwd=await realpath(root),a=join(cwd,"example A"), b=join(cwd,"example B");
    await mkdir(a);await mkdir(b);
    const input={cwd,cloudClient:join(cwd,"cloud-client"),saved:{workspace:a,recent:[a,b]}};
    assert.deepEqual(await startupWorkspace({...input,argv:["PaastaCode","--workspace=example B"]}),{workspace:b,source:"explicit"});
    assert.deepEqual(await startupWorkspace({...input,argv:["PaastaCode"]}),{workspace:a,source:"recent"});
    await assert.rejects(startupWorkspace({...input,argv:["PaastaCode","--workspace=missing"]}),/پیدا نشد/);
    await assert.rejects(startupWorkspace({...input,argv:["PaastaCode","--workspace="]}),/پیدا نشد/);
    assert.deepEqual(await startupWorkspace({...input,argv:[],smoke:true}),{workspace:cwd,source:"smoke"});
  }finally{await rm(root,{recursive:true,force:true});}
});
await test("skip missing, file, cloud, relative and tampered last paths; offer chooser if none survive",async()=>{
  const root=await mkdtemp(join(tmpdir(),"paasta-reopen-"));
  try{
    const cwd=await realpath(root), cloudClient=join(cwd,"cloud-client"),folder=join(cwd,"valid"),file=join(cwd,"file.txt");
    await mkdir(cloudClient);await mkdir(folder);await writeFile(file,"not a workspace");
    const saved={workspace:cloudClient,recent:[cloudClient,"relative",file,join(cwd,"gone"),folder,folder]};
    assert.deepEqual(recentFolders(saved,cloudClient),[file,join(cwd,"gone"),folder]);
    assert.deepEqual(await startupWorkspace({argv:[],saved,cloudClient,cwd}),{workspace:folder,source:"recent"});
    assert.deepEqual(await startupWorkspace({argv:[],saved:{...saved,recent:[file]},cloudClient,cwd}),{workspace:null,source:"ask"});
  }finally{await rm(root,{recursive:true,force:true});}
});
await test("persist only the requested snapshot with no partial temporary files in the profile",async()=>{
  const root=await mkdtemp(join(tmpdir(),"paasta-workspace-prefs-"));
  try{
    const profile=join(root,"profile"),prefs=join(profile,"workspace.json"),a=join(root,"A"),b=join(root,"B");
    await writeWorkspacePreferences(prefs,a,[a]);await writeWorkspacePreferences(prefs,b,[b,a]);
    assert.deepEqual(JSON.parse(await readFile(prefs,"utf8")),{workspace:b,recent:[b,a]});
    assert.deepEqual(await readdir(profile),["workspace.json"]);
  }finally{await rm(root,{recursive:true,force:true});}
});
