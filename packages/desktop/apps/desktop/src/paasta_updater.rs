//! Pure-Rust GitHub Releases auto-updater for PaastaCode Desktop.
//! Automatically checks `Paasta-Cloud/PaastaCode` releases on launch (and on demand),
//! prompts the user before downloading, verifies the downloaded binary header,
//! installs/replaces the app, and restarts it cleanly.

use std::io::{Read, Write};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use rune::{col, row, text, Align, El, TextStyle, Tx};
use serde_json::Value;

use crate::palette::Pal;
use crate::App;

const RELEASES_API: &str = "https://api.github.com/repos/Paasta-Cloud/PaastaCode/releases?per_page=10";

#[derive(Clone)]
pub(crate) struct ReleaseInfo {
    pub tag: String,
    pub version: String,
    pub notes: String,
    pub asset_name: String,
    pub asset_url: String,
    pub html_url: String,
    pub size: u64,
}

#[derive(Clone, Default)]
struct UpdateState {
    checking: bool,
    downloading: bool,
    progress_pct: u8,
    available: Option<ReleaseInfo>,
    dismissed_tag: Option<String>,
    status: Option<String>,
    error: Option<String>,
}

static STATE: Mutex<UpdateState> = Mutex::new(UpdateState {
    checking: false,
    downloading: false,
    progress_pct: 0,
    available: None,
    dismissed_tag: None,
    status: None,
    error: None,
});
static VERSION: AtomicU64 = AtomicU64::new(0);
static STARTUP_CHECKED: AtomicBool = AtomicBool::new(false);

pub(crate) fn version() -> u64 {
    VERSION.load(Ordering::Acquire)
}

fn bump() {
    VERSION.fetch_add(1, Ordering::Release);
}

pub(crate) fn current_version() -> &'static str {
    option_env!("OPENCODE_RUNE_VERSION").unwrap_or(env!("CARGO_PKG_VERSION"))
}

fn parse_ver(raw: &str) -> Option<(Vec<u32>, bool, String, u32)> {
    let clean = raw.trim().trim_start_matches(['v', 'V']);
    let (core, pre) = match clean.split_once('-') {
        Some((c, p)) => (c, Some(p)),
        None => (clean, None),
    };
    let nums: Option<Vec<u32>> = core.split('.').map(|s| s.parse::<u32>().ok()).collect();
    let nums = nums?;
    if nums.is_empty() {
        return None;
    }
    match pre {
        None => Some((nums, false, String::new(), 0)),
        Some(p) => {
            let (name, num) = match p.split_once('.') {
                Some((n, k)) => (n.to_owned(), k.parse::<u32>().unwrap_or(0)),
                None => (p.to_owned(), 0),
            };
            Some((nums, true, name, num))
        }
    }
}

fn is_newer(current: &str, candidate: &str) -> bool {
    let (Some(cur), Some(cand)) = (parse_ver(current), parse_ver(candidate)) else {
        return false;
    };
    let max_len = cur.0.len().max(cand.0.len());
    for i in 0..max_len {
        let a = *cur.0.get(i).unwrap_or(&0);
        let b = *cand.0.get(i).unwrap_or(&0);
        if a != b {
            return b > a;
        }
    }
    match (cur.1, cand.1) {
        (true, false) => true,
        (false, true) => false,
        (false, false) => false,
        (true, true) => {
            if cur.2 != cand.2 {
                cand.2 > cur.2
            } else {
                cand.3 > cur.3
            }
        }
    }
}

