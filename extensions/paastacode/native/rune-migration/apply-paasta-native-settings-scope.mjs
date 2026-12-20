import {lstat,readFile,realpath,writeFile} from "node:fs/promises";
import {basename,isAbsolute,join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
const paths={browserFa:"plugins/browser/locales/fa.json",pages:"features/settings/src/pages/mod.rs",go:"features/settings/src/pages/go_usage.rs"};
function one(source,anchor,replacement){
 const lf=source.replace(/\r\n/g,"\n");
 if(lf.split(anchor).length!==2)throw Error("Paasta Settings scope source anchor mismatch: "+anchor.slice(0,100));
 const output=lf.replace(anchor,replacement);
 return source.includes("\r\n")?output.replace(/\n/g,"\r\n"):output;
}
export function transformPaastaNativeSettingsScope(src){
 const out={...src};
 const obj=JSON.parse(src.browserFa);
 if(Object.hasOwn(obj,"settings.title"))throw Error("Browser settings.title already has an override; review instead of replacing");
 out.browserFa=one(src.browserFa,"{\n","{\n  \"settings.title\": \"مرورگر\",\n");
 if(JSON.parse(out.browserFa)["settings.title"]!=="مرورگر")throw Error("Browser Persian title not inserted");
 const selector="pub fn show_page(host: &mut dyn SettingsHost, page: Page) {";
 const helper=`fn paasta_models_provider_page(host: &dyn SettingsHost, page: &Page) -> bool {
    matches!(page, Page::Providers | Page::Models) && host.paasta_settings_account().is_some()
}

`;
 out.pages=one(src.pages,
  '/// Shows `page` (Desktop\'s `surface.select`): resets ephemeral page UI state and kicks off loads',
  helper+'/// Shows `page` (Desktop\'s `surface.select`): resets ephemeral page UI state and kicks off loads');
 out.pages=one(out.pages,"    if page.per_server() && host.is_server_listed(&key) {",
  "    let paasta_account_only = paasta_models_provider_page(host, &page);\n    if !paasta_account_only && page.per_server() && host.is_server_listed(&key) {");
 out.pages=one(out.pages,"    match &page {\n        Page::Providers => {\n            host.sync_catalogs(None);",
  "    match &page {\n        Page::Providers | Page::Models if paasta_account_only => {}\n        Page::Providers => {\n            host.sync_catalogs(None);");
 out.pages=one(out.pages,"    if host.settings_open() {\n        host.wake_settings_plugins();\n    }",
  "    if host.settings_open() && !paasta_account_only {\n        host.wake_settings_plugins();\n    }");
 out.pages=one(out.pages,'    let page = resolved_page(s);\n    if let Some((key, title, description)) = unavailable_page_meta(s, &page) {',
  '    let page = resolved_page(s);\n    // Branded account status is independent of the upstream engine/server connection.\n    if paasta_models_provider_page(s, &page) {\n        return match page {\n            Page::Providers => providers::view(s, p),\n            Page::Models => models::view(s, p),\n            _ => unreachable!(),\n        };\n    }\n    if let Some((key, title, description)) = unavailable_page_meta(s, &page) {');
 out.go=one(src.go,"fn load_for(host: &mut dyn SettingsHost, key: ServerKey) {",
   "fn load_for(host: &mut dyn SettingsHost, key: ServerKey) {\n    if host.paasta_settings_account().is_some() { return; }");
 return out;
}
export async function adaptPaastaNativeSettingsScope(checkout,{apply=false}={}){
 if(typeof checkout!=="string"||!isAbsolute(checkout))throw Error("Absolute branded checkout required.");
 const root=await realpath(checkout);
 if(!/^paasta-rune-branded-[A-Za-z0-9-]+$/.test(basename(root)))throw Error("Refusing non-branded isolated checkout.");
 const files={},input={};
 for(const [key,rel] of Object.entries(paths)){
   const path=join(root,"packages","desktop",rel);
   const st=await lstat(path);
   if(await realpath(path)!==path||!st.isFile()||st.isSymbolicLink())throw Error("Unexpected native Settings source path.");
   files[key]=path;input[key]=await readFile(path,"utf8");
 }
 const output=transformPaastaNativeSettingsScope(input);
 if(apply)for(const key of Object.keys(files))await writeFile(files[key],output[key]);
 return {ok:true,applied:apply,files:Object.values(paths)};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const [checkout,flag,...rest]=process.argv.slice(2);
 if(!checkout||rest.length||(flag!==undefined&&flag!=="--apply"))throw Error("usage: node apply-paasta-native-settings-scope.mjs <isolated branded checkout> [--apply]");
 console.log(JSON.stringify(await adaptPaastaNativeSettingsScope(checkout,{apply:flag==="--apply"})));
}
