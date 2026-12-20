import assert from "node:assert/strict";
import test from "node:test";
import {createHash,randomUUID} from "node:crypto";
import {copyFile,mkdtemp,mkdir,readdir,readFile,realpath,rm,symlink} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join,resolve,sep} from "node:path";
import {AuraMemory,auraMemoryLimits} from "../src/aura-memory.mjs";
import {writePrivate} from "../src/account.mjs";

const tenant="authenticated-owner-a";
const reference={type:"decision",title:"کليد معماری ۱۴۰۵",key:"طراحی پایدار",content:"یک الگوی ساده برای اعتبارسنجی API",provenance:"یادداشت بازبینی مستقل"};
async function fixture(t){
  const temp=await realpath(tmpdir()),root=await mkdtemp(join(temp,"paasta-aura-memory-")),workspace=join(root,"workspace"),directory=join(root,"private","memory");
  assert.ok(resolve(root).startsWith(resolve(temp)+sep));
  t.after(()=>rm(root,{recursive:true,force:true}));
  await mkdir(workspace);let now=Date.now();
  return {root,workspace,directory,readClock:()=>now,advance:ms=>now+=ms,make:(other=workspace)=>new AuraMemory({workspace:other,directory,clock:()=>now})};
}
const write=(store,expectedRevision,patch={},owner=tenant)=>store.add({tenant:owner,expectedRevision,approved:true,record:{...reference,...patch}});
const scopeKey=(workspace,who)=>createHash("sha256").update(JSON.stringify([process.platform==="win32"?workspace.toLowerCase():workspace,who])).digest("hex");
test("manual approval and revision guard; encrypted persistence, search, data-only source and deduplication",async t=>{
  const {directory,make}=await fixture(t);const memory=make();
  assert.equal((await memory.list({tenant})).revision,0);
  await assert.rejects(memory.add({tenant,approved:false,expectedRevision:0,record:reference}),{status:400});
  const first=await write(memory,0,{source:"model",confidence:"verified",permissions:["world"]});
  assert.equal(first.record.source,"user-approved");
  assert.equal(first.record.confidence,"user-reported");
  assert.equal(first.record.permissions,undefined);
  assert.equal(first.record.provenance,reference.provenance);
  assert.equal(first.revision,1);
  assert.equal((await write(memory,1)).reused,true);
  await assert.rejects(write(memory,0,{title:"stale title"}),{status:409});
  await assert.rejects(write(memory,1,{content:"Same key different decision"}),{status:409});
  const restarted=make();
  const ranked=await restarted.list({tenant,query:"کلید 1405",type:"decision"});
  assert.equal(ranked.records[0].id,first.record.id);
  assert.deepEqual((await restarted.list({tenant,type:"working"})).records,[]);
  assert.deepEqual((await restarted.list({tenant,query:"notfound"})).records,[]);
  assert.equal((await restarted.list({tenant})).counts.stored,1);
  const [file]=await readdir(directory);
  if(process.platform==="win32")assert.ok(!(await readFile(join(directory,file),"utf8")).includes(reference.content));
  await assert.rejects(restarted.export({tenant,approved:false}),{status:400});
  const explicit=await restarted.export({tenant,approved:true});
  assert.equal(explicit.records.length,1);assert.equal(explicit.audit[0].action,"added");
  assert.equal(explicit.scopeKey,undefined);
});
test("supersede and expiry do not delete, physical removal is guarded and does not reactivate an archived note",async t=>{
  const {readClock,advance,make}=await fixture(t);const memory=make();
  const first=await write(memory,0,{expiresAt:readClock()+500});
  advance(1000);
  assert.equal((await memory.list({tenant})).records.length,0);
  assert.equal((await memory.list({tenant,includeArchived:true})).records[0].status,"expired");
  const second=await write(memory,1,{supersedes:first.record.id,content:"جایگزین با تاریخ جدید"});
  assert.equal(second.record.supersedes,first.record.id);
  assert.equal((await make().list({tenant,includeArchived:true})).records.find(x=>x.id===first.record.id).status,"superseded");
  await assert.rejects(memory.remove({tenant,id:second.record.id,expectedRevision:1,approved:true}),{status:409});
  await assert.rejects(memory.remove({tenant,id:second.record.id,expectedRevision:2,approved:"true"}),{status:400});
  const deleted=await memory.remove({tenant,id:second.record.id,expectedRevision:2,approved:true});
  assert.equal(deleted.revision,3);
  assert.equal((await memory.list({tenant})).counts.active,0);
  const result=await memory.export({tenant,approved:true});
  assert.deepEqual(result.records.map(x=>x.id),[first.record.id]);
  assert.equal(result.audit.at(-1).action,"removed");
  assert.ok(!JSON.stringify(result).includes(second.record.content));
});
test("explicit account/project/session isolation and copied ciphertext cannot rebind ownership",async t=>{
  const {root,workspace,directory,make}=await fixture(t),memory=make();
  const isolated=await write(memory,0,{scope:"session",sessionId:"ses_approved"});
  assert.deepEqual((await memory.list({tenant})).records,[]);
  assert.deepEqual((await memory.list({tenant,scope:"session",sessionId:"ses_other"})).records,[]);
  assert.equal((await memory.list({tenant,scope:"session",sessionId:"ses_approved"})).records[0].id,isolated.record.id);
  await assert.rejects(memory.remove({tenant,id:isolated.record.id,approved:true,expectedRevision:1}),{status:404});
  const different="authenticated-owner-b",otherWorkspace=join(root,"other");await mkdir(otherWorkspace);
  assert.deepEqual((await memory.list({tenant:different})).records,[]);
  assert.deepEqual((await make(otherWorkspace).list({tenant,scope:"session",sessionId:"ses_approved"})).records,[]);
  await write(memory,0,{content:"different owner"},different);
  await copyFile(join(directory,scopeKey(workspace,tenant)+".json"),join(directory,scopeKey(workspace,different)+".json"));
  await assert.rejects(make().list({tenant:different}),{status:400});
  assert.equal((await memory.list({tenant,scope:"session",sessionId:"ses_approved"})).records[0].id,isolated.record.id);
});
test("reject secrets, control text, unsafe storage and oversized manual fields",async t=>{
  const {root,workspace,make}=await fixture(t);const memory=make();
  for(const field of [
    {content:"Authorization: Bearer abcdefghijklmnopqrstuvwxyz"},
    {provenance:"-----BEGIN PRIVATE KEY-----"},
    {content:'var api_key = "a_secret_example";'},
    {title:"abc\u202e123"},
    {content:"x".repeat(auraMemoryLimits.content+1)},
    {expiresAt:"not a date"},
  ])await assert.rejects(write(memory,0,field),{status:400});
  assert.equal((await memory.list({tenant})).counts.stored,0);
  assert.throws(()=>new AuraMemory({workspace,directory:join(workspace,"store")}),{status:400});
  const outside=join(root,"target"),junction=join(root,"junction");await mkdir(outside);
  await symlink(outside,junction,process.platform==="win32"?"junction":"dir");
  await assert.rejects(write(new AuraMemory({workspace,directory:join(junction,"memory")}),0),{status:400});
  assert.deepEqual(await readdir(outside),[]);
});
test("capacity does not silently evict notes, explicit delete frees one slot",async t=>{
  const {workspace,directory,readClock,make}=await fixture(t),memory=make(),key=scopeKey(workspace,tenant);
  const records=Array.from({length:auraMemoryLimits.records},(_,i)=>({id:randomUUID(),scope:"project",sessionId:null,type:"semantic",key:"item-"+i,
    title:"item "+i,content:"fixture record "+i,provenance:"",source:"user-approved",confidence:"user-reported",createdAt:readClock(),updatedAt:readClock(),
    expiresAt:readClock()-1,supersedes:null,supersededBy:null}));
  await writePrivate(join(directory,key+".json"),{version:1,scopeKey:key,records,audit:[],revision:12});
  await assert.rejects(write(memory,12),{status:409});
  assert.equal((await memory.list({tenant,includeArchived:true})).counts.stored,auraMemoryLimits.records);
  await memory.remove({tenant,id:records[0].id,expectedRevision:12,approved:true});
  const newRecord=await write(memory,13);
  assert.equal(newRecord.revision,14);
  assert.equal((await memory.list({tenant})).counts.stored,auraMemoryLimits.records);
});


test("concurrent writers in the owning workspace must refresh before replacing a changed revision",async t=>{
  const {make}=await fixture(t);const left=make(),right=make();
  const results=await Promise.allSettled([write(left,0,{title:"first proposed record",key:"first-choice"}),write(right,0,{title:"second proposed record",key:"second-choice"})]);
  assert.equal(results.filter(x=>x.status==="fulfilled").length,1);
  assert.equal(results.find(x=>x.status==="rejected").reason.status,409);
  const reopened=await make().list({tenant});
  assert.equal(reopened.revision,1);assert.equal(reopened.records.length,1);
});