fn pick_asset(assets: &[Value]) -> Option<(String, String, u64)> {
    let is_windows_installed = cfg!(windows)
        && std::env::current_exe()
            .ok()
            .and_then(|e| e.parent().map(|d| d.join("unins000.exe").is_file() || d.join("unins001.exe").is_file()))
            .unwrap_or(false);
    let wanted_suffixes: &[&str] = if cfg!(windows) {
        if is_windows_installed {
            &["win32-x64-setup.exe", "win32-x64-portable.zip"]
        } else {
            &["win32-x64-portable.zip", "win32-x64-setup.exe"]
        }
    } else if cfg!(target_os = "macos") {
        if cfg!(target_arch = "aarch64") {
            &["macos-arm64.dmg", "darwin-arm64.dmg", ".dmg"]
        } else {
            &["macos-x64.dmg", "darwin-x64.dmg", ".dmg"]
        }
    } else if cfg!(target_arch = "aarch64") {
        &["linux-arm64.tar.gz"]
    } else {
        &["linux-x64.tar.gz"]
    };
    for suffix in wanted_suffixes {
        for a in assets {
            let Some(name) = a["name"].as_str() else { continue };
            let low = name.to_ascii_lowercase();
            if low.ends_with(suffix) {
                let url = a["browser_download_url"].as_str()?.to_owned();
                let size = a["size"].as_u64().unwrap_or(0);
                return Some((name.to_owned(), url, size));
            }
        }
    }
    None
}

fn make_agent(timeout_secs: u64) -> ureq::Agent {
    let cfg = net_trust::agent_config()
        .timeout_global(Some(Duration::from_secs(timeout_secs)))
        .max_redirects(5)
        .http_status_as_error(false)
        .build();
    net_trust::build_agent(cfg)
}

pub(crate) fn maybe_check_on_startup() {
    if !crate::paasta_brand::enabled() || STARTUP_CHECKED.swap(true, Ordering::AcqRel) {
        return;
    }
    std::thread::Builder::new()
        .name("paasta-update-startup".into())
        .spawn(|| {
            std::thread::sleep(Duration::from_secs(4));
            check_now_sync(false);
        })
        .ok();
}

pub(crate) fn check_now_async(user_initiated: bool) {
    if !crate::paasta_brand::enabled() {
        return;
    }
    std::thread::Builder::new()
        .name("paasta-update-check".into())
        .spawn(move || check_now_sync(user_initiated))
        .ok();
}

fn check_now_sync(user_initiated: bool) {
    {
        let Ok(mut st) = STATE.lock() else { return };
        if st.checking || st.downloading {
            return;
        }
        st.checking = true;
        st.error = None;
        if user_initiated {
            st.dismissed_tag = None;
            st.status = Some("checking".to_owned());
        }
    }
    bump();

    let cur = current_version();
    let agent = make_agent(20);
    let resp = agent
        .get(RELEASES_API)
        .header("Accept", "application/vnd.github+json")
        .header("User-Agent", &format!("PaastaCode/{cur}"))
        .call();

    let found: Result<Option<ReleaseInfo>, String> = match resp {
        Err(e) => Err(e.to_string()),
        Ok(mut r) => {
            if r.status().as_u16() != 200 {
                Err(format!("GitHub HTTP {}", r.status().as_u16()))
            } else {
                match r.body_mut().read_to_string() {
                    Err(e) => Err(e.to_string()),
                    Ok(raw) => match serde_json::from_str::<Value>(&raw) {
                        Err(e) => Err(e.to_string()),
                        Ok(val) => {
                            let mut picked = None;
                            if let Some(arr) = val.as_array() {
                                for rel in arr {
                                    if rel["draft"].as_bool() == Some(true) {
                                        continue;
                                    }
                                    let Some(tag) = rel["tag_name"].as_str() else { continue };
                                    let ver = tag.trim_start_matches(['v', 'V']);
                                    if !is_newer(cur, ver) {
                                        continue;
                                    }
                                    let Some(assets) = rel["assets"].as_array() else { continue };
                                    let Some((asset_name, asset_url, size)) = pick_asset(assets) else { continue };
                                    let notes = rel["body"]
                                        .as_str()
                                        .unwrap_or("")
                                        .chars()
                                        .take(900)
                                        .collect::<String>();
                                    let html_url = rel["html_url"]
                                        .as_str()
                                        .unwrap_or("https://github.com/Paasta-Cloud/PaastaCode/releases")
                                        .to_owned();
                                    picked = Some(ReleaseInfo {
                                        tag: tag.to_owned(),
                                        version: ver.to_owned(),
                                        notes,
                                        asset_name,
                                        asset_url,
                                        html_url,
                                        size,
                                    });
                                    break;
                                }
                            }
                            Ok(picked)
                        }
                    },
                }
            }
        }
    };

    if let Ok(mut st) = STATE.lock() {
        st.checking = false;
        match found {
            Ok(Some(info)) => {
                st.available = Some(info);
                st.status = Some("available".to_owned());
                st.error = None;
            }
            Ok(None) => {
                st.available = None;
                st.status = user_initiated.then(|| "up-to-date".to_owned());
                st.error = None;
            }
            Err(e) => {
                if user_initiated {
                    st.error = Some(e);
                    st.status = Some("error".to_owned());
                }
            }
        }
    }
    bump();
}

