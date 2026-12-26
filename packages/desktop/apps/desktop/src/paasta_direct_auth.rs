//! Standalone pure-Rust PaastaCloud authentication and usage adapter.
//!
//! Used automatically on Windows, macOS, and Linux when the desktop binary is
//! launched directly (without the Node launcher's `--paasta-native-panel-ipc`).
//! Shares the exact same `~/.paastacode/account.json` session format as the
//! Node launcher (Windows DPAPI `CurrentUser` encryption; Unix `0o600` JSON)
//! and never logs or echoes tokens, API keys, or decrypted credentials.

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, SyncSender};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::paasta_panel_stdio::{Account, Action, NativePanel, Reply, Usage};

const DEFAULT_ORIGIN: &str = "https://console.paasta.cloud";
const CLIENT_ID: &str = "paastacode";
const CLIENT_NAME: &str = "PaastaCode";
const MAX_SAFE_INT: u64 = 9_007_199_254_740_991;
const HTTP_TIMEOUT_SECS: u64 = 15;
const POLL_INTERVAL_MS: u64 = 3_000;
const OFFER_TTL_MS: u64 = 40_000;

#[derive(Clone, Serialize, Deserialize)]
struct Credentials {
    origin: String,
    token: String,
    #[serde(rename = "aiKey", skip_serializing_if = "Option::is_none")]
    ai_key: Option<String>,
    #[serde(rename = "dailyLimitToman", skip_serializing_if = "Option::is_none")]
    daily_limit_toman: Option<Value>,
}

struct DeviceFlow {
    code: String,
    expires_at: Instant,
    next_poll: Instant,
}

struct WorkerState {
    origin: String,
    credentials: Option<Credentials>,
    loaded_from_disk: bool,
    device: Option<DeviceFlow>,
    cached_usage: Option<Usage>,
}

pub(crate) fn start(wake: rune::Waker) -> Option<NativePanel> {
    let (tx, rx) = mpsc::sync_channel(4);
    let (reply_tx, reply_rx) = mpsc::sync_channel(4);
    let ready = Arc::new(AtomicBool::new(false));
    let worker_ready = ready.clone();
    std::thread::Builder::new()
        .name("paasta-direct-auth".into())
        .spawn(move || {
            run(rx, reply_tx, &worker_ready, wake.as_ref());
            worker_ready.store(false, Ordering::Release);
            wake();
        })
        .ok()?;
    Some(NativePanel::from_parts(tx, reply_rx, ready))
}

fn origin() -> String {
    std::env::var("PAASTACODE_CONSOLE")
        .ok()
        .map(|s| s.trim().trim_end_matches('/').to_owned())
        .filter(|s| {
            s.starts_with("https://")
                || s.starts_with("http://127.0.0.1")
                || s.starts_with("http://localhost")
        })
        .unwrap_or_else(|| DEFAULT_ORIGIN.to_owned())
}

fn account_path() -> Option<PathBuf> {
    if let Some(home) = std::env::var_os("PAASTACODE_HOME") {
        if !home.is_empty() {
            return Some(PathBuf::from(home).join("account.json"));
        }
    }
    let home = std::env::var_os("USERPROFILE")
        .filter(|v| !v.is_empty())
        .or_else(|| std::env::var_os("HOME").filter(|v| !v.is_empty()))?;
    Some(PathBuf::from(home).join(".paastacode").join("account.json"))
}

fn dpapi_transform(input: &[u8], decode: bool) -> Option<Vec<u8>> {
    #[cfg(windows)]
    {
        use std::io::Write;
        use std::os::windows::process::CommandExt;
        use std::process::{Command, Stdio};

        let op = if decode { "Unprotect" } else { "Protect" };
        let script = format!(
            "Add-Type -AssemblyName System.Security; \
             $b=[Convert]::FromBase64String([Console]::In.ReadToEnd()); \
             $o=[Security.Cryptography.ProtectedData]::{op}($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser); \
             [Console]::Out.Write([Convert]::ToBase64String($o))"
        );
        let mut child = Command::new("powershell.exe")
            .args(["-NoProfile", "-NonInteractive", "-Command", &script])
            .creation_flags(0x0800_0000)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .ok()?;
        let encoded = base64::engine::general_purpose::STANDARD.encode(input);
        if let Some(mut stdin) = child.stdin.take() {
            stdin.write_all(encoded.as_bytes()).ok()?;
        }
        let output = child.wait_with_output().ok()?;
        if !output.status.success() {
            return None;
        }
        let trimmed = std::str::from_utf8(&output.stdout).ok()?.trim();
        base64::engine::general_purpose::STANDARD.decode(trimmed).ok()
    }
    #[cfg(not(windows))]
    {
        let _ = decode;
        Some(input.to_vec())
    }
}

