import {lstat,readFile,realpath,writeFile} from "node:fs/promises";
import {basename,isAbsolute,join,resolve} from "node:path";
import {pathToFileURL} from "node:url";

const paths={sidebar:"shell/view/sidebar.rs",regions:"shell/view/regions.rs",kernel:"kernel.rs"};
function one(source,anchor,replacement){
  const lf=source.replace(/\r\n/g,"\n");
  if(lf.split(anchor).length!==2)throw Error("Paasta account footer anchor mismatch: "+anchor.slice(0,100));
  const output=lf.replace(anchor,replacement);
  return source.includes("\r\n")?output.replace(/\n/g,"\r\n"):output;
}

const footer=String.raw`
// Only authenticated native controller code may publish an already verified display projection.
// Raw account responses, credentials, URL avatars and payment actions never enter this view.
pub(crate) struct PaastaSidebarAccount {
    name: String,
    wallet_toman: Option<u64>,
}
impl PaastaSidebarAccount {
    #[allow(dead_code)]
    pub(crate) fn from_verified_display(name: &str, wallet_toman: Option<u64>) -> Option<Self> {
        let cleaned: String = name.chars().take(128).filter(|c| {
            !c.is_control() && !matches!(*c, '\u{061c}' | '\u{200e}' | '\u{200f}' | '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
        }).collect();
        let name: String = cleaned.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(60).collect();
        if name.is_empty() { return None; }
        Some(Self { name, wallet_toman })
    }

    fn initials(&self) -> String {
        self.name.split_whitespace().take(2)
            .filter_map(|word| word.chars().find(|c| c.is_alphanumeric()))
            .map(|c| c.to_ascii_uppercase()).collect()
    }
}
pub(crate) static PAASTA_SIDEBAR_ACCOUNT: opencode_kernel::Slot<Option<PaastaSidebarAccount>> = opencode_kernel::Slot::new();

// Clear with None on sign-out or observed account/window scope change before any new snapshot.
#[allow(dead_code)]
pub(crate) fn set_paasta_sidebar_account_snapshot(s: &mut App, account: Option<PaastaSidebarAccount>) {
    if let Some(slot) = s.kernel.slots.try_get_mut(&PAASTA_SIDEBAR_ACCOUNT) {
        *slot = account;
    }
}
fn paasta_account_snapshot(s: &App) -> Option<&PaastaSidebarAccount> {
    s.kernel.slots.try_get(&PAASTA_SIDEBAR_ACCOUNT).and_then(Option::as_ref)
}
fn paasta_wallet_amount(toman: u64) -> String {
    let digits = toman.to_string();
    let mut formatted = String::new();
    for (i, c) in digits.chars().enumerate() {
        if i != 0 && (digits.len()-i) % 3 == 0 { formatted.push(','); }
        formatted.push(c);
    }
    formatted
}
fn paasta_footer_login(s: &mut App, tx: &mut Tx) {
    use crate::view::regions as paasta;
    if !crate::paasta_brand::enabled() || paasta_account_snapshot(s).is_some() || !paasta::paasta_usage_auth_ready(s) {
        return;
    }
    paasta::open_paasta_page(s, tx, paasta::PaastaPage::Usage);
    // One explicit click; same account controller and scoped action as the Usage page.
    paasta::start_usage_authentication(s, tx);
}
fn paasta_account_footer(s: &App, p: &Pal) -> El {
    let fa = opencode_i18n::locale().id() == "fa";
    let align = if fa { Align::End } else { Align::Start };
    let frame = col().key("paasta-account-footer").w_full().min_w(0.0).mt(7.0)
        .padding(6.0).radius(9.0);
    if let Some(account) = paasta_account_snapshot(s) {
        let initials = account.initials();
        let initials = if initials.is_empty() { "·".to_owned() } else { initials };
        let balance = match (fa, account.wallet_toman) {
            (true, Some(v)) => format!("کیف پول: {} تومان", paasta_wallet_amount(v)),
            (false, Some(v)) => format!("Wallet: {} toman", paasta_wallet_amount(v)),
            (true, None) => "موجودی در دسترس نیست".to_owned(),
            (false, None) => "Wallet balance unavailable".to_owned(),
        };
        return frame.child(row().w_full().min_w(0.0).gap(8.0).center_y()
            .child(row().key("paasta-avatar").size(30.0,30.0).radius(15.0).fill(p.bg_base).center()
                .child(text(initials).font(TextStyle::new(13.0,560.0)).color(p.text)))
            .child(col().grow(1.0).min_w(0.0).gap(2.0)
                .child(text(account.name.clone()).key("paasta-account-name").font(TextStyle::new(13.0,550.0)).color(p.text).w_full().wrap().wrap_anywhere().align(align))
                .child(text(balance).key("paasta-wallet-balance").font(TextStyle::new(12.0,430.0)).color(p.muted).w_full().wrap().wrap_anywhere().align(align))));
    }
    let label = if fa { "ورود با پاستا" } else { "Sign in with Paasta" };
    let ready = crate::view::regions::paasta_usage_auth_ready(s);
    frame.child(opencode_ui::widgets::button(label, rune_kit::ButtonVariant::Neutral)
        .disabled(!ready).on_press(paasta_footer_login)
        .build(&crate::palette::kit(p)).key("paasta-account-sign-in").w_full())
}

`;
export function transformPaastaAccountFooter(src){
 const out={...src};
 const anchor="        .children(crate::plugin_host::sidebar_items(s, p))\n}";
 out.sidebar=one(src.sidebar,anchor,"        .children(crate::plugin_host::sidebar_items(s, p))\n        .children(crate::paasta_brand::enabled().then(|| paasta_account_footer(s, p)))\n}");
 out.sidebar=one(out.sidebar,"/// Native sidebar header row (macOS/Linux side tabs)",footer+"/// Native sidebar header row (macOS/Linux side tabs)");
 out.regions=one(src.regions,"fn start_usage_authentication(s: &mut App, tx: &mut Tx) {",`pub(crate) fn paasta_usage_auth_ready(s: &App) -> bool {
    crate::paasta_brand::enabled()
        && s.kernel.slots.try_get(&PAASTA_USAGE_CONTROLLER).is_some_and(Option::is_some)
}
pub(crate) fn start_usage_authentication(s: &mut App, tx: &mut Tx) {`);
 out.regions=one(out.regions,
  "let auth_ready = page == PaastaPage::Usage && s.kernel.slots.get(&PAASTA_USAGE_CONTROLLER).is_some();",
  "let auth_ready = page == PaastaPage::Usage && paasta_usage_auth_ready(s);");
 const registration="        crate::shell::view::regions::PAASTA_USAGE_CONTROLLER,";
 out.kernel=one(src.kernel,registration,registration+"\n        crate::shell::view::sidebar::PAASTA_SIDEBAR_ACCOUNT,");
 return out;
}