pub(crate) fn dismiss() {
    if let Ok(mut st) = STATE.lock() {
        if !st.downloading {
            st.dismissed_tag = st.available.as_ref().map(|a| a.tag.clone());
        }
    }
    bump();
}

pub(crate) fn start_download_and_install() {
    let info = {
        let Ok(mut st) = STATE.lock() else { return };
        if st.downloading {
            return;
        }
        let Some(avail) = st.available.clone() else { return };
        st.downloading = true;
        st.progress_pct = 0;
        st.error = None;
        st.status = Some("downloading".to_owned());
        avail
    };
    bump();

    std::thread::Builder::new()
        .name("paasta-update-download".into())
        .spawn(move || {
            let res = download_and_apply(&info);
            if let Err(err) = res {
                if let Ok(mut st) = STATE.lock() {
                    st.downloading = false;
                    st.error = Some(err);
                    st.status = Some("error".to_owned());
                }
                bump();
            }
        })
        .ok();
}

fn download_and_apply(info: &ReleaseInfo) -> Result<(), String> {
    let tmp_dir = std::env::temp_dir().join("paastacode-update");
    std::fs::create_dir_all(&tmp_dir).map_err(|e| e.to_string())?;
    let target = tmp_dir.join(&info.asset_name);

    let agent = make_agent(300);
    let mut resp = agent
        .get(&info.asset_url)
        .header("User-Agent", &format!("PaastaCode/{}", current_version()))
        .call()
        .map_err(|e| e.to_string())?;
    if resp.status().as_u16() != 200 {
        return Err(format!("Download HTTP {}", resp.status().as_u16()));
    }
    let expected_len = resp
        .headers()
        .get("content-length")
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.parse::<u64>().ok())
        .unwrap_or(info.size);

    let mut file = std::fs::File::create(&target).map_err(|e| e.to_string())?;
    let mut reader = resp.body_mut().as_reader();
    let mut buf = [0u8; 64 * 1024];
    let mut downloaded = 0u64;
    let mut last_pct = 0u8;
    loop {
        let n = reader.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        file.write_all(&buf[..n]).map_err(|e| e.to_string())?;
        downloaded += n as u64;
        if expected_len > 0 {
            let pct = ((downloaded.saturating_mul(100)) / expected_len).min(100) as u8;
            if pct != last_pct {
                last_pct = pct;
                if let Ok(mut st) = STATE.lock() {
                    st.progress_pct = pct;
                }
                bump();
            }
        }
    }
    file.flush().map_err(|e| e.to_string())?;
    drop(file);

    // Basic binary magic validation so a corrupt HTML/proxy response is never executed.
    let head = std::fs::read(&target)
        .map(|b| b.into_iter().take(4).collect::<Vec<u8>>())
        .unwrap_or_default();
    let low = info.asset_name.to_ascii_lowercase();
    if low.ends_with(".exe") && !head.starts_with(b"MZ") {
        return Err("Downloaded installer is not a valid Windows executable".to_owned());
    }
    if low.ends_with(".zip") && !head.starts_with(b"PK") {
        return Err("Downloaded archive is not a valid ZIP".to_owned());
    }
    if low.ends_with(".tar.gz") && !head.starts_with(&[0x1f, 0x8b]) {
        return Err("Downloaded archive is not a valid tar.gz".to_owned());
    }

    if let Ok(mut st) = STATE.lock() {
        st.status = Some("installing".to_owned());
        st.progress_pct = 100;
    }
    bump();

    apply_and_restart(&target, &low)
}

