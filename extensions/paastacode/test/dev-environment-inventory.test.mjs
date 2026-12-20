import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,writeFile,rm,realpath} from "node:fs/promises";
import {join,dirname,basename} from "node:path";
import {tmpdir} from "node:os";
import {inspectDevelopmentEnvironment} from "../src/dev-environment-inventory.mjs";
import {workspaceHelperGrants} from "../src/workspace-helpers.mjs";
test("development inventory finds candidates without running them and reports unknown honestly",async()=>{
 const base=await realpath(tmpdir()),root=await realpath(await mkdtemp(join(base,"paasta-env-test-")));
 try{
  const win=process.platform==="win32";
  const venv=join(root,".venv",win?"Scripts":"bin"),bin=join(root,"bin");
  await mkdir(venv,{recursive:true});await mkdir(bin);
  for(const name of win?["python.exe","pyinstaller.exe"]:["python3","pyinstaller"])await writeFile(join(venv,name),"not an executable");
  await writeFile(join(bin,win?"node.exe":"node"),"not an executable");
  if(win){
   await writeFile(join(bin,"ISCC.exe"),"not an executable");
   await mkdir(join(root,".venv","Lib","site-packages","pyinstaller-6.11.0.dist-info"),{recursive:true});
  }
  const found=JSON.parse(await inspectDevelopmentEnvironment(root,{}, {PATH:bin}));
  for(const key of ["python","node","pyinstaller"])assert.equal(found[key].status,"candidate");
  assert.equal(found.innoSetup.status,win?"candidate":"not-applicable");
  if(win)assert.equal(found.pyinstaller.packageMetadataVersion,"6.11.0");
  assert.equal(found.python.version,null);
  assert.equal(found.checks.programsLaunched,0);assert(!JSON.stringify(found).includes(root));
  const unknown=JSON.parse(await inspectDevelopmentEnvironment(join(root,"missing"),{}, {PATH:"."}));
  assert.equal(unknown.python.status,"unknown");assert.equal(unknown.node.status,"unknown");
  assert.equal(unknown.checks.pathsChecked,0);
  await assert.rejects(inspectDevelopmentEnvironment(root,{command:"some-command"},{}),/no arguments/);
  assert.equal(workspaceHelperGrants.paasta_workspace_development_inventory,"allow");
 }finally{if(dirname(root)===base&&basename(root).startsWith("paasta-env-test-"))await rm(root,{recursive:true,force:true});}
});
