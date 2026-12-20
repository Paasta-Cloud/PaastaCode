import {readFile,realpath} from "node:fs/promises";
import {basename,join} from "node:path";
export function transformCreditDisplay(sidebar, panel) {
 const one=(s,a,b)=>{if(s.split(a).length!==2)throw Error("Expected unique quota anchor");return s.replace(a,b);};
 sidebar=one(sidebar,"    if account.is_none() { set_paasta_sidebar_credit(s, None); }","");
 sidebar=one(sidebar,"paasta_account_snapshot(s).is_some().then_some(credit).flatten().unwrap_or_default()","credit.unwrap_or_default()");
 sidebar=one(sidebar,'if fa { format!("{remaining} از {total} اعتبار") } else { format!("{remaining} of {total} credits left") }',[
 'let used = format_paasta_credit(value.total - value.remaining);',
 '            if fa { format!("مانده {remaining} · مصرف {used} · کل {total}") }',
 '            else { format!("Left {remaining} · used {used} · total {total}") }'].join("\n"));
 // Invalid/revoked scope is not a missing or unusable profile. Only private read responses
 // can publish quota; clear it while rechecking, and on authoritative scope loss/pipe death.
 panel=one(panel,"    p.reply_by = Some(now + Duration::from_secs(30));",
 "    p.clear_credit |= matches!(action, Action::StartAuthentication | Action::ActivationStatus | Action::RefreshUsage);\n    p.reply_by = Some(now + Duration::from_secs(30));");
 panel=one(panel,"    enable_ack_awaited: bool,","    enable_ack_awaited: bool,\n    clear_credit: bool,");
 panel=one(panel,"            enable_attempted:false, enable_ack_awaited:false,","            enable_attempted:false, enable_ack_awaited:false, clear_credit:false,");
 panel=one(panel,"    if let Some(ready) = bind {",[
 '    let clear_credit = std::mem::take(&mut p.clear_credit) || dead || p.phase == 3;',
 '    if clear_credit { credit = Some(None); }',
 '    if let Some(ready) = bind {'].join("\n"));
 // A valid trusted read arriving in this poll replaces a prior request-time invalidation.
 panel=one(panel,"            Action::RefreshUsage => {","            Action::RefreshUsage => {\n                p.clear_credit = false;");
 return {sidebar,panel};
}
export async function inspectCreditDisplay(root) {
 const exact=await realpath(root);
 if(!/^paasta-rune-branded-/.test(basename(exact)))throw Error("Expected isolated branded source");
 const src=join(exact,"packages","desktop","apps","desktop","src");
 return transformCreditDisplay(await readFile(join(src,"shell","view","sidebar.rs"),"utf8"),await readFile(join(src,"paasta_panel.rs"),"utf8"));
}

