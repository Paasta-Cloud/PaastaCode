import {lstat,readFile,realpath,writeFile} from "node:fs/promises";
import {basename,isAbsolute,join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
const paths={worker:"paasta_panel_stdio.rs",control:"paasta_panel.rs",regions:"shell/view/regions.rs"};
function one(source,anchor,replacement){
 const lf=source.replace(/\r\n/g,"\n");
 if(lf.split(anchor).length!==2)throw Error("Paasta subscription proof anchor mismatch: "+anchor.slice(0,100));
 const output=lf.replace(anchor,replacement);
 return source.includes("\r\n")?output.replace(/\n/g,"\r\n"):output;
}
const workerProof=String.raw`
fn activation_offer_ms(value: &serde_json::Value, action: Action, status: &str) -> Option<u64> {
    if status != "subscription-enable-required" ||
        !matches!(action, Action::Poll | Action::ActivationStatus) { return None; }
    let offer = value["subscriptionOffer"].as_object()?;
    if offer.len() != 3 || offer.get("eligible")?.as_bool() != Some(true)
        || offer.get("sameAccountVerified")?.as_bool() != Some(true) { return None; }
    let expires = offer.get("expiresAtMs")?.as_u64()?;
    (expires <= 9_007_199_254_740_991).then_some(expires)
}

`;
const controlBits=String.raw`
const OFFER_MAX_MS: u64 = 45_000;
fn fresh_offer_duration(expires_ms: Option<u64>, now_ms: u64) -> Option<Duration> {
    let remaining = expires_ms?.checked_sub(now_ms)?;
    (1..=OFFER_MAX_MS).contains(&remaining).then_some(Duration::from_millis(remaining))
}
fn deadline_from_proof(expires_ms: Option<u64>, now: Instant) -> Option<Instant> {
    let elapsed = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).ok()?;
    let now_ms = u64::try_from(elapsed.as_millis()).ok()?;
    now.checked_add(fresh_offer_duration(expires_ms,now_ms)?)
}
fn activation_button_allowed(phase: u8, attempted: bool, until: Option<Instant>, now: Instant) -> bool {
    phase == 4 && !attempted && until.is_some_and(|expiry| expiry > now)
}

`;
export function transformPaastaNativeSubscriptionOffer(src){
 const out={...src};
 out.worker=one(src.worker,"    EnableSubscription,\n    RefreshAccount,","    EnableSubscription,\n    ActivationStatus,\n    RefreshAccount,");
 out.worker=one(out.worker,'            Self::EnableSubscription => "enable-subscription",',
  '            Self::EnableSubscription => "enable-subscription",\n            Self::ActivationStatus => "activation-status",');
 out.worker=one(out.worker,"pub(crate) struct Reply {",workerProof+"pub(crate) struct Reply {");
 out.worker=one(out.worker,"    pub usage: Option<Usage>,","    pub usage: Option<Usage>,\n    pub activation_offer_expires_ms: Option<u64>,");
 out.worker=one(out.worker,"            status: status.into(),","            status: status.into(),\n            activation_offer_expires_ms: activation_offer_ms(&value,action,status),");
 out.control=one(src.control,"    login_by: Option<Instant>,","    login_by: Option<Instant>,\n    offer_until: Option<Instant>,\n    enable_attempted: bool,\n    enable_ack_awaited: bool,");
 out.control=one(out.control,"            poll_at: None, reply_by: None, login_by: None,",
  "            poll_at: None, reply_by: None, login_by: None, offer_until: None,\n            enable_attempted:false, enable_ack_awaited:false,");
 out.control=one(out.control,"pub(crate) fn controls(s: &App) -> u8 {",controlBits+"pub(crate) fn controls(s: &App) -> u8 {");
 out.control=one(out.control,
  "        if !p.pipe.ready() || p.reply_by.is_some() || p.login_by.is_some() { return 0; }\n        match p.phase { 4 => 3, 2 | 5 => 1, _ => 0 }",
  "        if !p.pipe.ready() || p.reply_by.is_some() || p.login_by.is_some() || p.enable_ack_awaited { return 0; }\n        let refresh = matches!(p.phase, 2 | 4 | 5 | 7 | 8) as u8;\n        let enable = activation_button_allowed(p.phase,p.enable_attempted,p.offer_until,Instant::now()) as u8;\n        refresh | (enable << 1)");
 out.control=one(out.control,"    if controls(s) & 1 == 0 { return; }\n    if let Some(p) = s.kernel.slots.try_get_mut(&PANEL).and_then(Option::as_mut) {\n        if send(p, Action::RefreshAccount, Instant::now()) {",
  "    if regions::paasta_page(s) != regions::PaastaPage::Usage || controls(s) & 1 == 0 { return; }\n    if let Some(p) = s.kernel.slots.try_get_mut(&PANEL).and_then(Option::as_mut) {\n        p.offer_until = None;\n        if send(p, Action::ActivationStatus, Instant::now()) {");
 out.control=one(out.control,"        if send(p, Action::EnableSubscription, Instant::now()) {\n            p.phase = 6;",
  "        let now = Instant::now();\n        if !activation_button_allowed(p.phase,p.enable_attempted,p.offer_until,now) { return; }\n        p.offer_until = None;\n        if send(p, Action::EnableSubscription, now) {\n            p.enable_attempted = true;\n            p.enable_ack_awaited = true;\n            p.phase = 6;");
 out.control=one(out.control,"    if p.controller && p.login_by.is_none() && send(p, Action::StartAuthentication, now) {\n        p.phase = 1;",
  "    if p.controller && p.login_by.is_none() && send(p, Action::StartAuthentication, now) {\n        p.offer_until = None;\n        p.phase = 1;");
 out.control=one(out.control,"                if snapshot.is_some() && p.phase != 4 { p.phase = 2; }",
  "                if snapshot.is_some() && !matches!(p.phase, 4 | 6 | 7 | 8) { p.phase = 2; }");
 out.control=one(out.control,"            Action::RefreshAccount => { footer = Some(None); }",
  "            Action::RefreshAccount => {\n                p.offer_until = None;\n                if matches!(reply.status.as_str(), \"account-changed\" | \"account-not-ready\" | \"closed\") {\n                    footer = Some(None);\n                    p.phase = 3;\n                }\n            }");
 out.control=one(out.control,"                p.phase = if reply.status == \"subscription-enable-required\" { 4 } else { 5 };",
  "                p.offer_until = deadline_from_proof(reply.activation_offer_expires_ms,now);\n                p.phase = if reply.status == \"subscription-enable-required\" { 4 } else { 5 };");
 out.control=one(out.control,'            Action::EnableSubscription if reply.status == "subscription-configured" => {\n                p.phase = 5;\n                send(p, Action::RefreshAccount, now);\n            }\n            Action::EnableSubscription => { p.phase = 4; }',
  String.raw`            Action::ActivationStatus => {
                p.offer_until = None;
                match reply.status.as_str() {
                    "subscription-enable-required" if !p.enable_attempted => {
                        p.offer_until = deadline_from_proof(reply.activation_offer_expires_ms,now);
                        p.phase = 4;
                    }
                    "subscription-configured" => { p.phase = 5; }
                    "account-changed" | "account-not-ready" | "closed" => { footer = Some(None); p.phase = 3; }
                    "subscription-required" if !p.enable_attempted => { p.phase = 4; }
                    _ if p.enable_attempted => { p.phase = 7; }
                    _ => { p.phase = 8; }
                }
            }
            Action::EnableSubscription => {
                p.offer_until = None;
                p.enable_ack_awaited = false;
                p.phase = match reply.status.as_str() {
                    "subscription-configured" => 5,
                    "account-changed" | "closed" => { footer = Some(None); 3 },
                    "subscription-enable-failed" => 8,
                    // Unknown acceptance is never a reason to submit again.
                    _ => 7,
                };
            }`);
 out.control=one(out.control,"    if p.activated && !p.pipe.ready() || p.reply_by.is_some_and(|deadline| deadline <= now) {",
  String.raw`    if p.offer_until.is_some_and(|end| end <= now) {
        p.offer_until = None;
        changed = true;
    }
    // A slow activation does not imply failure. Leave the authenticated display intact, and
    // keep the pipe occupied until the existing response resolves or the launcher closes.
    if p.pipe.ready() && p.enable_ack_awaited && p.reply_by.is_some_and(|deadline| deadline <= now) {
        p.reply_by = None;
        p.phase = 7;
        changed = true;
    }
    if p.activated && !p.pipe.ready() || p.reply_by.is_some_and(|deadline| deadline <= now) {`);
 out.control=one(out.control,"        && matches!(p.phase, 0 | 3);","        && !p.enable_ack_awaited && matches!(p.phase, 0 | 3);");
 out.control=one(out.control,"    for at in [p.reply_by, p.poll_at, p.login_by].into_iter().flatten() {",
  "    for at in [p.reply_by, p.poll_at, p.login_by, p.offer_until].into_iter().flatten() {");
 const english='            (PaastaPage::Usage, 6, false) => "Configuring access to the existing subscription; no purchase or top-up.",';
 out.regions=one(src.regions,english,english+String.raw`
            (PaastaPage::Usage, 7, true) => "نتیجهٔ اتصال هنوز تأیید نشده. درخواست تکرار نمی‌شود؛ اگر دکمه در دسترس است فقط وضعیت را بررسی کنید.",
            (PaastaPage::Usage, 7, false) => "Connection outcome is unverified. It will not be retried; check status if the button is available.",
            (PaastaPage::Usage, 8, true) => "تأیید وضعیت اشتراک کامل نشد. ورود حساب شما حفظ شده است.",
            (PaastaPage::Usage, 8, false) => "Subscription status could not be verified. Your sign-in is unchanged.",`);
 out.regions=one(out.regions,
  '            (PaastaPage::Usage, 4, false) => "Signed in, but subscription access for models is not configured.",',
  '            (PaastaPage::Usage, 4, false) => "Signed in. Connect an existing subscription only after eligibility is verified.",');
 out.regions=one(out.regions,"Refresh account details","Check subscription status");
 out.regions=one(out.regions,"تازه‌سازی اطلاعات حساب","بررسی وضعیت اشتراک");
 out.regions=one(out.regions,"let authentication = (page == PaastaPage::Usage).then(|| {","let authentication = (page == PaastaPage::Usage && matches!(panel_phase, 0 | 1 | 3)).then(|| {");
 return out;
}
export async function adaptPaastaNativeSubscriptionOffer(checkout,{apply=false}={}){
 if(typeof checkout!=="string"||!isAbsolute(checkout))throw Error("Absolute branded checkout required.");
 const root=await realpath(checkout);
 if(!/^paasta-rune-branded-[A-Za-z0-9-]+$/.test(basename(root)))throw Error("Refusing non-branded isolated checkout.");
 const files={},input={};
 for(const [key,rel] of Object.entries(paths)){
   const path=join(root,"packages","desktop","apps","desktop","src",rel);
   const st=await lstat(path);
   if(await realpath(path)!==path||!st.isFile()||st.isSymbolicLink())throw Error("Unexpected native subscription source path.");
   files[key]=path;input[key]=await readFile(path,"utf8");
 }
 const output=transformPaastaNativeSubscriptionOffer(input);
 if(apply)for(const key of Object.keys(files))await writeFile(files[key],output[key]);
 return {ok:true,applied:apply,files:Object.values(paths)};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const [checkout,flag,...rest]=process.argv.slice(2);
 if(!checkout||rest.length||(flag!==undefined&&flag!=="--apply"))throw Error("usage: node apply-paasta-native-subscription-offer.mjs <isolated branded checkout> [--apply]");
 console.log(JSON.stringify(await adaptPaastaNativeSubscriptionOffer(checkout,{apply:flag==="--apply"})));
}
