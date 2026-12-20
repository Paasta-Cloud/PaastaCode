import {lstat,readFile,realpath,writeFile} from "node:fs/promises";
import {basename,isAbsolute,join,resolve} from "node:path";
import {pathToFileURL} from "node:url";

const paths={
  brand:"paasta_brand.rs",
  menu:"shell/menus/app_menu.rs",
  settings:"shell/view/settings_window.rs",
  connect:"workspace/servers/connect_screen/view.rs",
};
function one(source,anchor,replacement){
  const lf=source.replace(/\r\n/g,"\n");
  if(lf.split(anchor).length!==2)throw Error("Pinned Rune UI anchor mismatch: "+anchor.slice(0,100));
  const result=lf.replace(anchor,replacement);
  return source.includes("\r\n")?result.replace(/\n/g,"\r\n"):result;
}

const recovery = `
pub(crate) fn connection_engineering() -> bool {
    crate::flag("--paasta-connection-diagnostics")
}

pub(crate) fn connection_title(has_service: bool) -> &'static str {
    match (fa(), has_service) {
        (true, true) => "دسترسی به سرویس پاستاکد تأیید نشد",
        (true, false) => "پاستاکد هنوز متصل نیست",
        (false, true) => "PaastaCode service access was not verified",
        (false, false) => "PaastaCode is not connected yet",
    }
}

pub(crate) fn connection_summary(has_service: bool) -> &'static str {
    match (fa(), has_service) {
        (true, true) => "سرویس فعلی دسترسی این پنجره را نپذیرفت. حساب پاستا و وضعیت سرویس را بررسی کنید.",
        (true, false) => "اتصال به سرویس پاستا در این پنجره آماده نیست. پس از برقراری اتصال، پروژه‌ها و گفتگوها در دسترس خواهند بود.",
        (false, true) => "The current service rejected this window’s access. Check the Paasta account and service status.",
        (false, false) => "This window does not have a service connection. Projects and conversations will be available once a connection is established.",
    }
}

pub(crate) fn connection_unreachable(local: bool) -> &'static str {
    match (fa(), local) {
        (true, true) => "سرویس محلی پاستاکد پاسخ نداد. وضعیت سرویس را بررسی کنید و دوباره تلاش کنید.",
        (true, false) => "سرویس تنظیم‌شده پاسخ نداد. وضعیت اتصال را بررسی کنید.",
        (false, true) => "The local PaastaCode service did not respond. Check the service and try again.",
        (false, false) => "The configured service did not respond. Check the connection.",
    }
}
pub(crate) fn connection_failed_label() -> &'static str {
    if fa() { "اتصال کامل نشد. اطلاعات فنی را در گزارش برنامه بررسی کنید." }
    else { "The connection did not complete. See application diagnostics for technical details." }
}
`;
const view=`
fn paasta_connection_view(p: &Pal, has_service: bool, failed: bool) -> El {
    use crate::paasta_brand as brand;
    let title = brand::connection_title(has_service);
    let status = col().w_full().items_center().gap(10.0)
        .child(text(title).role("heading").level(1).font(TextStyle::new(22.0, 530.0).lh(30.0)).color(p.text).align(Align::Center).wrap())
        .child(text(brand::connection_summary(has_service)).font(TextStyle::new(14.0, 440.0).lh(23.0)).color(p.muted).align(Align::Center).wrap());
    let card = if failed {
        status.child(text(brand::connection_failed_label()).role("alert")
            .font(TextStyle::new(13.0, 440.0).lh(20.0)).color(p.danger).align(Align::Center).wrap())
    } else { status };
    col().key("paasta-connect-primary").role("main").label(title)
        .w_full().h_full().min_h(0.0).fill(p.bg_base).scroll(rune::ScrollSpec { stick_bottom: false })
        .items_center().justify_center().pt(48.0).pb(32.0).px(24.0)
        .child(col().w_full().max_w(420.0).gap(16.0).child(brand_wordmark(p)).child(card))
}

`;

export function transformPaastaProductUi(src){
  const out={...src};
  const key='opencode_i18n::t!("desktop.menu.app")';
  const base='    menus.fold(Menu::new('+key+').standard(W).remembers_focus().group('+key+'), |menu, (m, title, sub)| {';
  out.menu=one(src.menu,base,'    let product = if crate::paasta_brand::enabled() { "PaastaCode" } else { '+key+' };\n    menus.fold(Menu::new(product).standard(W).remembers_focus().group(product), |menu, (m, title, sub)| {');
  out.settings=one(src.settings,'    [t!("sidebar.settings"), " \\u{00b7} OpenCode"].concat()',
    '    let product = if crate::paasta_brand::enabled() { "PaastaCode" } else { "OpenCode" };\n    [t!("sidebar.settings"), " \\u{00b7} ", product].concat()');
  out.brand=one(src.brand,'pub(crate) fn disconnected_description(address: &str, local: bool) -> String {',
    'pub(crate) fn disconnected_description(address: &str, local: bool) -> String {\n    if !connection_engineering() {\n        return connection_unreachable(local).to_owned();\n    }');
  out.brand+=recovery;
  const anchor='/// Renders the full-window `ConnectServerScreen`';
  out.connect=one(src.connect,anchor,view+anchor);
  out.connect=one(out.connect,'    let v = machine::view(state);\n    let k = &kit(p);',
    '    let v = machine::view(state);\n    if crate::paasta_brand::enabled() && !crate::paasta_brand::connection_engineering() {\n        let has_service = !super::super::registry::list(s).is_empty();\n        return paasta_connection_view(p, has_service, v.error.is_some());\n    }\n    let k = &kit(p);');
  out.connect=one(out.connect,'        if state.method == Method::Link {\n            // `packages/app/src/servers/connect/screen.css:106`',
    '        if state.method == Method::Link && !crate::paasta_brand::enabled() {\n            // `packages/app/src/servers/connect/screen.css:106`');
  return out;
}

export async function adaptPaastaProductUi(checkout,{apply=false}={}){
  if(typeof checkout!=="string"||!isAbsolute(checkout))throw Error("Absolute branded checkout required.");
  const root=await realpath(checkout);
  if(!/^paasta-rune-branded-[A-Za-z0-9-]+$/.test(basename(root)))throw Error("Refusing non-branded isolated checkout.");
  const input={};
  const location={};
  for(const [key,rel] of Object.entries(paths)){
    const path=join(root,"packages","desktop","apps","desktop","src",rel);
    const st=await lstat(path);
    if(await realpath(path)!==path||!st.isFile()||st.isSymbolicLink())throw Error("Unexpected candidate source path.");
    location[key]=path;
    input[key]=await readFile(path,"utf8");
  }
  const output=transformPaastaProductUi(input);
  if(apply)for(const key of Object.keys(location))await writeFile(location[key],output[key]);
  return {ok:true,applied:apply,files:Object.values(paths)};
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
  const [checkout,flag,...rest]=process.argv.slice(2);
  if(!checkout||rest.length||(flag!==undefined&&flag!=="--apply"))throw Error("usage: node apply-paasta-product-ui.mjs <isolated stage> [--apply]");
  console.log(JSON.stringify(await adaptPaastaProductUi(checkout,{apply:flag==="--apply"})));
}
