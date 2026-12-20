import test from "node:test";
import assert from "node:assert/strict";
import {mkdtemp,mkdir,link,lstat,readdir,readFile,realpath,rm,symlink,writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve,sep} from "node:path";
import {AuraCheckpoints,auraCheckpointLimits} from "../src/aura-checkpoints.mjs";

const tenant="local:test:owner-a";
const a="function value(){return 1;}\n",b="function value(){return 2;}\n",c="function value(){return 3;}\n";
const relay=(t,x)=>t.after(()=>rm(x,{recursive:true,force:true}));
async function fixture(t){
  const temp=await realpath(tmpdir());
  const root=await mkdtemp(join(temp,"paasta-aura-checkpoint-")),workspace=join(root,"workspace"),directory=join(root,"private","aura");
  assert.ok(resolve(root).startsWith(resolve(temp)+sep));relay(t,root);
  await mkdir(workspace);await mkdir(join(workspace,"src"));
  const file=join(workspace,"src","index.js");
  await writeFile(file,a);
  return {root,workspace,directory,file,store:new AuraCheckpoints({workspace,directory})};
}
test("checkpoint capture is explicit and one-file restore requires preview digest and confirmation; backup can undo",async t=>{
  const {workspace,directory,file,store}=await fixture(t);const side=join(workspace,"src","other.js");await writeFile(side,a);
  const point=await store.capture({tenant,files:["src/index.js","src/other.js"]});
  assert.equal(point.kind,"manual");assert.equal(point.files.length,2);
  assert.equal(point.files[0].digest.length,64);assert.ok(!("content" in point.files[0]));
  const persisted=new AuraCheckpoints({workspace,directory});
  assert.equal((await persisted.list({tenant}))[0].id,point.id);
  let preview=await persisted.preview({tenant,id:point.id});
  assert.deepEqual(preview.files.map(x=>[x.status,x.canRestore]),[["unchanged",false],["unchanged",false]]);
  await writeFile(file,b);await writeFile(side,c);
  preview=await persisted.preview({tenant,id:point.id});
  const first=preview.files[0];assert.equal(first.status,"changed");
  await assert.rejects(persisted.restore({tenant,id:point.id,path:first.path,confirm:false,previewDigest:first.previewDigest}));
  await assert.rejects(persisted.restore({tenant,id:point.id,path:first.path,confirm:true,previewDigest:"0".repeat(64)}));
  assert.equal(await readFile(file,"utf8"),b);
  assert.equal((await persisted.list({tenant})).length,1);
  const restored=await persisted.restore({tenant,id:point.id,path:first.path,confirm:true,previewDigest:first.previewDigest});
  assert.equal(restored.restored,true);
  assert.equal(await readFile(file,"utf8"),a);
  assert.equal(await readFile(side,"utf8"),c,"confirmed one-file restore cannot touch other files");
  const backup=(await persisted.list({tenant})).find(x=>x.id===restored.backupId);
  assert.equal(backup.kind,"pre-restore");
  const undo=(await persisted.preview({tenant,id:backup.id})).files[0];
  await persisted.restore({tenant,id:backup.id,path:undo.path,confirm:true,previewDigest:undo.previewDigest});
  assert.equal(await readFile(file,"utf8"),b);
  assert.deepEqual(await persisted.list({tenant:"separate-account"}),[]);
  await assert.rejects(persisted.preview({tenant:"separate-account",id:point.id}));
  const other=join(workspace,"other");await mkdir(other);
  assert.deepEqual(await new AuraCheckpoints({workspace:other,directory}).list({tenant}),[]);
  await assert.rejects(new AuraCheckpoints({workspace:other,directory}).preview({tenant,id:point.id}));
  assert.ok(!(await readdir(join(workspace,"src"))).some(x=>x.startsWith(".paasta-restore-")));
});
test("no to before-write staleness, missing files, replacement of identical bytes, or wrong preview file",async t=>{
  const {workspace,file,store}=await fixture(t);const source2=join(workspace,"src","same.js");await writeFile(source2,a);
  const point=await store.capture({tenant,files:["src/index.js","src/same.js"]});
  await writeFile(file,b);await writeFile(source2,b);
  const [first,second]=(await store.preview({tenant,id:point.id})).files;
  assert.notEqual(first.previewDigest,second.previewDigest);
  await assert.rejects(store.restore({tenant,id:point.id,path:second.path,previewDigest:first.previewDigest,confirm:true}));
  await writeFile(file,c);
  await assert.rejects(store.restore({tenant,id:point.id,path:first.path,previewDigest:first.previewDigest,confirm:true}),e=>e.status===409);
  assert.equal(await readFile(file,"utf8"),c);
  await rm(file);
  const fresh=(await store.preview({tenant,id:point.id})).files[0];
  assert.equal(fresh.status,"missing");assert.equal(fresh.canRestore,false);
  await assert.rejects(store.restore({tenant,id:point.id,path:first.path,previewDigest:first.previewDigest,confirm:true}),e=>e.status===404);
  await assert.rejects(lstat(file),e=>e.code==="ENOENT");
  await writeFile(file,b);
  await assert.rejects(store.restore({tenant,id:point.id,path:first.path,previewDigest:first.previewDigest,confirm:true}),e=>e.status===409);
  assert.equal(await readFile(file,"utf8"),b);
});
test("reject path traversal, secrets, hardlinks, NTFS junctions, oversize and binary without storing a partial snapshot",async t=>{
  const {root,workspace,directory,file,store}=await fixture(t);
  const external=join(root,"external");await mkdir(external);await writeFile(join(external,"outside.js"),a);
  await writeFile(join(workspace,".env"),"SERVER_PORT=3888");
  await writeFile(join(workspace,"secret.json"),'{"a":1}');
  await writeFile(join(workspace,"fail.js"),'const apiKey = "fixture-secret-example";');
  await writeFile(join(workspace,"binary.txt"),Buffer.from([65,0,66]));
  await writeFile(join(workspace,"large.txt"),Buffer.alloc(auraCheckpointLimits.fileBytes+1,65));
  await link(file,join(workspace,"hard.js"));
  await symlink(external,join(workspace,"junction"),process.platform==="win32"?"junction":"dir");
  for(const path of ["../external/outside.js","/etc/test.txt","C:/Users/data.js","src/index.js:private",".env","secret.json","fail.js","hard.js","junction/outside.js","binary.txt","large.txt","src//index.js","NUL.js"]){
    await assert.rejects(store.capture({tenant,files:[path]}),{status:400},path);
  }
  await assert.rejects(store.capture({tenant,files:["src/index.js","src/index.js"]}),{status:400});
  await assert.rejects(store.capture({tenant,files:Array.from({length:17},(_,i)=>"src/x"+i+".js")}),{status:400});
  assert.deepEqual(await store.list({tenant}),[]);
  await rm(join(workspace,"hard.js"));
  await assert.rejects(store.capture({tenant,files:["src/index.js","fail.js"]}),{status:400});
  assert.deepEqual(await store.list({tenant}),[]);
  assert.equal(await readFile(join(external,"outside.js"),"utf8"),a);
  assert.throws(()=>new AuraCheckpoints({workspace,directory:join(workspace,"private")}),{status:400});
  const outsideLeaf=join(root,"outside-store");await mkdir(outsideLeaf);await symlink(outsideLeaf,directory.replace(sep+"aura",""),process.platform==="win32"?"junction":"dir");
  await assert.rejects(new AuraCheckpoints({workspace,directory}).capture({tenant,files:["src/index.js"]}),{status:400});
  assert.deepEqual(await readdir(outsideLeaf),[]);
});


