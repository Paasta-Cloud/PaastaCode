import {lstat,readFile,realpath,writeFile} from "node:fs/promises";
import {basename,isAbsolute,join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
const paths={control:"paasta_panel.rs",regions:"shell/view/regions.rs",settings:"dialogs/settings/mod.rs"};
function one(source,anchor,replacement){
 const lf=source.replace(/\r\n/g,"\n");
 if(lf.split(anchor).length!==2)throw Error("Paasta configured usage anchor mismatch: "+anchor.slice(0,100));
 const output=lf.replace(anchor,replacement);
 return source.includes("\r\n")?output.replace(/\n/g,"\r\n"):output;
}
export function transformPaastaNativeConfiguredUsage(src){
 const out={...src};
 const helper=String.raw`
// A positive, sequence-bound broker reply permits a single read-only quota refresh. It
// does not depend on profile/wallet fields or imply model dispatch is enabled.
const SUBSCRIPTION_CONNECTED: u8 = 9;
fn configured_usage_once(p: &mut State, now: Instant) {
    p.phase = SUBSCRIPTION_CONNECTED;
    send(p, Action::RefreshUsage, now);
}

`;
 out.control=one(src.control,"const OFFER_MAX_MS: u64 = 45_000;",helper+"const OFFER_MAX_MS: u64 = 45_000;");
 out.control=one(out.control,"matches!(p.phase, 2 | 4 | 5 | 7 | 8)","matches!(p.phase, 2 | 4 | 5 | 7 | 8 | SUBSCRIPTION_CONNECTED)");
 out.control=one(out.control,"!matches!(p.phase, 4 | 6 | 7 | 8)","!matches!(p.phase, 4 | 6 | 7 | 8 | SUBSCRIPTION_CONNECTED)");
 out.control=one(out.control,'                    "subscription-configured" => { p.phase = 5; }',
  '                    "subscription-configured" => { configured_usage_once(p, now); }');
 const ack=String.raw`            Action::EnableSubscription => {
                p.offer_until = None;
                p.enable_ack_awaited = false;
                p.phase = match reply.status.as_str() {
                    "subscription-configured" => 5,
                    "account-changed" | "closed" => { footer = Some(None); 3 },
                    "subscription-enable-failed" => 8,
                    // Unknown acceptance is never a reason to submit again.
                    _ => 7,
                };
            }`;
 out.control=one(out.control,ack,String.raw`            Action::EnableSubscription => {
                p.offer_until = None;
                let handed_off = p.enable_attempted && p.enable_ack_awaited;
                p.enable_ack_awaited = false;
                match reply.status.as_str() {
                    "subscription-configured" if handed_off => { configured_usage_once(p, now); }
                    "account-changed" | "closed" => { footer = Some(None); p.phase = 3; }
                    "subscription-enable-failed" => { p.phase = 8; }
                    // Unknown acceptance is never a reason to submit again or read quota.
                    _ => { p.phase = 7; }
                }
            }`);
 const label='            (PaastaPage::Usage, 8, false) => "Subscription status could not be verified. Your sign-in is unchanged.",';
 out.regions=one(src.regions,label,label+String.raw`
            (PaastaPage::Usage, 9, true) => "اتصال به اشتراک موجود تأیید شد. سهمیهٔ در دسترس در نوار کناری نمایش داده می‌شود.",
            (PaastaPage::Usage, 9, false) => "Access to the existing subscription is verified. Available quota appears in the sidebar.",`);
 out.settings=one(src.settings,
   "Some(match phase { 1 => Pending, 2 | 4 | 5 => Verified, _ => Disconnected })",
   "Some(match phase { 1 => Pending, 2 | 4 | 5 | 9 => Verified, _ => Disconnected })");
 return out;
}
export async function adaptPaastaNativeConfiguredUsage(checkout,{apply=false}={}){
 if(typeof checkout!=="string"||!isAbsolute(checkout))throw Error("Absolute branded checkout required.");
 const root=await realpath(checkout);
 if(!/^paasta-rune-branded-[A-Za-z0-9-]+$/.test(basename(root)))throw Error("Refusing non-branded isolated checkout.");
 const files={},input={};
 for(const [key,rel] of Object.entries(paths)){
   const path=join(root,"packages","desktop","apps","desktop","src",rel);
   const st=await lstat(path);
   if(await realpath(path)!==path||!st.isFile()||st.isSymbolicLink())throw Error("Unexpected native configured-usage source path.");
   files[key]=path;input[key]=await readFile(path,"utf8");
 }
 const output=transformPaastaNativeConfiguredUsage(input);
 if(apply)for(const key of Object.keys(files))await writeFile(files[key],output[key]);
 return {ok:true,applied:apply,files:Object.values(paths)};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const [checkout,flag,...rest]=process.argv.slice(2);
 if(!checkout||rest.length||(flag!==undefined&&flag!=="--apply"))throw Error("usage: node apply-paasta-native-configured-usage.mjs <isolated branded checkout> [--apply]");
 console.log(JSON.stringify(await adaptPaastaNativeConfiguredUsage(checkout,{apply:flag==="--apply"})));
}
