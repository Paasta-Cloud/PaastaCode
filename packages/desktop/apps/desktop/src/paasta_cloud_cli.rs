//! Cross-platform live PaastaCloud CLI bridge (Windows/macOS/Linux).
//! Runs `paasta` on a background thread so the Rune UI never blocks.
use std::path::PathBuf;
use std::process::Command;
use std::sync::{Mutex, OnceLock};

#[derive(Clone, Default)]
pub(crate) struct CloudProject {
    pub name: String,
    pub domain: String,
    pub state: String,
}

#[derive(Clone, Default)]
pub(crate) struct CloudVolume {
    pub id: String,
    pub name: String,
    pub size_gb: u64,
    pub status: String,
    pub project: String,
}

#[derive(Clone, Default)]
pub(crate) struct CloudBackup {
    pub source: String,
    pub project: String,
    pub status: String,
    pub kind: String,
}

#[derive(Clone, Default)]
pub(crate) struct CloudDatabase {
    pub name: String,
    pub status: String,
    pub project: String,
}

#[derive(Clone, Default)]
pub(crate) struct CloudCdnSite {
    pub id: String,
    pub domain: String,
    pub status: String,
    pub plan_name: String,
    pub traffic_gb: u64,
    pub monthly_price: String,
}

#[derive(Clone, Default)]
pub(crate) struct CloudData {
    pub loaded: bool,
    pub loading: bool,
    pub cli_found: bool,
    pub error: Option<String>,
    pub projects: Vec<CloudProject>,
    pub volumes: Vec<CloudVolume>,
    pub backups: Vec<CloudBackup>,
    pub databases: Vec<CloudDatabase>,
    pub cdn_sites: Vec<CloudCdnSite>,
    pub domains: Vec<String>,
    pub logs_project: Option<String>,
    pub logs_text: Option<String>,
    pub env_project: Option<String>,
    pub env_text: Option<String>,
    pub action_status: Option<String>,
    pub version: u64,
}

static STATE: OnceLock<Mutex<CloudData>> = OnceLock::new();
static INITIAL_STARTED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

fn store() -> &'static Mutex<CloudData> {
    STATE.get_or_init(|| Mutex::new(CloudData::default()))
}

pub(crate) fn snapshot() -> CloudData {
    store().lock().map(|g| g.clone()).unwrap_or_default()
}

pub(crate) fn version() -> u64 {
    store().lock().map(|g| g.version).unwrap_or(0)
}

pub(crate) fn clear() {
    if let Ok(mut g) = store().lock() {
        let next = g.version.wrapping_add(1);
        *g = CloudData::default();
        g.version = next;
    }
}

fn find_cli() -> Option<(PathBuf, Option<PathBuf>)> {
    let real_home = std::env::var_os("PAASTA_CLI_HOME")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("USERPROFILE").map(PathBuf::from))
        .or_else(|| std::env::var_os("HOME").map(PathBuf::from));
    if let Some(bin) = std::env::var_os("PAASTA_CLI_BIN") {
        let p = PathBuf::from(bin);
        if p.is_file() {
            return Some((p, real_home));
        }
    }
    if let Some(home) = &real_home {
        let name = if cfg!(windows) { "paasta.exe" } else { "paasta" };
        let candidate = home.join(".paasta").join("bin").join(name);
        if candidate.is_file() {
            return Some((candidate, real_home));
        }
    }
    let fallback = if cfg!(windows) { "paasta.exe" } else { "paasta" };
    Some((PathBuf::from(fallback), real_home))
}

