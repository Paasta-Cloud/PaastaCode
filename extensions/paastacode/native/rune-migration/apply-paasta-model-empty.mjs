import {lstat,readFile,realpath,writeFile} from "node:fs/promises";
import {basename,isAbsolute,join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
const relative="packages/desktop/apps/desktop/src/session/composer/pickers/mod.rs";
function replace(source,anchor,replacement){
 const lf=source.replace(/\r\n/g,"\n");
 if(lf.split(anchor).length!==2)throw Error("Pinned Rune picker anchor changed.");
 const next=lf.replace(anchor,replacement);
 return source.includes("\r\n")?next.replace(/\n/g,"\r\n"):next;
}
export function adaptStockPicker(source){
 let out=replace(source,
   "    fn picker_model_actions(&self) -> Vec<ModelAction> {\n        vec![ModelAction::Connect, ModelAction::Manage]",
   "    fn picker_model_actions(&self) -> Vec<ModelAction> {\n        if crate::paasta_brand::enabled() { return Vec::new(); }\n        vec![ModelAction::Connect, ModelAction::Manage]");
 out=replace(out,
   "    fn picker_open_unpaid(&mut self, tx: &mut Tx) -> bool {\n        crate::connect::open_unpaid(self, tx);",
   `    fn picker_open_unpaid(&mut self, tx: &mut Tx) -> bool {
        if crate::paasta_brand::enabled() {
            // The upstream hook handles lack of a paid provider, not an empty catalog:
            // a real free Paasta catalog must still open the normal stock list.
            if !self.composer_ext.pickers.catalog.models.is_empty() { return false; }
            self.picker_model_opening(tx);
            let fa = opencode_i18n::locale().id() == "fa";
            let title = if fa { "مدل پاستا در دسترس نیست" } else { "No Paasta models available" };
            let detail = if fa {
                "وضعیت اتصال حساب و سرویس پاستا را بررسی کنید و دوباره تلاش کنید."
            } else {
                "Check the Paasta account connection and service status, then try again."
            };
            crate::status_toast::say(self, title, detail);
            return true;
        }
        crate::connect::open_unpaid(self, tx);`);
 return out;
}
export async function adaptPicker(checkout,{apply=false}={}){
 if(typeof checkout!=="string"||!isAbsolute(checkout))throw Error("Absolute branded checkout required.");
 const root=await realpath(checkout);
 if(!/^paasta-rune-branded-[A-Za-z0-9-]+$/.test(basename(root)))throw Error("Refusing non-branded isolated checkout.");
 const path=join(root,relative);
 const st=await lstat(path);
 if(await realpath(path)!==path||!st.isFile()||st.isSymbolicLink())throw Error("Unexpected candidate source path.");
 const out=adaptStockPicker(await readFile(path,"utf8"));
 if(apply)await writeFile(path,out);
 return {ok:true,applied:apply,relative};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const [checkout,flag,...rest]=process.argv.slice(2);
 if(!checkout||rest.length||(flag!==undefined&&flag!=="--apply"))throw Error("usage: node apply-paasta-model-empty.mjs <isolated stage> [--apply]");
 console.log(JSON.stringify(await adaptPicker(checkout,{apply:flag==="--apply"})));
}