fn apply_and_restart(target: &PathBuf, low_name: &str) -> Result<(), String> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const NO_WINDOW: u32 = 0x0800_0000;
        if low_name.ends_with(".exe") {
            std::process::Command::new(target)
                .args(["/SILENT", "/CLOSEAPPLICATIONS", "/RESTARTAPPLICATIONS", "/SP-"])
                .spawn()
                .map_err(|e| e.to_string())?;
            std::thread::sleep(Duration::from_millis(400));
            std::process::exit(0);
        }
        if low_name.ends_with(".zip") {
            let cur_exe = std::env::current_exe().map_err(|e| e.to_string())?;
            let install_dir = cur_exe.parent().ok_or("Missing install dir")?;
            let pid = std::process::id();
            let script_path = target.with_file_name("apply_update.ps1");
            let script = format!(
                "Start-Sleep -Milliseconds 700\n\
                 while (Get-Process -Id {pid} -ErrorAction SilentlyContinue) {{ Start-Sleep -Milliseconds 300 }}\n\
                 $ex = Join-Path (Split-Path '{}' -Parent) 'extracted'\n\
                 Remove-Item -Recurse -Force $ex -ErrorAction SilentlyContinue\n\
                 Expand-Archive -Path '{}' -DestinationPath $ex -Force\n\
                 $src = Get-ChildItem $ex -Recurse -Filter 'PaastaCode.exe' | Select-Object -First 1\n\
                 if ($src) {{\n\
                   Copy-Item -Path (Join-Path $src.DirectoryName '*') -Destination '{}' -Recurse -Force\n\
                   Start-Process -FilePath (Join-Path '{}' 'PaastaCode.exe')\n\
                 }}\n",
                target.to_string_lossy().replace('\'', "''"),
                target.to_string_lossy().replace('\'', "''"),
                install_dir.to_string_lossy().replace('\'', "''"),
                install_dir.to_string_lossy().replace('\'', "''"),
            );
            std::fs::write(&script_path, script).map_err(|e| e.to_string())?;
            std::process::Command::new("powershell.exe")
                .args(["-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File"])
                .arg(&script_path)
                .creation_flags(NO_WINDOW)
                .spawn()
                .map_err(|e| e.to_string())?;
            std::thread::sleep(Duration::from_millis(250));
            std::process::exit(0);
        }
    }
    #[cfg(target_os = "macos")]
    {
        let _ = low_name;
        std::process::Command::new("open").arg(target).spawn().map_err(|e| e.to_string())?;
        return Ok(());
    }
    #[cfg(all(unix, not(target_os = "macos")))]
    {
        if low_name.ends_with(".tar.gz") {
            let pid = std::process::id();
            let home = std::env::var_os("HOME").ok_or("Missing HOME")?;
            let bin_dst = PathBuf::from(&home).join(".local/bin/PaastaCode");
            let share_dst = PathBuf::from(&home).join(".local/share/PaastaCode");
            let script = format!(
                "while kill -0 {pid} 2>/dev/null; do sleep 0.3; done; \
                 ex=$(mktemp -d); tar -xzf '{}' -C \"$ex\"; \
                 dir=$(find \"$ex\" -maxdepth 2 -name PaastaCode -printf '%h\\n' | head -n 1); \
                 mkdir -p '{}' '{}'; \
                 cp -f \"$dir/PaastaCode\" '{}'; chmod 755 '{}'; \
                 [ -f \"$dir/opencode-cli\" ] && cp -f \"$dir/opencode-cli\" '{}/opencode-cli' && chmod 755 '{}/opencode-cli'; \
                 [ -f \"$dir/opencode-cli.version\" ] && cp -f \"$dir/opencode-cli.version\" '{}/opencode-cli.version'; \
                 rm -rf \"$ex\"; nohup '{}' >/dev/null 2>&1 &",
                target.to_string_lossy().replace('\'', "'\\''"),
                PathBuf::from(&home).join(".local/bin").to_string_lossy(),
                share_dst.to_string_lossy(),
                bin_dst.to_string_lossy(),
                bin_dst.to_string_lossy(),
                share_dst.to_string_lossy(),
                share_dst.to_string_lossy(),
                share_dst.to_string_lossy(),
                bin_dst.to_string_lossy(),
            );
            std::process::Command::new("sh")
                .args(["-c", &script])
                .spawn()
                .map_err(|e| e.to_string())?;
            std::thread::sleep(Duration::from_millis(250));
            std::process::exit(0);
        }
    }
    Err("Unsupported update package for this platform".to_owned())
}