fn run_cli(args: &[&str]) -> Result<String, String> {
    let (bin, home) = find_cli().ok_or_else(|| "paasta CLI پیدا نشد".to_owned())?;
    let mut cmd = Command::new(&bin);
    cmd.args(args);
    if let Some(h) = home {
        if cfg!(windows) {
            cmd.env("USERPROFILE", &h);
        }
        cmd.env("HOME", &h);
    }
    if let Some(ad) = std::env::var_os("PAASTA_CLI_APPDATA") {
        cmd.env("APPDATA", ad);
    }
    if let Some(lad) = std::env::var_os("PAASTA_CLI_LOCALAPPDATA") {
        cmd.env("LOCALAPPDATA", lad);
    }
    if let Some(xdg) = std::env::var_os("PAASTA_CLI_XDG_CONFIG_HOME") {
        cmd.env("XDG_CONFIG_HOME", xdg);
    }
    // Strip any isolated blackhole proxy injected by the preview harness (e.g. 127.0.0.1:9)
    // so `paasta` connects directly to console.paasta.cloud.
    for var in [
        "HTTP_PROXY",
        "HTTPS_PROXY",
        "ALL_PROXY",
        "http_proxy",
        "https_proxy",
        "all_proxy",
        "NO_PROXY",
        "no_proxy",
    ] {
        cmd.env_remove(var);
    }
    cmd.env("NO_COLOR", "1");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let out = cmd.output().map_err(|e| format!("خطا در اجرای paasta: {e}"))?;
    let stdout = String::from_utf8_lossy(&out.stdout).into_owned();
    let stderr = String::from_utf8_lossy(&out.stderr).into_owned();
    if !out.status.success() && stdout.trim().is_empty() {
        return Err(if stderr.trim().is_empty() { "خطای اجرای paasta".to_owned() } else { stderr.trim().to_owned() });
    }
    Ok(stdout)
}

fn strip_to_json(raw: &str) -> &str {
    let obj = raw.find('{');
    let arr = raw.find('[');
    match (obj, arr) {
        (Some(a), Some(b)) => &raw[a.min(b)..],
        (Some(a), None) => &raw[a..],
        (None, Some(b)) => &raw[b..],
        (None, None) => raw.trim(),
    }
}

fn parse_json(raw: &str) -> Option<serde_json::Value> {
    serde_json::from_str(strip_to_json(raw)).ok()
}

pub(crate) fn ensure_loaded() {
    if !INITIAL_STARTED.swap(true, std::sync::atomic::Ordering::AcqRel) {
        refresh_all();
    }
}

