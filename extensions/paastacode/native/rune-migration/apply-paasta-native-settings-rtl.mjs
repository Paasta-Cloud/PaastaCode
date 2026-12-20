import {lstat,readFile,realpath,writeFile} from "node:fs/promises";
import {basename,isAbsolute,join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
const paths={nav:"shell/navigation/list.rs",regions:"shell/view/regions.rs"};
function one(source,anchor,replacement){
 const lf=source.replace(/\r\n/g,"\n");
 if(lf.split(anchor).length!==2)throw Error("Paasta Settings/RTL source anchor mismatch: "+anchor.slice(0,100));
 const output=lf.replace(anchor,replacement);
 return source.includes("\r\n")?output.replace(/\n/g,"\r\n"):output;
}
export function transformPaastaNativeSettingsRtl(src){
 const out={...src};
 out.nav=one(src.nav,'action_btn(p, "nav-paasta-studio", &ic::MONITOR,','action_btn(p, "nav-paasta-studio", &ic::PHOTO,');
 out.nav=one(out.nav,'action_btn(p, "nav-paasta-usage", &ic::MONITOR,','action_btn(p, "nav-paasta-usage", &ic::WINDOW_ANALYTICS,');
 out.nav=one(out.nav,'action_btn(p, "nav-paasta-settings", &ic::MONITOR,','action_btn(p, "nav-paasta-settings", &ic::SETTINGS_GEAR,');
 out.nav=one(out.nav,"s.open_settings_page(crate::settings::pages::Page::General, tx);",
  "// Match stock HomeUtilityNav: select-page alone leaves the loaded Settings screen closed.\n                            s.toggle_settings(tx);");
 out.regions=one(src.regions,
  "        let direction = if fa { Align::End } else { Align::Start };\n        let line = |value: &'static str| text(value).w_full().min_w(0.0).wrap().wrap_anywhere().align(direction);",
  "        let direction = ui_direction();\n        // Rune alignment is logical: Start is the right edge of an explicitly RTL paragraph.\n        let line = |value: &'static str| text(value).dir(direction).w_full().min_w(0.0).wrap().wrap_anywhere().align(Align::Start);");
 out.regions=one(out.regions,
  'col().key(key).role("main").label(title).w_full().h_full().min_h(0.0)',
  'col().key(key).role("main").label(title).dir(direction).w_full().h_full().min_h(0.0)');
 return out;
}
export async function adaptPaastaNativeSettingsRtl(checkout,{apply=false}={}){
 if(typeof checkout!=="string"||!isAbsolute(checkout))throw Error("Absolute branded checkout required.");
 const root=await realpath(checkout);
 if(!/^paasta-rune-branded-[A-Za-z0-9-]+$/.test(basename(root)))throw Error("Refusing non-branded isolated checkout.");
 const files={},input={};
 for(const [key,rel] of Object.entries(paths)){
   const path=join(root,"packages","desktop","apps","desktop","src",rel);
   const st=await lstat(path);
   if(await realpath(path)!==path||!st.isFile()||st.isSymbolicLink())throw Error("Unexpected native folder/source path.");
   files[key]=path;input[key]=await readFile(path,"utf8");
 }
 const output=transformPaastaNativeSettingsRtl(input);
 if(apply)for(const key of Object.keys(files))await writeFile(files[key],output[key]);
 return {ok:true,applied:apply,files:Object.values(paths)};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const [checkout,flag,...rest]=process.argv.slice(2);
 if(!checkout||rest.length||(flag!==undefined&&flag!=="--apply"))throw Error("usage: node apply-paasta-native-settings-rtl.mjs <isolated branded checkout> [--apply]");
 console.log(JSON.stringify(await adaptPaastaNativeSettingsRtl(checkout,{apply:flag==="--apply"})));
}