export async function adaptPaastaAccountFooter(checkout,{apply=false}={}){
 if(typeof checkout!=="string"||!isAbsolute(checkout))throw Error("Absolute branded checkout required.");
 const root=await realpath(checkout);
 if(!/^paasta-rune-branded-[A-Za-z0-9-]+$/.test(basename(root)))throw Error("Refusing non-branded isolated checkout.");
 const files={}, input={};
 for(const [key,rel] of Object.entries(paths)){
   const path=join(root,"packages","desktop","apps","desktop","src",rel);
   const st=await lstat(path);
   if(await realpath(path)!==path||!st.isFile()||st.isSymbolicLink())throw Error("Unexpected native footer source path.");
   files[key]=path; input[key]=await readFile(path,"utf8");
 }
 const output=transformPaastaAccountFooter(input);
 if(apply)for(const key of Object.keys(files))await writeFile(files[key],output[key]);
 return {ok:true,applied:apply,files:Object.values(paths)};
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const [checkout,flag,...rest]=process.argv.slice(2);
 if(!checkout||rest.length||(flag!==undefined&&flag!=="--apply"))throw Error("usage: node apply-paasta-native-account-footer.mjs <isolated branded checkout> [--apply]");
 console.log(JSON.stringify(await adaptPaastaAccountFooter(checkout,{apply:flag==="--apply"})));
}
