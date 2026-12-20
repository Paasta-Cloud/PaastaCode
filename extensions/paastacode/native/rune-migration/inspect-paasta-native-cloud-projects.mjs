// Optional projects-count-only native panel transform. No launcher binding or build.
import {lstat,readFile,realpath,writeFile} from "node:fs/promises";
import {basename,isAbsolute,join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
const paths={worker:"paasta_panel_stdio.rs",control:"paasta_panel.rs",regions:"shell/view/regions.rs"};
const opt='#[cfg(all(feature = "paasta-native-brand", not(target_arch = "wasm32")))]';
function one(text,old,replacement){
 const lf=text.replace(/\r\n/g,"\n");
 if(lf.split(old).length!==2)throw Error("Paasta Cloud projects anchor mismatch: "+old.slice(0,100));
 const result=lf.replace(old,replacement);
 return text.includes("\r\n")?result.replace(/\n/g,"\r\n"):result;
}
export function attachPaastaCloudProjects(src){
 const out={...src};
 out.worker=one(src.worker,"    RefreshUsage,\n    Cancel,","    RefreshUsage,\n    RefreshCloudProjects,\n    Cancel,");
 out.worker=one(out.worker,'            Self::RefreshUsage => "usage",','            Self::RefreshUsage => "usage",\n            Self::RefreshCloudProjects => "cloud-snapshot",');
 out.worker=one(out.worker,"pub(crate) struct Reply {",[
   "pub(crate) struct CloudProjects {",
   "    pub access: u8,",
   "    pub project_count: Option<u16>,",
   "}",
   "fn cloud_projects(value: &serde_json::Value, status: &str) -> Option<CloudProjects> {",
   '    let data=value["cloud"].as_object()?;',
   '    if data.len()!=2 || !data.contains_key("projectCount") { return None; }',
   '    let access=match (status,data.get("access")?.as_str()?) {',
   '        ("cloud-ready","ready")=>2,',
   '        ("cloud-account-required","account-required")=>0,',
   '        ("cloud-unavailable","unavailable")=>1,',
   '        _=>return None,',
   "    };",
   '    let count=data.get("projectCount")?;',
   "    let project_count=if count.is_null(){None}else{",
   "        let n=count.as_u64()?;",
   "        if access!=2 || n>100 { return None; }",
   "        Some(n as u16)",
   "    };",
   "    Some(CloudProjects { access,project_count })",
   "}",
   "pub(crate) struct Reply {",
 ].join("\n"));
 out.worker=one(out.worker,"    pub usage: Option<Usage>,","    pub usage: Option<Usage>,\n    pub cloud_projects: Option<CloudProjects>,");
 out.worker=one(out.worker,"    ready: Arc<AtomicBool>,\n}","    ready: Arc<AtomicBool>,\n    cloud_projects_enabled: Arc<AtomicBool>,\n}");
 out.worker=one(out.worker,"    /// Call only from the app-owned button/controller","    pub(crate) fn cloud_projects_enabled(&self) -> bool {\n        self.ready() && self.cloud_projects_enabled.load(Ordering::Acquire)\n    }\n    /// Call only from the app-owned button/controller");
 out.worker=one(out.worker,"        self.ready()\n            && !matches!(",
  "        self.ready()\n            && (!matches!(action,Action::RefreshCloudProjects) || self.cloud_projects_enabled())\n            && !matches!(");
 out.worker=one(out.worker,"ready: &AtomicBool, wake: &dyn Fn()) {","ready: &AtomicBool, cloud_projects_enabled: &AtomicBool, wake: &dyn Fn()) {");
 out.worker=one(out.worker,"    ready.store(true, Ordering::Release);",
  '    cloud_projects_enabled.store(hello["cloudProjectsRead"].as_bool()==Some(true),Ordering::Release);\n    ready.store(true, Ordering::Release);');
 out.worker=one(out.worker,"            activation_offer_expires_ms: activation_offer_ms(&value,action,status),",
  "            cloud_projects: if matches!(action,Action::RefreshCloudProjects) { cloud_projects(&value,status) } else {None},\n            activation_offer_expires_ms: activation_offer_ms(&value,action,status),");
 out.worker=one(out.worker,"    let worker_ready = ready.clone();",
  "    let worker_ready = ready.clone();\n    let cloud_projects_enabled=Arc::new(AtomicBool::new(false));\n    let worker_cloud=cloud_projects_enabled.clone();");
 out.worker=one(out.worker,"run(rx, reply_tx, &worker_ready, wake.as_ref());","run(rx, reply_tx, &worker_ready, &worker_cloud, wake.as_ref());");
 out.worker=one(out.worker,"        ready,\n    })","        ready,\n        cloud_projects_enabled,\n    })");

 out.control=one(src.control,"    enable_ack_awaited: bool,","    enable_ack_awaited: bool,\n    cloud_waiting: bool,\n    cloud_until: Option<Instant>,");
 out.control=one(out.control,"            enable_attempted:false, enable_ack_awaited:false,",
  "            enable_attempted:false, enable_ack_awaited:false, cloud_waiting:false, cloud_until:None,");
 out.control=one(out.control,"pub(crate) fn poll(s: &mut App, tx: &mut Tx) -> bool {",[
   "pub(crate) fn cloud_controls(s: &App) -> (bool,bool) {",
   "    s.kernel.slots.try_get(&PANEL).and_then(Option::as_ref).map_or((false,false), |p| {",
   "        let available=p.pipe.cloud_projects_enabled();",
   "        (available,available && p.reply_by.is_none() && p.login_by.is_none() && !p.enable_ack_awaited)",
   "    })",
   "}",
   "pub(crate) fn request_cloud_projects(s: &mut App,tx: &mut Tx) {",
   "    if regions::paasta_page(s)!=regions::PaastaPage::Cloud || !cloud_controls(s).1 { return; }",
   "    let Some(p)=s.kernel.slots.try_get_mut(&PANEL).and_then(Option::as_mut) else {return};",
   "    if send(p,Action::RefreshCloudProjects,Instant::now()) {",
   "        p.cloud_waiting=true;",
   "        p.cloud_until=None;",
   "        regions::set_paasta_cloud_snapshot(s,regions::PaastaCloudSnapshot::default());",
   "        tx.instant();tx.wake_after(Duration::from_secs(30));",
   "    }",
   "}",
   "pub(crate) fn poll(s: &mut App, tx: &mut Tx) -> bool {",
   "    let viewing_cloud=regions::paasta_page(s)==regions::PaastaPage::Cloud;",
 ].join("\n"));
 out.control=one(out.control,"    let mut dead = false;",[
   "    let mut dead = false;",
   "    let mut cloud = None;",
   "    if !viewing_cloud || p.cloud_until.is_some_and(|at| at<=now) {",
   "        if p.cloud_until.take().is_some() { cloud=Some(regions::PaastaCloudSnapshot::default()); }",
   "        if !viewing_cloud { p.cloud_waiting=false; }",
   "    }",
 ].join("\n"));
 out.control=one(out.control,"            Action::Cancel => {}",[
   "            Action::RefreshCloudProjects => {",
   "                if std::mem::take(&mut p.cloud_waiting) && viewing_cloud && p.pipe.cloud_projects_enabled() {",
   "                    let (access,project_count)=reply.cloud_projects.map_or((regions::PaastaCloudAccess::Unavailable,None), |view| {",
   "                        let access=match view.access {",
   "                            0=>regions::PaastaCloudAccess::AccountRequired,",
   "                            2=>regions::PaastaCloudAccess::Ready,",
   "                            _=>regions::PaastaCloudAccess::Unavailable,",
   "                        };",
   "                        (access,view.project_count)",
   "                    });",
   "                    cloud=Some(regions::PaastaCloudSnapshot {access,project_count,deployment_count:None});",
   "                    p.cloud_until=Some(now+Duration::from_secs(30));",
   "                }",
   "            }",
   "            Action::Cancel => {}",
 ].join("\n"));
 out.control=one(out.control,"    for at in [p.reply_by, p.poll_at, p.login_by, p.offer_until].into_iter().flatten() {",
  "    if dead || matches!(footer,Some(None)) { cloud=Some(regions::PaastaCloudSnapshot::default());p.cloud_until=None; }\n    for at in [p.reply_by, p.poll_at, p.login_by, p.offer_until,p.cloud_until].into_iter().flatten() {");
 out.control=one(out.control,"    if dead { *s.kernel.slots.get_mut(&PANEL) = None; }",
  "    if let Some(view)=cloud { regions::set_paasta_cloud_snapshot(s,view);changed=true; }\n    if dead { *s.kernel.slots.get_mut(&PANEL) = None; }");

 out.regions=one(src.regions,"    let inputs = (shell_region_stamp(p), snapshot, size.map(f32::to_bits));",[
   "    "+opt,
   "    let controls=crate::paasta_panel::cloud_controls(s);",
   '    #[cfg(not(all(feature = "paasta-native-brand", not(target_arch = "wasm32"))))]',
   "    let controls=(false,false);",
   "    let inputs = (shell_region_stamp(p), snapshot, size.map(f32::to_bits),controls);",
 ].join("\n"));
 out.regions=one(out.regions,'            .build(&crate::palette::kit(p)).key("paasta-cloud-go-usage");',[
   '            .build(&crate::palette::kit(p)).key("paasta-cloud-go-usage");',
   "        "+opt,
   "        let refresh=controls.0.then(||",
   '            opencode_ui::widgets::button(local("تازه‌سازی تعداد پروژه‌ها","Refresh project count"),rune_kit::ButtonVariant::Neutral)',
   '                .disabled(!controls.1).on_press(crate::paasta_panel::request_cloud_projects)',
   '                .build(&crate::palette::kit(p)).key("paasta-cloud-refresh-project-count"));',
   '        #[cfg(not(all(feature = "paasta-native-brand", not(target_arch = "wasm32"))))]',
   "        let refresh:Option<El>=None;",
 ].join("\n"));
 out.regions=one(out.regions,"                .children(cards.into_iter().map(|(key,title,summary)| card(key,title,summary)))",
  "                .children(refresh)\n                .children(cards.into_iter().map(|(key,title,summary)| card(key,title,summary)))");
 return out;
}

export async function inspectPaastaCloudProjects(checkout){
 if(typeof checkout!=="string"||!isAbsolute(checkout))throw Error("Absolute branded checkout required.");
 const root=await realpath(checkout);
 if(!/^paasta-rune-branded-[A-Za-z0-9-]+$/.test(basename(root)))throw Error("Refusing non-branded isolated checkout.");
 const input={};
 for(const [key,rel] of Object.entries(paths)){
   const path=join(root,"packages","desktop","apps","desktop","src",rel),st=await lstat(path);
   if(await realpath(path)!==path||!st.isFile()||st.isSymbolicLink())throw Error("Unexpected native cloud source.");
   input[key]=await readFile(path,"utf8");
 }
 return {source:attachPaastaCloudProjects(input),result:{ok:true,applied:false,paths:Object.values(paths)}};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const [checkout,...rest]=process.argv.slice(2);
 if(!checkout||rest.length)throw Error("usage: node inspect-paasta-native-cloud-projects.mjs <isolated stage>; read-only");
 console.log(JSON.stringify((await inspectPaastaCloudProjects(checkout)).result));
}
