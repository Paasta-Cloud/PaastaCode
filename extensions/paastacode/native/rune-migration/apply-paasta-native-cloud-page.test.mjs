import test from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {readFile} from "node:fs/promises";
import {join} from "node:path";
import {adaptPaastaNativeCloud,transformPaastaNativeCloud} from "./apply-paasta-native-cloud-page.mjs";
const stage=process.env.PAASTA_CLOUD_PAGE_FIXTURE,rustfmt=process.env.PAASTA_NATIVE_PAGES_RUSTFMT;
test("untrusted path and drifted native source refused before changes",async()=>{
 await assert.rejects(adaptPaastaNativeCloud("relative"),/Absolute branded checkout/);
 assert.throws(()=>transformPaastaNativeCloud({brand:"drift"}),/anchor mismatch/);
});
test("native branded page replaces visible nav only; reads verified scoped counts", {skip:!stage},async()=>{
 const root=join(stage,"packages","desktop","apps","desktop");
 const list={nav:"shell/navigation/list.rs",sidebar:"shell/view/sidebar.rs",titlebar:"shell/view/titlebar.rs",
 home:"shell/view/home/projects.rs",regions:"shell/view/regions.rs",brand:"paasta_brand.rs",kernel:"kernel.rs"};
 const read=async()=>Object.fromEntries(await Promise.all(Object.entries(list).map(async([k,p])=>[k,await readFile(join(root,"src",p),"utf8")])));
 const before=await read(),out=transformPaastaNativeCloud(before);
 assert.equal((await adaptPaastaNativeCloud(stage)).applied,false);
 assert.deepEqual(await read(),before);
 for(const key of ["nav","sidebar","titlebar","home"])assert.match(out[key],/paasta_cloud_nav\(/);
 assert.match(out.regions,/page == PaastaPage::Cloud \{ return paasta_cloud_page\(/);
 assert.match(out.regions,/return automations_region\(s, p, size\)/);
 assert.match(out.regions,/PaastaCloudAccess::Ready/);
 assert.match(out.regions,/if view\.access == PaastaCloudAccess::Ready/);
 assert.match(out.regions,/logo_view\(16\.0\)/);
 assert.match(out.regions,/role\("main"\)/);
 assert.match(out.regions,/paasta-cloud-go-usage/);
 for(const key of ["deploy","storage","network","operations","billing","cloud-ai"])
  assert(out.regions.includes('"'+key+'"'));
 assert.match(out.kernel,/crate::shell::view::regions::PAASTA_CLOUD_SNAPSHOT,/);
 assert.doesNotMatch(out.regions,/https?:\/\/|\.fetch\(|\.post\(/);
 const logo=await readFile(join(root,"assets","paasta-brand","icon.png"));
 assert.equal(logo.subarray(0,8).toString("hex"),"89504e470d0a1a0a");
 if(rustfmt)for(const [k,code] of Object.entries(out)){
  const r=spawnSync(rustfmt,["--edition","2024","--emit","stdout","--config","skip_children=true"],{input:code,encoding:"utf8",maxBuffer:1048576});
  assert.equal(r.status,0,k+": "+(r.error||r.stderr||""));
 }
});
