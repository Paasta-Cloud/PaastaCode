import {lstat,readFile,realpath,writeFile} from "node:fs/promises";
import {basename,isAbsolute,join,resolve} from "node:path";
import {pathToFileURL} from "node:url";

const slotPath="apps/desktop/src/plugin_host/ui/slots.rs";
const shellPath="apps/desktop/src/shell/view/mod.rs";
const marker="pub(crate) fn paasta_primary_home";
const slotAnchor="/// Plugins' "+String.fromCharCode(96)+"new-session.composer.after"+String.fromCharCode(96)+" slot content directly below the draft composer.";
const shellAnchor='    let panel_body = draft_handoff(s, panel_body)\n        .child(if s.settings_open() { settings_region(s, p, settings_sz) } else { match &*s.route {';
const homeArm="            Route::Home if home_needs_panel => home_region(";
const slotAddition=[
  "/// Opt-in local Paasta preview; only the named trusted product slot replaces the stock view.",
  "pub(crate) fn paasta_primary_home(app: &App, p: &Pal) -> Option<El> {",
  '    if !crate::flag("--paasta-product-home") { return None; }',
  '    let plugins = rune::Tracked::untracked(&app.plugins);',
  "    let (index, plugin) = plugins.listed().find(|(_, plugin)| {",
  '        plugin.half.id.as_ref() == "paasta-workspace"',
  "            && matches!(plugin.tier, crate::plugin_host::Tier::Bundled | crate::plugin_host::Tier::Dev)",
  "    })?;",
  "    if !plugin.running() {",
  "        dormant::want_now(app, &plugin.manifest.id);",
  "        return None;",
  "    }",
  "    let render = plugin.half.contribs.borrow().slots.iter().find(|slot|",
  '        slot.spec.at == SlotName::HomeMain && slot.spec.id == "primary"',
  '    )?.f("render").cloned()?;',
  "    render_opt_lazy(",
  '        app, p, index, "slot:home.main:paasta-primary", 0,',
  '        &|| map([("paastaPrimary", Data::Bool(true))]),',
  '    ).map(|body| rune::col().key("paasta-primary-panel").grow(1.0).w_full().h_full().items_center().child(body))',
  "}",
  "",
  "",
].join("\n");
const shellAddition= [
  "    let paasta_home = if !s.settings_open() && matches!(*s.route, Route::Home) {",
  "        crate::plugin_host::ui::slots::paasta_primary_home(s, p)",
  "    } else { None };",
  "",
].join("\n");
const newArm="            Route::Home if paasta_home.is_some() => paasta_home.unwrap_or_else(|| home::connection(s, p)),\n";

function once(source,anchor,replacement){
  const lf=source.replace(/\r\n/g,"\n");
  if(lf.split(anchor).length!==2)throw new Error("Pinned source anchor mismatch.");
  const output=lf.replace(anchor,replacement);
  return source.includes("\r\n")?output.replace(/\n/g,"\r\n"):output;
}

export function portPaastaPrimaryHome({slots,shell}){
  if(slots.includes(marker)||shell.includes("let paasta_home ="))throw Error("Paasta Home seam already exists in candidate.");
  return {
    slots:once(slots,slotAnchor,slotAddition+slotAnchor),
    shell:once(once(shell,shellAnchor,shellAddition+shellAnchor),homeArm,newArm+homeArm),
  };
}
async function target(root,name){
  const nominal=join(root,name);
  const real=await realpath(nominal),stat=await lstat(nominal);
  if(real!==nominal||!stat.isFile()||stat.isSymbolicLink())throw Error("Unexpected candidate source path.");
  return {path:real,content:await readFile(real,"utf8")};
}

export async function applyPaastaPrimaryHome(sourceRoot){
  if(typeof sourceRoot!=="string"||!isAbsolute(sourceRoot))throw Error("Supply dedicated absolute source checkout.");
  const root=await realpath(sourceRoot);
  if(!/^paasta-rune-product-[a-zA-Z0-9-]+$/.test(basename(root)))throw Error("Refusing non-product isolated candidate checkout.");
  const [slots,shell]=await Promise.all([target(root,slotPath),target(root,shellPath)]);
  const result=portPaastaPrimaryHome({slots:slots.content,shell:shell.content});
  await writeFile(slots.path,result.slots);
  await writeFile(shell.path,result.shell);
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const [source,...extra]=process.argv.slice(2);
  if(!source||extra.length)throw Error("usage: node apply-paasta-primary-home.mjs <dedicated product candidate desktop source>");
  await applyPaastaPrimaryHome(source);
  console.log("Applied opt-in primary Home seam to dedicated candidate checkout.");
}