pub(crate) fn settings_section(p: &Pal) -> El {
    let fa = opencode_i18n::locale().id() == "fa";
    let d = crate::view::ui_direction();
    let local = |persian: &'static str, english: &'static str| if fa { persian } else { english };
    let st = STATE.lock().ok().map(|g| g.clone()).unwrap_or_default();
    let ver = current_version();

    let desc = if st.downloading {
        if fa {
            format!("در حال دانلود به‌روزرسانی... {}٪", st.progress_pct)
        } else {
            format!("Downloading update... {}%", st.progress_pct)
        }
    } else if st.checking {
        local("در حال بررسی نسخهٔ جدید از گیت‌هاب...", "Checking GitHub Releases for updates...").to_owned()
    } else if let Some(ref info) = st.available {
        if fa {
            format!("نسخهٔ جدید {} آماده است (فعلی: {ver}).", info.tag)
        } else {
            format!("New version {} available (current: {ver}).", info.tag)
        }
    } else if st.status.as_deref() == Some("up-to-date") {
        if fa {
            format!("نسخهٔ فعلی ({ver}) به‌روز است.")
        } else {
            format!("You are up to date ({ver}).")
        }
    } else if let Some(ref err) = st.error {
        if fa {
            format!("خطا در بررسی/دریافت به‌روزرسانی: {err}")
        } else {
            format!("Update error: {err}")
        }
    } else if fa {
        format!("نسخهٔ فعلی: {ver} · بررسی خودکار از گیت‌هاب پاستاکلود فعال است.")
    } else {
        format!("Current version: {ver} · Automatic GitHub Releases update check is enabled.")
    };

    let mut actions = row().dir(d).gap(8.0).wrap();
    if st.available.is_some() {
        actions = actions.child(
            opencode_ui::widgets::button(
                local("دانلود، نصب و راه‌اندازی مجدد", "Download, install & restart"),
                rune_kit::ButtonVariant::Neutral,
            )
            .disabled(st.downloading)
            .on_press(|_s: &mut App, _tx: &mut Tx| start_download_and_install())
            .build(&crate::palette::kit(p))
            .key("settings-paasta-install-update"),
        );
    }
    actions = actions.child(
        opencode_ui::widgets::button(
            local("بررسی به‌روزرسانی", "Check for updates"),
            rune_kit::ButtonVariant::Neutral,
        )
        .disabled(st.checking || st.downloading)
        .on_press(|_s: &mut App, _tx: &mut Tx| check_now_async(true))
        .build(&crate::palette::kit(p))
        .key("settings-paasta-check-updates"),
    );

    let mut body = col().w_full().gap(10.0).child(text(desc).dir(d).role("status").wrap().w_full().color(p.muted));
    if st.downloading {
        let ratio = (st.progress_pct as f32 / 100.0).clamp(0.0, 1.0);
        body = body.child(
            row().w_full().h(6.0).radius(3.0).fill(p.layer2)
                .child(row().h_full().radius(3.0).fill(p.accent).w_frac(ratio)),
        );
    }
    body = body.child(actions);
    crate::settings::pages::section(
        p,
        "settings-paasta-updates",
        Some(local("به‌روزرسانی برنامه", "App updates")),
        body,
    )
}