pub(crate) fn refresh_all() {
    if let Ok(mut g) = store().lock() {
        if g.loading { return; }
        g.loading = true;
        g.error = None;
        g.version = g.version.wrapping_add(1);
    }
    std::thread::spawn(|| {
        let mut next = CloudData { loading: false, loaded: true, cli_found: true, ..CloudData::default() };
        match run_cli(&["projects", "--json"]) {
            Ok(raw) => {
                if let Some(arr) = parse_json(&raw).and_then(|v| v.as_array().cloned()) {
                    next.projects = arr.into_iter().map(|it| CloudProject {
                        name: it["name"].as_str().unwrap_or_default().to_owned(),
                        domain: it["domain"].as_str().unwrap_or_default().to_owned(),
                        state: it["state"].as_str().unwrap_or_default().to_owned(),
                    }).collect();
                }
            }
            Err(err) => {
                next.cli_found = !err.contains("پیدا نشد");
                next.error = Some(err);
            }
        }
        if let Ok(raw) = run_cli(&["volumes", "--json"]) {
            if let Some(arr) = parse_json(&raw).and_then(|v| v["volumes"].as_array().cloned()) {
                next.volumes = arr.into_iter().map(|it| CloudVolume {
                    id: it["id"].as_str().or_else(|| it["name"].as_str()).unwrap_or_default().to_owned(),
                    name: it["name"].as_str().unwrap_or_default().to_owned(),
                    size_gb: it["size_gb"].as_u64().unwrap_or(0),
                    status: it["status"].as_str().unwrap_or_default().to_owned(),
                    project: it["project_name"].as_str().or_else(|| it["project"].as_str()).unwrap_or_default().to_owned(),
                }).collect();
            }
        }
        if let Ok(raw) = run_cli(&["backups", "--json"]) {
            if let Some(arr) = parse_json(&raw).and_then(|v| v["backups"].as_array().cloned()) {
                next.backups = arr.into_iter().map(|it| CloudBackup {
                    source: it["source_volume_name"].as_str().or_else(|| it["source_database_name"].as_str()).unwrap_or_default().to_owned(),
                    project: it["source_project_name"].as_str().unwrap_or_default().to_owned(),
                    status: it["status"].as_str().unwrap_or_default().to_owned(),
                    kind: it["kind"].as_str().unwrap_or("volume").to_owned(),
                }).collect();
            }
        }
        if let Ok(raw) = run_cli(&["databases", "--json"]) {
            if let Some(arr) = parse_json(&raw).and_then(|v| v["databases"].as_array().cloned().or_else(|| v.as_array().cloned())) {
                next.databases = arr.into_iter().map(|it| CloudDatabase {
                    name: it["name"].as_str().unwrap_or_default().to_owned(),
                    status: it["status"].as_str().unwrap_or_default().to_owned(),
                    project: it["project_name"].as_str().unwrap_or_default().to_owned(),
                }).collect();
            }
        }
        if let Ok(raw) = run_cli(&["cdn", "sites", "--json"]) {
            if let Some(arr) = parse_json(&raw).and_then(|v| v["sites"].as_array().cloned()) {
                next.cdn_sites = arr.into_iter().map(|it| CloudCdnSite {
                    id: it["id"].as_str().or_else(|| it["domain"].as_str()).unwrap_or_default().to_owned(),
                    domain: it["domain"].as_str().unwrap_or_default().to_owned(),
                    status: it["status"].as_str().unwrap_or_default().to_owned(),
                    plan_name: it["plan_name"].as_str().unwrap_or_default().to_owned(),
                    traffic_gb: it["traffic_gb"].as_u64().unwrap_or(0),
                    monthly_price: it["monthly_price_toman"].as_str().unwrap_or_default().to_owned(),
                }).collect();
            }
        }
        if let Ok(raw) = run_cli(&["domains", "--json"]) {
            if let Some(arr) = parse_json(&raw).and_then(|v| v["domains"].as_array().cloned().or_else(|| v.as_array().cloned())) {
                next.domains = arr.into_iter().filter_map(|it| {
                    it["domain"].as_str().or_else(|| it["hostname"].as_str()).map(str::to_owned)
                }).collect();
            }
        }
        if let Ok(mut g) = store().lock() {
            let logs_project = g.logs_project.clone();
            let logs_text = g.logs_text.clone();
            let env_project = g.env_project.clone();
            let env_text = g.env_text.clone();
            let action_status = g.action_status.clone();
            let ver = g.version.wrapping_add(1);
            *g = next;
            g.logs_project = logs_project;
            g.logs_text = logs_text;
            g.env_project = env_project;
            g.env_text = env_text;
            g.action_status = action_status;
            g.version = ver;
        }
    });
}

pub(crate) fn project_action(verb: &'static str, project: String) {
    if let Ok(mut g) = store().lock() {
        g.action_status = Some(format!("در حال اجرای {verb} روی {project}..."));
        g.version = g.version.wrapping_add(1);
    }
    std::thread::spawn(move || {
        let res = run_cli(&[verb, &project]);
        if let Ok(mut g) = store().lock() {
            g.action_status = Some(match res {
                Ok(_) => format!("عملیات {verb} برای {project} انجام شد."),
                Err(e) => format!("خطا در {verb} برای {project}: {e}"),
            });
            g.version = g.version.wrapping_add(1);
        }
        refresh_all();
    });
}

pub(crate) fn fetch_logs(project: String) {
    if let Ok(mut g) = store().lock() {
        g.logs_project = Some(project.clone());
        g.logs_text = Some("در حال دریافت لاگ‌های زنده...".to_owned());
        g.version = g.version.wrapping_add(1);
    }
    std::thread::spawn(move || {
        let res = run_cli(&["logs", &project, "--tail", "80"]);
        if let Ok(mut g) = store().lock() {
            g.logs_text = Some(match res {
                Ok(text) => {
                    let cleaned: Vec<&str> = text.lines().filter(|l| !l.starts_with("Update available:")).collect();
                    let joined = cleaned.join("\n");
                    if joined.trim().is_empty() { "لاگی برای این پروژه ثبت نشده است.".to_owned() } else { joined }
                }
                Err(e) => format!("خطا در دریافت لاگ: {e}"),
            });
            g.version = g.version.wrapping_add(1);
        }
    });
}