test("advisory metadata is rebuildable and old snapshot remains independently accessible",async t=>{
  const {workspace,directory,file,store}=await fixture(t);
  const old=await store.capture({tenant,files:["src/index.js"]});
  await writeFile(file,b);
  const current=await store.capture({tenant,files:["src/index.js"]});
  const oldTab=await store.preview({tenant,id:old.id});
  const [scope]=await readdir(directory);const meta=join(directory,scope,"metadata.json");
  assert.ok((await lstat(meta)).isFile());
  if(process.platform==="win32")assert.doesNotMatch((await readFile(join(directory,scope,old.id+".json"))).toString("utf8"),/src\/index|function value/);
  await rm(meta);
  const recovered=new AuraCheckpoints({workspace,directory});
  const rebuilt=await recovered.list({tenant});
  assert.deepEqual(new Set(rebuilt.map(x=>x.id)),new Set([old.id,current.id]));
  assert.ok((await lstat(meta)).isFile());
  await assert.rejects(recovered.restore({tenant,id:old.id,path:"src/index.js",previewDigest:oldTab.files[0].previewDigest,confirm:true}),e=>e.status===409);
  assert.equal((await recovered.preview({tenant,id:old.id})).files[0].status,"changed");
  assert.equal(await readFile(file,"utf8"),b);
});