/// Modal prompt shown automatically when a newer PaastaCode release is found on GitHub.
pub(crate) fn view(s: &App, p: &Pal) -> Option<El> {
    if !crate::paasta_brand::enabled() || crate::paasta_onboarding::is_visible(s) {
        return None;
    }
    let st = STATE.lock().ok().map(|g| g.clone())?;
    let info = st.available?;
    if !st.downloading && st.dismissed_tag.as_deref() == Some(info.tag.as_str()) {
        return None;
    }
    let fa = opencode_i18n::locale().id() == "fa";
    let dir = crate::view::ui_direction();
    let local = |persian: &'static str, english: &'static str| if fa { persian } else { english };
    let html_url = info.html_url.clone();

    let title = if fa {
        format!("به‌روزرسانی جدید پاستاکد ({})", info.tag)
    } else {
        format!("New PaastaCode update ({})", info.tag)
    };
    let subtitle = if fa {
        format!("نسخهٔ فعلی: {} ← نسخهٔ جدید: {}", current_version(), info.version)
    } else {
        format!("Current: {} → New: {}", current_version(), info.version)
    };

    let mut card = col()
        .key("paasta-update-card")
        .w_full()
        .max_w(480.0)
        .gap(14.0)
        .padding(24.0)
        .radius(14.0)
        .fill(p.standard.surface)
        .border(1.0, p.border)
        .child(text(title).dir(dir).font(TextStyle::new(19.0, 620.0)).color(p.text))
        .child(text(subtitle).dir(dir).font(TextStyle::new(13.0, 500.0)).color(p.muted));

    if !info.notes.trim().is_empty() {
        let preview = info.notes.lines().take(8).collect::<Vec<_>>().join("\n");
        card = card.child(
            col().w_full().padding(12.0).radius(8.0).fill(p.bg_base)
                .child(text(preview).dir(dir).w_full().wrap().align(Align::Start).font(TextStyle::new(12.0, 430.0)).color(p.text)),
        );
    }
    if st.downloading {
        let ratio = (st.progress_pct as f32 / 100.0).clamp(0.0, 1.0);
        let pct_msg = if fa {
            format!("در حال دانلود و آماده‌سازی نصب... {}٪", st.progress_pct)
        } else {
            format!("Downloading and preparing install... {}%", st.progress_pct)
        };
        card = card
            .child(row().w_full().h(6.0).radius(3.0).fill(p.layer2)
                .child(row().h_full().radius(3.0).fill(p.accent).w_frac(ratio)))
            .child(text(pct_msg).dir(dir).font(TextStyle::new(12.0, 500.0)).color(p.accent));
    }
    if let Some(err) = st.error {
        card = card.child(text(err).dir(dir).w_full().wrap().font(TextStyle::new(12.0, 480.0)).color(p.danger));
    }

    let btns = row()
        .dir(dir)
        .w_full()
        .gap(8.0)
        .wrap()
        .child(
            opencode_ui::widgets::button(
                local("دانلود، نصب و راه‌اندازی مجدد", "Download, install & restart"),
                rune_kit::ButtonVariant::Neutral,
            )
            .disabled(st.downloading)
            .on_press(|_s: &mut App, _tx: &mut Tx| start_download_and_install())
            .build(&crate::palette::kit(p))
            .key("paasta-update-install-now"),
        )
        .child(
            opencode_ui::widgets::button(
                local("مشاهده در گیت‌هاب", "View on GitHub"),
                rune_kit::ButtonVariant::Neutral,
            )
            .on_press(move |_s: &mut App, _tx: &mut Tx| {
                crate::paasta_cloud_cli::open_external_url(html_url.clone());
            })
            .build(&crate::palette::kit(p))
            .key("paasta-update-open-github"),
        )
        .child(
            opencode_ui::widgets::button(
                local("بعداً", "Later"),
                rune_kit::ButtonVariant::Neutral,
            )
            .disabled(st.downloading)
            .on_press(|_s: &mut App, _tx: &mut Tx| dismiss())
            .build(&crate::palette::kit(p))
            .key("paasta-update-later"),
        );

    Some(
        col()
            .key("paasta-update-overlay")
            .role("dialog")
            .label(local("به‌روزرسانی پاستاکد", "PaastaCode update"))
            .dir(dir)
            .w_full()
            .h_full()
            .center()
            .padding(24.0)
            .fill(p.bg_deep.alpha(0.75))
            .on_press(|_s: &mut App, _tx: &mut Tx| {})
            .child(card.child(btns)),
    )
}