fn load_credentials(expected_origin: &str) -> Option<Credentials> {
    let path = account_path()?;
    let raw = std::fs::read(&path).ok()?;
    let json_bytes = if cfg!(windows) {
        dpapi_transform(&raw, true)?
    } else {
        raw
    };
    let creds: Credentials = serde_json::from_slice(&json_bytes).ok()?;
    if creds.origin.trim_end_matches('/') != expected_origin {
        return None;
    }
    if !is_valid_token(&creds.token) {
        return None;
    }
    Some(creds)
}

fn save_credentials(creds: &Credentials) -> bool {
    let Some(path) = account_path() else { return false };
    if let Some(parent) = path.parent() {
        if std::fs::create_dir_all(parent).is_err() {
            return false;
        }
    }
    let Ok(json_bytes) = serde_json::to_vec(creds) else { return false };
    let Some(stored_bytes) = dpapi_transform(&json_bytes, false) else { return false };
    let tmp = path.with_extension(format!("json.{}.tmp", std::process::id()));
    if std::fs::write(&tmp, &stored_bytes).is_err() {
        let _ = std::fs::remove_file(&tmp);
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&tmp, std::fs::Permissions::from_mode(0o600));
    }
    let ok = std::fs::rename(&tmp, &path).is_ok();
    if !ok {
        let _ = std::fs::remove_file(&tmp);
    }
    ok
}

fn is_valid_token(token: &str) -> bool {
    let Some(rest) = token.strip_prefix("paasta_") else { return false };
    rest.len() == 43
        && rest
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'_' | b'-'))
}

fn make_agent() -> ureq::Agent {
    let config = net_trust::agent_config()
        .timeout_global(Some(Duration::from_secs(HTTP_TIMEOUT_SECS)))
        .max_redirects(0)
        .http_status_as_error(false)
        .build();
    net_trust::build_agent(config)
}

enum HttpResult {
    Ok(u16, Value),
    NetworkError,
}

fn request_json(
    agent: &ureq::Agent,
    method: &str,
    url: &str,
    bearer: Option<&str>,
    body: Option<&Value>,
) -> HttpResult {
    let resp = match method {
        "POST" => {
            let mut req = agent.post(url).header("Content-Type", "application/json");
            if let Some(tok) = bearer {
                req = req.header("Authorization", &format!("Bearer {tok}"));
            }
            let payload = body
                .and_then(|v| serde_json::to_string(v).ok())
                .unwrap_or_else(|| "{}".to_owned());
            req.send(&payload)
        }
        _ => {
            let mut req = agent.get(url);
            if let Some(tok) = bearer {
                req = req.header("Authorization", &format!("Bearer {tok}"));
            }
            req.call()
        }
    };
    let Ok(mut resp) = resp else {
        return HttpResult::NetworkError;
    };
    let status = resp.status().as_u16();
    let Ok(text) = resp.body_mut().read_to_string() else {
        return HttpResult::NetworkError;
    };
    let parsed = serde_json::from_str::<Value>(&text).unwrap_or(Value::Null);
    HttpResult::Ok(status, parsed)
}

fn parse_balance_toman(value: &Value) -> Option<u64> {
    if let Some(n) = value.as_u64() {
        return (n <= MAX_SAFE_INT).then_some(n);
    }
    if let Some(f) = value.as_f64() {
        if f.is_finite() && f >= 0.0 && f <= MAX_SAFE_INT as f64 {
            return Some(f.floor() as u64);
        }
    }
    if let Some(s) = value.as_str() {
        let digits: String = s.chars().filter(|c| c.is_ascii_digit()).collect();
        if let Ok(n) = digits.parse::<u64>() {
            return (n <= MAX_SAFE_INT).then_some(n);
        }
    }
    None
}