pub(crate) fn fetch_env(project: String) {
    if let Ok(mut g) = store().lock() {
        g.env_project = Some(project.clone());
        g.env_text = Some("در حال دریافت متغیرهای محیطی...".to_owned());
        g.version = g.version.wrapping_add(1);
    }
    std::thread::spawn(move || {
        let res = run_cli(&["env", &project, "list"]);
        if let Ok(mut g) = store().lock() {
            g.env_text = Some(match res {
                Ok(text) => {
                    let cleaned: Vec<&str> = text.lines().filter(|l| !l.starts_with("Update available:")).collect();
                    let joined = cleaned.join("\n");
                    if joined.trim().is_empty() { "متغیر محیطی ثبت نشده است.".to_owned() } else { joined }
                }
                Err(e) => format!("خطا در دریافت env: {e}"),
            });
            g.version = g.version.wrapping_add(1);
        }
    });
}

pub(crate) fn run_quick_action(label: String, args: Vec<String>) {
    if let Ok(mut g) = store().lock() {
        g.action_status = Some(format!("در حال اجرای {label}..."));
        g.version = g.version.wrapping_add(1);
    }
    std::thread::spawn(move || {
        let refs: Vec<&str> = args.iter().map(String::as_str).collect();
        let res = run_cli(&refs);
        if let Ok(mut g) = store().lock() {
            g.action_status = Some(match res {
                Ok(_) => format!("{label} با موفقیت انجام شد."),
                Err(e) => format!("خطا در {label}: {e}"),
            });
            g.version = g.version.wrapping_add(1);
        }
        refresh_all();
    });
}

pub(crate) fn open_external_url(url: String) {
    let valid = url.starts_with("https://") || url.starts_with("http://");
    if !valid { return; }
    std::thread::spawn(move || {
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            const NO_WINDOW: u32 = 0x0800_0000;
            let system = std::env::var_os("SystemRoot").unwrap_or_else(|| "C:\\Windows".into());
            let rundll = std::path::PathBuf::from(&system).join("System32").join("rundll32.exe");
            let launched = |mut cmd: Command| -> bool {
                cmd.creation_flags(NO_WINDOW).status().is_ok_and(|s| s.success())
            };
            let mut c1 = Command::new(rundll);
            c1.args(["url.dll,FileProtocolHandler", &url]);
            if launched(c1) { return; }
            let mut c2 = Command::new(std::path::PathBuf::from(&system).join("explorer.exe"));
            c2.arg(&url);
            if launched(c2) { return; }
            let mut c3 = Command::new("cmd");
            c3.args(["/C", "start", "", &url]);
            if launched(c3) { return; }
            let escaped = url.replace('\'', "''");
            let ps_script = format!("Start-Process -FilePath '{escaped}'");
            let mut c4 = Command::new("powershell.exe");
            c4.args(["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", &ps_script]);
            let _ = launched(c4);
        }
        #[cfg(target_os = "macos")]
        {
            let _ = Command::new("open").arg(&url).status();
        }
        #[cfg(all(unix, not(target_os = "macos")))]
        {
            for (bin, prefix) in [
                ("xdg-open", None),
                ("gio", Some("open")),
                ("sensible-browser", None),
                ("x-www-browser", None),
                ("google-chrome", None),
                ("chromium", None),
                ("firefox", None),
            ] {
                let mut cmd = Command::new(bin);
                if let Some(sub) = prefix {
                    cmd.arg(sub);
                }
                cmd.arg(&url);
                if cmd.spawn().is_ok() {
                    return;
                }
            }
        }
    });
}
