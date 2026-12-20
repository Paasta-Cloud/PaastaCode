import {readFile,lstat,realpath} from "node:fs/promises";
import {basename,join,isAbsolute} from "node:path";
const paths={regions:"shell/view/regions.rs",kernel:"kernel.rs"};
const start="fn paasta_cloud_page(s: &App, p: &Pal, size: [f32;2]) -> El {";
const end="/// Top-level `Route::Automations` cached region.";
const page=`pub(crate) static PAASTA_CLOUD_SECTION: opencode_kernel::Slot<u8> = opencode_kernel::Slot::new();

fn paasta_cloud_page(s: &App, p: &Pal, size: [f32;2]) -> El {
    let snapshot = s.kernel.slots.try_get(&PAASTA_CLOUD_SNAPSHOT).copied().unwrap_or_default();
    let active = s.kernel.slots.try_get(&PAASTA_CLOUD_SECTION).copied().unwrap_or_default().min(4);
    #[cfg(all(feature = "paasta-native-brand", not(target_arch = "wasm32")))]
    let controls=crate::paasta_panel::cloud_controls(s);
    #[cfg(not(all(feature = "paasta-native-brand", not(target_arch = "wasm32"))))]
    let controls=(false,false);
    let inputs = (shell_region_stamp(p), snapshot, size.map(f32::to_bits),controls,active);
    rune::region_with("paasta-cloud-panel", inputs, || {
        let fa = opencode_i18n::locale().id() == "fa";
        let d = ui_direction();
        let label = paasta_cloud_label();
        let local = |persian: &'static str, english: &'static str| if fa { persian } else { english };
        let narrow = size[0] > 0.0 && size[0] < 800.0;
        crate::settings::note_panel_width(if narrow { size[0]-8.0 } else { 0.0 }, s.layout.narrow.sm());
        let titles = [local("پروژه‌ها","Projects"),local("داده و ذخیره‌سازی","Data and storage"),
            local("دامنه و شبکه","Domains and network"),local("عملیات","Operations"),local("مالی و پاداش","Billing and rewards")];
        let icons = [&ic::FOLDER,&ic::SERVER,&ic::GLOBE,&ic::SLIDERS,&ic::INFO];
        let rail = titles.into_iter().zip(icons).enumerate().fold(col().key("paasta-cloud-tabs").min_w(0.0).gap(4.0), |rail,(i,(title,glyph))|{
            let selected=i==usize::from(active);
            let button=row().key(format!("paasta-cloud-tab-{i}")).dir(d).role("button").label(title).focus_inset(p).hover(p.hover).press(p.pressed)
                .on_press(move |s:&mut App, _tx:&mut Tx| {
                    if paasta_page(s)==PaastaPage::Cloud { *s.kernel.slots.get_mut(&PAASTA_CLOUD_SECTION)=i as u8; }
                }).w_full().h(36.0).px(8.0).radius(6.0).gap(8.0).center_y().min_w(0.0).cursor(Cursor::Pointer)

                .child(icon(glyph,16.0).color(if selected {p.text} else {p.muted}))
                .child(text(title).font(opencode_ui::style::UI).color(p.text).truncate().shrink());
            rail.child(if selected {button.fill(p.pressed)} else {button})
        });
        let projects = match snapshot.project_count {
            Some(n) if snapshot.access == PaastaCloudAccess::Ready => format!("{}: {n}", local("تعداد پروژه‌ها","Project count")),
            _ if !controls.0 || snapshot.access == PaastaCloudAccess::AccountRequired =>
                local("برای مشاهدهٔ پروژه‌ها، مجوز جداگانهٔ فقط‌خواندنی پاستاکلود لازم است.","A separate read-only PaastaCloud authorization is required.").to_owned(),
            _ => local("تعداد پروژه‌ها هنوز تأیید نشده است.","Project count has not been verified yet.").to_owned(),
        };
        #[cfg(all(feature = "paasta-native-brand", not(target_arch = "wasm32")))]
        let refresh=controls.0.then(||
            opencode_ui::widgets::button(local("تازه‌سازی تعداد پروژه‌ها","Refresh project count"),rune_kit::ButtonVariant::Neutral)
                .disabled(!controls.1).on_press(crate::paasta_panel::request_cloud_projects)
                .build(&crate::palette::kit(p)).key("paasta-cloud-refresh-project-count"));
        #[cfg(not(all(feature = "paasta-native-brand", not(target_arch = "wasm32"))))]
        let refresh:Option<El>=None;
        let unavailable = [
            "",
            local("پایگاه داده، حجم و پشتیبان در این نسخه متصل نیستند.","Databases, volumes and backups are not connected in this build."),
            local("دامنه، DNS و شبکه در این نسخه متصل نیستند.","Domains, DNS and networking are not connected in this build."),
            local("پایش و تغییر سرویس به این صفحه متصل نیستند.","Monitoring and service changes are not connected here."),
            local("مدیریت مالی و پاداش در این نسخه فعال نیست.","Billing management and rewards are not enabled in this build."),
        ];
        let heading=titles[usize::from(active)];
        let entry = if active==0 {
            crate::settings::setting_tabular(p,"cloud-projects",heading,&projects,refresh.unwrap_or_else(||el().w(0.0)))
        } else {
            crate::settings::setting(p,"cloud-unavailable",heading,unavailable[usize::from(active)],el().w(0.0))
        };
        let body=col().key("paasta-cloud-content").dir(d).w_full().max_w(728.0).min_w(0.0).grow(1.0).shrink()
            .child(crate::settings::section(p,heading,crate::settings::list(p,"paasta-cloud-settings-list",vec![entry])));
        let layout=if narrow {col().dir(d).w_full().gap(20.0).child(rail.w_full()).child(body)}
                   else {row().dir(d).w_full().gap(28.0).items_start().child(rail.w(240.0)).child(body)};
        col().key("paasta-cloud-page").role("main").label(label).dir(d).w_full().h_full().min_h(0.0)
            .fill(p.bg_base).scroll(rune::ScrollSpec { stick_bottom:false }).items_center()
            .py(24.0).px(if narrow { 16.0 } else { 24.0 })
            .child(col().w_full().max_w(1056.0).min_w(0.0).gap(20.0)
                .child(text(label).dir(d).role("heading").level(1).font(TextStyle::new(25.0,550.0)).color(p.text))
                .child(layout))
    })
}

`;
export async function inspectCloudSettingsLayout(checkout){
 if(typeof checkout!=="string"||!isAbsolute(checkout))throw Error("Absolute branded checkout required.");
 const root=await realpath(checkout);
 if(!/^paasta-rune-branded-[A-Za-z0-9-]+$/.test(basename(root)))throw Error("Unexpected branded candidate.");
 const input={};
 for(const [key,rel] of Object.entries(paths)){
   const path=join(root,"packages","desktop","apps","desktop","src",rel),st=await lstat(path);
   if(await realpath(path)!==path||!st.isFile()||st.isSymbolicLink())throw Error("Unexpected native source.");
   input[key]=(await readFile(path,"utf8")).replace(/\r\n/g,"\n");
 }
 const i=input.regions.indexOf(start),j=input.regions.indexOf(end);
 if(i<0||j<i||input.regions.split(start).length!==2||input.regions.includes("PAASTA_CLOUD_SECTION"))throw Error("Cloud layout anchor mismatch.");
 if(!input.regions.slice(i,j).includes("cloud_controls(s)"))throw Error("Apply the verified native private count transform first.");
 const slot="        crate::shell::view::regions::PAASTA_CLOUD_SNAPSHOT,";
 if(input.kernel.split(slot).length!==2)throw Error("Kernel anchor mismatch.");
 return {source:{regions:input.regions.slice(0,i)+page+input.regions.slice(j),kernel:input.kernel.replace(slot,slot+"\n        crate::shell::view::regions::PAASTA_CLOUD_SECTION,")},paths};
}