fn sanitize_name(raw: Option<&str>) -> Option<String> {
    let n = raw?;
    if n.trim().is_empty() || n.chars().count() > 80 {
        return None;
    }
    if n.chars()
        .any(|c| c.is_control() || matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}'))
    {
        return None;
    }
    Some(n.trim().to_owned())
}

fn parse_usage_from_subscription(sub: &Value) -> Option<Usage> {
    let credits = &sub["current"]["credits"];
    let window = |v: &Value| -> Option<(f64, f64)> {
        let left = v["remaining"].as_f64()?;
        let total = v["total"].as_f64()?;
        (left.is_finite() && total.is_finite() && 0.0 <= left && left <= total && total <= 1_000_000_000.0)
            .then_some((left, total))
    };
    let burst_seconds = sub["current"]["plan"]["burstSeconds"].as_u64();
    let five_hour = burst_seconds == Some(18_000);
    let burst = window(&credits["burst"]);
    let week = window(&credits["week"]);
    if burst.is_none() && week.is_none() && !five_hour {
        return None;
    }
    Some(Usage { five_hour, burst, week })
}

fn now_ms() -> Option<u64> {
    let elapsed = SystemTime::now().duration_since(UNIX_EPOCH).ok()?;
    u64::try_from(elapsed.as_millis()).ok()
}

fn reply_simple(action: Action, status: &str) -> Reply {
    Reply {
        action,
        status: status.to_owned(),
        poll_after_ms: None,
        account: None,
        usage: None,
        activation_offer_expires_ms: None,
    }
}

fn ensure_loaded(state: &mut WorkerState) {
    if !state.loaded_from_disk {
        state.loaded_from_disk = true;
        state.credentials = load_credentials(&state.origin);
    }
}

fn handle_refresh_account(state: &mut WorkerState, agent: &ureq::Agent) -> Reply {
    ensure_loaded(state);
    let Some(token) = state.credentials.as_ref().map(|c| c.token.clone()) else {
        state.cached_usage = None;
        return reply_simple(Action::RefreshAccount, "account-not-ready");
    };
    let sub_url = format!("{}/api/paastacode/subscription", state.origin);
    match request_json(agent, "GET", &sub_url, Some(&token), None) {
        HttpResult::Ok(200, sub) => {
            state.cached_usage = parse_usage_from_subscription(&sub);
            if let Some(name) = sanitize_name(sub["account"]["name"].as_str()) {
                let balance_toman = parse_balance_toman(&sub["account"]["balanceToman"]);
                return Reply {
                    action: Action::RefreshAccount,
                    status: "account-ready".to_owned(),
                    poll_after_ms: None,
                    account: Some(Account { name, balance_toman }),
                    usage: None,
                    activation_offer_expires_ms: None,
                };
            }
        }
        HttpResult::Ok(401 | 403, _) => {
            state.cached_usage = None;
            return reply_simple(Action::RefreshAccount, "account-not-ready");
        }
        HttpResult::NetworkError => {
            state.cached_usage = None;
            return reply_simple(Action::RefreshAccount, "account-unavailable");
        }
        _ => {}
    }
    let id_url = format!("{}/api/paastacode/identity", state.origin);
    match request_json(agent, "GET", &id_url, Some(&token), None) {
        HttpResult::Ok(200, id) => {
            let name = sanitize_name(id["name"].as_str())
                .or_else(|| sanitize_name(id["email"].as_str()));
            if let Some(name) = name {
                let balance_toman = parse_balance_toman(&id["balanceToman"]);
                return Reply {
                    action: Action::RefreshAccount,
                    status: "account-ready".to_owned(),
                    poll_after_ms: None,
                    account: Some(Account { name, balance_toman }),
                    usage: None,
                    activation_offer_expires_ms: None,
                };
            }
            reply_simple(Action::RefreshAccount, "account-not-ready")
        }
        HttpResult::Ok(401 | 403, _) => reply_simple(Action::RefreshAccount, "account-not-ready"),
        _ => reply_simple(Action::RefreshAccount, "account-unavailable"),
    }
}

