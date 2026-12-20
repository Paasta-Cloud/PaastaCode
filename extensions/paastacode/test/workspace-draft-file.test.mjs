import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,link,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import drafts from '../desktop/draft-file.cjs';
import {WorkspaceGit} from '../src/git.mjs';
test('selected text, real path and signatures are guarded before drafting',async()=>{
 const root=await mkdtemp(join(tmpdir(),'paasta-native-draft-unit-'));
 try{
  await writeFile(join(root,'note.txt'),'sample UTF-8 آ');
  assert.equal(Buffer.from((await drafts.draftFile(root,'note.txt')).bytes).toString(),'sample UTF-8 آ');
  assert.equal((await drafts.draftFile(root,'note.txt','selected line')).name,'note-selection.txt');
  for(const name of ['.env','config/.ENV.production','ssh/id_ed25519','foo.pem','dir/../note.txt','foo/CON.txt','.git/config','key-store.json']){
   assert.equal(drafts.safeDraftPath(name),false,name);
   await assert.rejects(drafts.draftFile(root,name,'test'),/محرمانه/);
  }
  await assert.rejects(drafts.draftFile(root,'note.txt','password=synthetic-fixture'),/محرمانه/);
  await link(join(root,'note.txt'),join(root,'second.txt'));
  await assert.rejects(drafts.draftFile(root,'note.txt'),/معمولی/);
  const localGit=new WorkspaceGit(root);
  localGit.status=()=>{throw Error('Diff should not read a protected path');};
  await assert.rejects(localGit.diff('.env'),{code:'WORKSPACE_PRIVATE_PATH'});
  localGit.status=()=>({repository:true,files:[{path:'safe.txt',previous:'.env'}]});
  localGit.call=()=>{throw Error('Diff should not call git for protected path');};
  await assert.rejects(localGit.diff('safe.txt'),{code:'WORKSPACE_PRIVATE_PATH'});
 }finally{await rm(root,{recursive:true,force:true});}
});

test("native workspace save rejects stale contents and hardlinked target without modifying linked files",async()=>{
 const root=await mkdtemp(join(tmpdir(),"paasta-native-save-"));
 try{
  const {files}=await import("../desktop/desk.cjs");
  const file=join(root,"note.txt"),alias=join(root,"alias.txt"),command=await files(root);
  await writeFile(file,"initial");
  const prior=await command("read","note.txt");
  await writeFile(file,"external change");
  await assert.rejects(command("save","note.txt","overwrite",prior));
  assert.equal(await command("read","note.txt"),"external change");
  await command("save","note.txt","safe save","external change");
  await link(file,alias);
  await assert.rejects(command("save","note.txt","overwrite","safe save"),/پیوند مشترک/u);
  assert.equal(await command("read","alias.txt"),"safe save");
 }finally{await rm(root,{recursive:true,force:true});}
});
