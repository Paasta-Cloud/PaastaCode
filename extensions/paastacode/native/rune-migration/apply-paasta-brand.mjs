import {createHash} from "node:crypto";
import {lstat,readFile,realpath,writeFile} from "node:fs/promises";
import {basename,isAbsolute,join,resolve} from "node:path";
import {pathToFileURL} from "node:url";

const paths={
  cargo:"Cargo.toml",lib:"src/lib.rs",appearance:"src/shell/appearance/mod.rs",
  language:"src/shell/appearance/language.rs",splash:"src/shell/view/splash.rs",
  home:"src/shell/view/home.rs",draft:"src/shell/view/draft.rs",
  connect:"src/workspace/servers/connect_screen/view.rs"
};
function one(source,anchor,replacement){
  const lf=source.replace(/\r\n/g,"\n");
  if(lf.split(anchor).length!==2)throw new Error("Pinned Rune source anchor mismatch: "+anchor.slice(0,90));
  const output=lf.replace(anchor,replacement);
  return source.includes("\r\n")?output.replace(/\n/g,"\r\n"):output;
}
export function portPaastaBrand(src){
  const out={...src};
  out.cargo=one(src.cargo,"[features]\n",'[features]\npaasta-native-brand = ["rune/woff2"]\n');
  out.lib=one(src.lib,"macro_rules! define_fonts {","mod paasta_brand;\n\nmacro_rules! define_fonts {");
  out.lib=one(out.lib,'    MAPPED.get_or_init(|| map_font_files(FONT_FILES))','    paasta_brand::fonts(MAPPED.get_or_init(|| map_font_files(FONT_FILES)))');
  out.lib=one(out.lib,"pub(crate) fn fonts() -> &'static [&'static [u8]] { FONTS }","pub(crate) fn fonts() -> &'static [&'static [u8]] { paasta_brand::fonts(FONTS) }");
  out.lib=one(out.lib,"families: (appearance::UI_FONTS[0].family, appearance::CODE_FONTS[0].family)","families: (paasta_brand::initial_family(appearance::UI_FONTS[0].family), appearance::CODE_FONTS[0].family)");
  out.appearance=one(src.appearance,"pub use opencode_feature_settings::{CODE_FONTS, ReduceMotion, UI_FONTS, families, font_index};",
    "pub use opencode_feature_settings::{CODE_FONTS, ReduceMotion, UI_FONTS, font_index};\npub(crate) use crate::paasta_brand::families;");
  out.language=one(src.language,'    tx.invalidate_memos_by_prefix("");',
    '    if crate::paasta_brand::enabled() {\n        let (sans, mono) = crate::paasta_brand::families(&s.settings);\n        tx.set_font_families(sans, mono);\n    }\n    tx.invalidate_memos_by_prefix("");');
  out.splash=one(src.splash,"fn should_show(s: &App) -> bool {","fn should_show(s: &App) -> bool {\n    if crate::paasta_brand::splash_fixture() { return true; }");
  out.splash=one(out.splash,"fn should_reveal_immediately(s: &App) -> bool {","fn should_reveal_immediately(s: &App) -> bool {\n    if crate::paasta_brand::splash_fixture() { return false; }");
  out.splash=one(out.splash,"canvas(wordmark_shape(stroke, progress))",
    "canvas(if crate::paasta_brand::enabled() { crate::paasta_brand::shape(p.text, progress) } else { wordmark_shape(stroke, progress) })");
  out.home=one(src.home,'text(if local { t!("rune.home.noServer.title") } else { t!("rune.home.noServer.remoteTitle") })',
    'text(if crate::paasta_brand::enabled() { crate::paasta_brand::disconnected_title() } else if local { t!("rune.home.noServer.title") } else { t!("rune.home.noServer.remoteTitle") })');
  out.home=one(out.home,'text(if local { t!("rune.home.noServer.description").to_owned() } else { t!("rune.home.noServer.remoteDescription", address = addr) })',
    'text(if crate::paasta_brand::enabled() { crate::paasta_brand::disconnected_description(addr, local) } else if local { t!("rune.home.noServer.description").to_owned() } else { t!("rune.home.noServer.remoteDescription", address = addr) })');
  out.home=one(out.home,'let desc = if forced { t!("rune.home.noServers.forcedDescription") } else { t!("rune.home.noServers.description") };',
    'let desc = if crate::paasta_brand::enabled() { crate::paasta_brand::welcome_description(forced) } else if forced { t!("rune.home.noServers.forcedDescription") } else { t!("rune.home.noServers.description") };');
  out.home=one(out.home,'text(t!("rune.home.noServers.title")).font(H2)',
    'text(if crate::paasta_brand::enabled() { crate::paasta_brand::welcome_title() } else { t!("rune.home.noServers.title") }).font(H2)');
  out.draft=one(src.draft,".child(crate::egg::view::wordmark(s, p, width, above_h.map(|a| 48.0 + a), p.dark))",
    ".child(if crate::paasta_brand::enabled() { crate::paasta_brand::mark_row(p, (width - 48.0).clamp(120.0, 320.0), above_h.map(|a| 48.0 + a).unwrap_or(0.0)) } else { crate::egg::view::wordmark(s, p, width, above_h.map(|a| 48.0 + a), p.dark) })");
  out.connect=one(src.connect,"fn brand_wordmark(p: &Pal) -> El {",
    "fn brand_wordmark(p: &Pal) -> El {\n    if crate::paasta_brand::enabled() { return crate::paasta_brand::mark_row(p, 160.0, 0.0).mb(16.0); }");
  return out;
}
const fontSha="4e3fa217d38fdafc1fea4414ceb58ca5e662cf0ab5fa735a8c8c20e8b42cad92";
const licenseSha="e6f4ce7b6c830d5a25a4f8ac777c267cd7d3c180bc2a7150ca57cbb9b280c4b7";
async function bytes(url,expected){
  const data=await readFile(new URL(url,import.meta.url));
  if(createHash("sha256").update(data).digest("hex")!==expected)throw Error("Vendored asset hash mismatch.");
  return data;
}
export async function applyPaastaBrand(checkout){
  if(typeof checkout!=="string"||!isAbsolute(checkout))throw Error("Absolute product checkout required.");
  const root=await realpath(checkout);
  if(!/^paasta-rune-branded-[a-zA-Z0-9-]+$/.test(basename(root)))throw Error("Refusing non-branded isolated checkout.");
  const app=join(root,"packages","desktop","apps","desktop");
  const input={};
  for(const [key,rel] of Object.entries(paths)){
    const path=join(app,rel);const stat=await lstat(path);
    if(await realpath(path)!==path||!stat.isFile()||stat.isSymbolicLink())throw Error("Unexpected candidate source path.");
    input[key]=await readFile(path,"utf8");
  }
  if(input.cargo.includes("paasta-native-brand"))throw Error("Branding seam already exists in this checkout.");
  const result=portPaastaBrand(input);
  const font=await bytes("../../web/fonts/Vazirmatn.woff2",fontSha),license=await bytes("../../licenses/Vazirmatn-OFL.txt",licenseSha);
  for(const [file,data] of [["src/paasta_brand.rs",await readFile(new URL("paasta-brand.rs",import.meta.url))],
      ["assets/fonts/Paasta-Vazirmatn.woff2",font],["assets/fonts/Vazirmatn-OFL.txt",license]]){
    const path=join(app,file);
    if(await realpath(resolve(path,".."))!==resolve(path,".."))throw Error("Unexpected asset directory.");
    await writeFile(path,data,{flag:"wx"});
  }
  for(const [key,text] of Object.entries(result))await writeFile(join(app,paths[key]),text);
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const [checkout,...rest]=process.argv.slice(2);
  if(!checkout||rest.length)throw Error("usage: node apply-paasta-brand.mjs <dedicated absolute branded checkout>");
  await applyPaastaBrand(checkout);
  console.log("Applied opt-in native PaastaCode branding, retaining the upstream shell.");
}