fn handle_refresh_usage(state: &mut WorkerState, agent: &ureq::Agent) -> Reply {
    if let Some(cached) = state.cached_usage.take() {
        return Reply {
            action: Action::RefreshUsage,
            status: "usage-ready".to_owned(),
            poll_after_ms: None,
            account: None,
            usage: Some(cached),
            activation_offer_expires_ms: None,
        };
    }
    ensure_loaded(state);
    let Some(token) = state.credentials.as_ref().map(|c| c.token.clone()) else {
        return reply_simple(Action::RefreshUsage, "account-not-ready");
    };
    let sub_url = format!("{}/api/paastacode/subscription", state.origin);
    match request_json(agent, "GET", &sub_url, Some(&token), None) {
        HttpResult::Ok(200, sub) => Reply {
            action: Action::RefreshUsage,
            status: "usage-ready".to_owned(),
            poll_after_ms: None,
            account: None,
            usage: parse_usage_from_subscription(&sub),
            activation_offer_expires_ms: None,
        },
        _ => reply_simple(Action::RefreshUsage, "usage-unavailable"),
    }
}

fn handle_start_auth(state: &mut WorkerState, agent: &ureq::Agent) -> Reply {
    let url = format!("{}/api/cli/device", state.origin);
    let body = serde_json::json!({
        "clientId": CLIENT_ID,
        "clientName": CLIENT_NAME,
    });
    let HttpResult::Ok(200, result) = request_json(agent, "POST", &url, None, Some(&body)) else {
        return reply_simple(Action::StartAuthentication, "auth-unavailable");
    };
    if result["clientId"].as_str() != Some(CLIENT_ID) {
        return reply_simple(Action::StartAuthentication, "auth-unavailable");
    }
    let Some(device_code) = result["deviceCode"].as_str().filter(|s| !s.is_empty()) else {
        return reply_simple(Action::StartAuthentication, "auth-unavailable");
    };
    let Some(verify_uri) = result["verificationUriComplete"].as_str() else {
        return reply_simple(Action::StartAuthentication, "auth-unavailable");
    };
    let expected_prefix = format!("{}/cli/authorize", state.origin);
    if !verify_uri.starts_with(&expected_prefix) {
        return reply_simple(Action::StartAuthentication, "auth-unavailable");
    }
    let expires_in = result["expiresIn"].as_u64().unwrap_or(300).clamp(30, 900);
    let now = Instant::now();
    state.device = Some(DeviceFlow {
        code: device_code.to_owned(),
        expires_at: now + Duration::from_secs(expires_in),
        next_poll: now + Duration::from_millis(POLL_INTERVAL_MS),
    });
    crate::paasta_cloud_cli::open_external_url(verify_uri.to_owned());
    Reply {
        action: Action::StartAuthentication,
        status: "waiting".to_owned(),
        poll_after_ms: Some(POLL_INTERVAL_MS),
        account: None,
        usage: None,
        activation_offer_expires_ms: None,
    }
}

fn handle_poll(state: &mut WorkerState, agent: &ureq::Agent) -> Reply {
    let now = Instant::now();
    let Some(device_code) = state.device.as_ref().and_then(|d| {
        (d.expires_at > now).then(|| (d.code.clone(), d.next_poll))
    }) else {
        state.device = None;
        return reply_simple(Action::Poll, "auth-expired");
    };
    if device_code.1 > now {
        let wait_ms = device_code.1.saturating_duration_since(now).as_millis() as u64;
        return Reply {
            action: Action::Poll,
            status: "waiting".to_owned(),
            poll_after_ms: Some(wait_ms.clamp(500, 5_000)),
            account: None,
            usage: None,
            activation_offer_expires_ms: None,
        };
    }
    if let Some(d) = state.device.as_mut() {
        d.next_poll = now + Duration::from_millis(POLL_INTERVAL_MS);
    }
    let url = format!("{}/api/cli/device/token", state.origin);
    let body = serde_json::json!({ "deviceCode": device_code.0 });
    match request_json(agent, "POST", &url, None, Some(&body)) {
        HttpResult::Ok(_, result) => {
            if result["error"].as_str() == Some("authorization_pending") {
                return Reply {
                    action: Action::Poll,
                    status: "waiting".to_owned(),
                    poll_after_ms: Some(POLL_INTERVAL_MS),
                    account: None,
                    usage: None,
                    activation_offer_expires_ms: None,
                };
            }
            let Some(token) = result["token"].as_str().filter(|t| is_valid_token(t)) else {
                state.device = None;
                return reply_simple(Action::Poll, "auth-failed");
            };
            let creds = Credentials {
                origin: state.origin.clone(),
                token: token.to_owned(),
                ai_key: None,
                daily_limit_toman: None,
            };
            let _ = save_credentials(&creds);
            state.credentials = Some(creds);
            state.loaded_from_disk = true;
            state.device = None;
            state.cached_usage = None;
            let status_reply = check_connection(state, agent, Action::Poll);
            if matches!(status_reply.status.as_str(), "subscription-configured" | "subscription-enable-required") {
                status_reply
            } else {
                reply_simple(Action::Poll, "signed-in")
            }
        }
        HttpResult::NetworkError => Reply {
            action: Action::Poll,
            status: "waiting".to_owned(),
            poll_after_ms: Some(POLL_INTERVAL_MS),
            account: None,
            usage: None,
            activation_offer_expires_ms: None,
        },
    }
}

