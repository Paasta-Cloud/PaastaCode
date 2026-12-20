import {createHash} from "node:crypto";
import {lstat,readFile,realpath,writeFile} from "node:fs/promises";
import {basename,isAbsolute,join,resolve} from "node:path";
import {pathToFileURL} from "node:url";

const png="a0b758112fadd28feafff66a80112d6343c51b4fd19b56ceba9ff3e4858e2513";
const ico="0504131ef6cb869f17d5bde43d888d24de6b56822bfe650c34b66f4439b52c08";
function one(source,anchor,replacement){
  const lf=source.replace(/\r\n/g,"\n");
  if(lf.split(anchor).length!==2)throw new Error("Pinned Rune icon anchor mismatch: "+anchor.slice(0,90));
  const result=lf.replace(anchor,replacement);
  return source.includes("\r\n")?result.replace(/\n/g,"\r\n"):result;
}

const logoHelpers=[
  "fn logo() -> Option<&'static rune::Pixels> {",
  '    #[cfg(all(feature = "paasta-native-brand", not(target_arch = "wasm32")))]',
  "    {",
  "        static LOGO: std::sync::OnceLock<Option<rune::Pixels>> = std::sync::OnceLock::new();",
  "        return LOGO.get_or_init(|| {",
  '            let image = rune::image::png_rgba8(include_bytes!("../assets/paasta-brand/icon.png")).ok()?;',
  "            let (w, h) = image.dimensions();",
  "            Some(rune::Pixels::from_rgba(w, h, image.into_raw()))",
  "        }).as_ref();",
  "    }",
  '    #[cfg(not(all(feature = "paasta-native-brand", not(target_arch = "wasm32"))))]',
  "    None",
  "}",
  "",
  "fn logo_view(size: f32) -> Option<El> {",
  '    logo().map(|pixels| rune::el().key("paasta-product-icon").role("img").label("PaastaCode").size(size,size).pixels(pixels))',
  "}",
  "",
  "pub(crate) fn splash_mark(color: Color, progress: f32, width: f32, height: f32) -> El {",
  "    let icon_size = height.min(48.0).max(16.0);",
  "    let text_width = (width - icon_size - 16.0).max(64.0).min(260.0);",
  '    row().key("paasta-splash-brand").size(width, height).gap(16.0).center_y().justify_center()',
  "        .children(logo_view(icon_size))",
  '        .child(canvas(shape(color, progress)).key("paasta-splash-wordmark").size(text_width, text_width * 42.0 / 234.0))',
  "}",
  "",
].join("\n");

export function portPaastaBrandIcon(src){
  const out={...src};
  out.cargo=one(src.cargo,'paasta-native-brand = ["rune/woff2"]','paasta-native-brand = ["rune/woff2", "rune/png"]');
  out.build=one(src.build,'    let icon = dir.join(if env("OPENCODE_RUNE_BUILD_CHANNEL").as_deref() == Some("stable") { "assets/icon-prod/icon.ico" } else { "assets/icon-dev/icon.ico" });',
    '    println!("cargo:rerun-if-changed=assets/paasta-brand/icon.ico");\n    let icon = dir.join(if env("CARGO_FEATURE_PAASTA_NATIVE_BRAND").is_some() { "assets/paasta-brand/icon.ico" } else if env("OPENCODE_RUNE_BUILD_CHANNEL").as_deref() == Some("stable") { "assets/icon-prod/icon.ico" } else { "assets/icon-dev/icon.ico" });');
  out.brand=one(src.brand,"pub(crate) fn mark_row(p: &Pal, width: f32, top: f32) -> El {",logoHelpers+"\n"+"pub(crate) fn mark_row(p: &Pal, width: f32, top: f32) -> El {");
  out.brand=one(out.brand,'    row().key("paasta-native-wordmark-row").w_full().pt(top).justify_center().child(',
    '    row().key("paasta-native-wordmark-row").w_full().pt(top).justify_center().center_y().gap(10.0).children(logo_view(24.0)).child(');
  out.menu=one(src.menu,'.label_static(opencode_i18n::t!("desktop.menu.ariaLabel"))','.label_static(if crate::paasta_brand::enabled() { crate::paasta_brand::menu_label() } else { opencode_i18n::t!("desktop.menu.ariaLabel") })');
  out.brand += "\n"+"pub(crate) fn menu_label() -> &"+String.fromCharCode(39)+"static str {"
    +' if fa() { "منوی پاستاکد" } else { "PaastaCode menu" } }'+"\n";
  out.splash=one(src.splash,'                canvas(if crate::paasta_brand::enabled() { crate::paasta_brand::shape(p.text, progress) } else { wordmark_shape(stroke, progress) })',
    '                (if crate::paasta_brand::enabled() {\n                    crate::paasta_brand::splash_mark(p.text, progress, mark_w, mark_h)\n                } else { canvas(wordmark_shape(stroke, progress)) })');
  return out;
}
async function verified(file,sha){
  const data=await readFile(new URL(file,import.meta.url));
  if(createHash("sha256").update(data).digest("hex")!==sha)throw Error("PaastaCode product icon digest mismatch.");
  return data;
}
export async function applyPaastaBrandIcon(checkout){
  if(typeof checkout!=="string"||!isAbsolute(checkout))throw Error("Absolute branded checkout required.");
  const root=await realpath(checkout);
  if(!/^paasta-rune-branded-[a-zA-Z0-9-]+$/.test(basename(root)))throw Error("Refusing non-branded isolated checkout.");
  const app=join(root,"packages","desktop","apps","desktop");
  const files={cargo:"Cargo.toml",build:"build.rs",brand:"src/paasta_brand.rs",splash:"src/shell/view/splash.rs",menu:"src/shell/menus/app_menu.rs"};
  const input={};
  for(const [key,rel] of Object.entries(files)){
    const path=join(app,rel);const stat=await lstat(path);
    if(await realpath(path)!==path||!stat.isFile()||stat.isSymbolicLink())throw Error("Unexpected candidate source path.");
    input[key]=await readFile(path,"utf8");
  }
  const output=portPaastaBrandIcon(input);
  const iconDir=join(app,"assets","paasta-brand");
  const assets=join(app,"assets");
  if(await realpath(assets)!==assets)throw Error("Unexpected candidate assets folder.");
  const {mkdir}=await import("node:fs/promises");
  await mkdir(iconDir);
  await writeFile(join(iconDir,"icon.png"),await verified("../../desktop/icon.png",png),{flag:"wx"});
  await writeFile(join(iconDir,"icon.ico"),await verified("../../desktop/icon.ico",ico),{flag:"wx"});
  for(const [key,content] of Object.entries(output))await writeFile(join(app,files[key]),content);
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const [checkout,...rest]=process.argv.slice(2);
  if(!checkout||rest.length)throw Error("usage: node apply-paasta-brand-icon.mjs <dedicated absolute branded checkout>");
  await applyPaastaBrandIcon(checkout);
  console.log("Bundled verified original PaastaCode PNG and Windows ICO in the isolated branded source.");
}