fn check_connection(state: &mut WorkerState, agent: &ureq::Agent, action: Action) -> Reply {
    ensure_loaded(state);
    let Some(token) = state.credentials.as_ref().map(|c| c.token.clone()) else {
        return reply_simple(action, "account-not-ready");
    };
    let has_ai_key = state.credentials.as_ref().and_then(|c| c.ai_key.as_ref()).is_some();
    let url = format!("{}/api/paastacode/connection", state.origin);
    match request_json(agent, "GET", &url, Some(&token), None) {
        HttpResult::Ok(200, ctx) => {
            let mode = ctx["coding"]["mode"].as_str().unwrap_or("");
            if mode == "subscription" && has_ai_key {
                return reply_simple(action, "subscription-configured");
            }
            if mode == "subscription" || mode == "paused" {
                return Reply {
                    action,
                    status: "subscription-enable-required".to_owned(),
                    poll_after_ms: None,
                    account: None,
                    usage: None,
                    activation_offer_expires_ms: now_ms().map(|t| t + OFFER_TTL_MS),
                };
            }
            reply_simple(action, "subscription-configured")
        }
        HttpResult::Ok(401 | 403, _) => reply_simple(action, "account-not-ready"),
        _ => reply_simple(action, "status-unavailable"),
    }
}

fn handle_enable_subscription(state: &mut WorkerState, agent: &ureq::Agent) -> Reply {
    ensure_loaded(state);
    let Some(creds) = state.credentials.clone() else {
        return reply_simple(Action::EnableSubscription, "account-changed");
    };
    let url = format!("{}/api/paastacode/connection", state.origin);
    let empty = serde_json::json!({});
    match request_json(agent, "POST", &url, Some(&creds.token), Some(&empty)) {
        HttpResult::Ok(200, result) => {
            if let Some(key) = result["key"].as_str().filter(|k| !k.is_empty()) {
                let updated = Credentials {
                    origin: creds.origin,
                    token: creds.token,
                    ai_key: Some(key.to_owned()),
                    daily_limit_toman: result.get("dailyLimitToman").cloned(),
                };
                let _ = save_credentials(&updated);
                state.credentials = Some(updated);
                return reply_simple(Action::EnableSubscription, "subscription-configured");
            }
            reply_simple(Action::EnableSubscription, "subscription-enable-failed")
        }
        HttpResult::Ok(401 | 403, _) => reply_simple(Action::EnableSubscription, "account-changed"),
        _ => reply_simple(Action::EnableSubscription, "subscription-enable-failed"),
    }
}

fn run(actions: Receiver<Action>, replies: SyncSender<Reply>, ready: &AtomicBool, wake: &dyn Fn()) {
    let agent = make_agent();
    let mut state = WorkerState {
        origin: origin(),
        credentials: None,
        loaded_from_disk: false,
        device: None,
        cached_usage: None,
    };
    ready.store(true, Ordering::Release);
    wake();
    while let Ok(action) = actions.recv() {
        let reply = match action {
            Action::RefreshAccount => handle_refresh_account(&mut state, &agent),
            Action::RefreshUsage => handle_refresh_usage(&mut state, &agent),
            Action::StartAuthentication => handle_start_auth(&mut state, &agent),
            Action::Poll => handle_poll(&mut state, &agent),
            Action::ActivationStatus => check_connection(&mut state, &agent, Action::ActivationStatus),
            Action::EnableSubscription => handle_enable_subscription(&mut state, &agent),
            Action::Cancel => {
                state.device = None;
                break;
            }
        };
        if replies.try_send(reply).is_err() {
            break;
        }
        wake();
    }
}
