//! Standalone pure-Rust PaastaCloud authentication and usage adapter.
//!
//! Used automatically on Windows, macOS, and Linux when the desktop binary is
//! launched directly (without the Node launcher's `--paasta-native-panel-ipc`).
//! Shares the exact same `~/.paastacode/account.json` session format as the
//! Node launcher (Windows DPAPI `CurrentUser` encryption; Unix `0o600` JSON)
//! and never logs or echoes tokens, API keys, or decrypted credentials.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, SyncSender};
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use base64::Engine;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value, json};

use crate::paasta_panel_stdio::{Account, Action, NativePanel, Reply, Usage};

const DEFAULT_ORIGIN: &str = "https://console.paasta.cloud";
const CLIENT_ID: &str = "paastacode";
const CLIENT_NAME: &str = "PaastaCode";
const MAX_SAFE_INT: u64 = 9_007_199_254_740_991;
const HTTP_TIMEOUT_SECS: u64 = 20;
const MODELS_TIMEOUT_SECS: u64 = 10;
const MODELS_CACHE_TTL_SECS: u64 = 2 * 60;
const POLL_INTERVAL_MS: u64 = 1_500;
const OFFER_TTL_MS: u64 = 40_000;

static LAST_VERIFY_URL: std::sync::Mutex<Option<String>> = std::sync::Mutex::new(None);

pub(crate) fn last_verify_url() -> Option<String> {
    LAST_VERIFY_URL.lock().ok().and_then(|g| g.clone())
}

pub(crate) fn reopen_last_verify_url() {
    if let Some(url) = last_verify_url() {
        crate::paasta_cloud_cli::open_external_url(url);
    }
}

fn set_last_verify_url(url: Option<String>) {
    if let Ok(mut g) = LAST_VERIFY_URL.lock() {
        *g = url;
    }
}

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

static STARTUP_SYNC_DONE: AtomicBool = AtomicBool::new(false);
static CATALOG_SYNC_GEN: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
static LAST_SYNC_STATUS: std::sync::Mutex<Option<String>> = std::sync::Mutex::new(None);

pub(crate) fn catalog_sync_gen() -> u64 {
    CATALOG_SYNC_GEN.load(Ordering::Acquire)
}

pub(crate) fn last_sync_status() -> Option<String> {
    LAST_SYNC_STATUS.lock().ok().and_then(|g| g.clone())
}

fn set_sync_status(msg: impl Into<String>) {
    if let Ok(mut g) = LAST_SYNC_STATUS.lock() {
        *g = Some(msg.into());
    }
}

pub(crate) fn startup_sync_done() -> bool {
    STARTUP_SYNC_DONE.load(Ordering::Acquire)
}

pub(crate) fn mark_startup_sync_done() {
    STARTUP_SYNC_DONE.store(true, Ordering::Release);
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
            mark_startup_sync_done();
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

pub(crate) fn paasta_home() -> Option<PathBuf> {
    if let Some(home) = std::env::var_os("PAASTACODE_HOME") {
        if !home.is_empty() {
            return Some(PathBuf::from(home));
        }
    }
    let home = std::env::var_os("USERPROFILE")
        .filter(|v| !v.is_empty())
        .or_else(|| std::env::var_os("HOME").filter(|v| !v.is_empty()))?;
    Some(PathBuf::from(home).join(".paastacode"))
}

fn account_path() -> Option<PathBuf> {
    Some(paasta_home()?.join("account.json"))
}

pub(crate) fn engine_xdg_dir() -> Option<PathBuf> {
    Some(paasta_home()?.join("engine-xdg"))
}

pub(crate) fn engine_xdg_subdir(name: &str) -> Option<PathBuf> {
    let dir = engine_xdg_dir()?.join(name);
    let _ = std::fs::create_dir_all(&dir);
    Some(dir)
}

fn engine_config_dir() -> Option<PathBuf> {
    Some(paasta_home()?.join("engine-config"))
}

fn engine_config_path() -> Option<PathBuf> {
    Some(engine_config_dir()?.join("opencode.json"))
}

fn applied_stamp_path() -> Option<PathBuf> {
    Some(engine_config_dir()?.join("applied.stamp"))
}

pub(crate) fn read_applied_stamp() -> Option<String> {
    let text = std::fs::read_to_string(applied_stamp_path()?).ok()?;
    let trimmed = text.trim();
    (!trimmed.is_empty()).then(|| trimmed.to_owned())
}

pub(crate) fn write_applied_stamp(stamp: &str) {
    let Some(path) = applied_stamp_path() else { return };
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let tmp = path.with_extension(format!("stamp.{}.tmp", std::process::id()));
    if std::fs::write(&tmp, stamp).is_ok() {
        if std::fs::rename(&tmp, &path).is_err() {
            let _ = std::fs::remove_file(&tmp);
        }
    } else {
        let _ = std::fs::remove_file(&tmp);
    }
}

fn fnv1a_update(hash: &mut u64, bytes: &[u8]) {
    for &b in bytes {
        *hash ^= u64::from(b);
        *hash = hash.wrapping_mul(0x1000_0000_01b3);
    }
}

pub(crate) fn engine_env_stamp(env: &BTreeMap<String, String>) -> String {
    let Some(key) = env.get("PAASTA_AI_KEY").filter(|k| !k.is_empty()) else {
        return "default".to_owned();
    };
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    fnv1a_update(&mut hash, key.as_bytes());
    if let Some(api_key) = env.get("PAASTA_API_KEY").filter(|k| !k.is_empty()) {
        fnv1a_update(&mut hash, b"|api:");
        fnv1a_update(&mut hash, api_key.as_bytes());
    }
    fnv1a_update(&mut hash, b"|");
    if let Some(content) = env.get("OPENCODE_CONFIG_CONTENT") {
        fnv1a_update(&mut hash, content.as_bytes());
    } else if let Some(cfg_path) = env.get("OPENCODE_CONFIG") {
        if let Ok(bytes) = std::fs::read(cfg_path) {
            fnv1a_update(&mut hash, &bytes);
        }
    }
    format!("paasta:{hash:016x}")
}

/// Reads cached PaastaCloud models from `~/.paastacode/engine-config/opencode.json`
/// and formats `(providers_json, models_json)` matching `opencode_pickers::parse_stream`.
pub(crate) fn cached_models_payload() -> Option<(String, String)> {
    let path = engine_config_path()?;
    let raw = std::fs::read_to_string(path).ok()?;
    let doc: Value = serde_json::from_str(&raw).ok()?;
    let providers_obj = doc.get("providers")?.as_object()?;
    let mut providers_out = Vec::new();
    let mut out = Vec::new();
    for prov_id in ["paasta", "paasta-api"] {
        let Some(prov) = providers_obj.get(prov_id) else { continue };
        let Some(models_obj) = prov.get("models").and_then(Value::as_object) else { continue };
        if models_obj.is_empty() {
            continue;
        }
        let prov_name = prov
            .get("name")
            .and_then(Value::as_str)
            .unwrap_or(if prov_id == "paasta-api" {
                "Paasta Cloud API"
            } else {
                "Paasta Cloud"
            });
        providers_out.push(json!({ "id": prov_id, "name": prov_name }));
        for (key, entry) in models_obj {
            let id = entry.get("modelID").and_then(Value::as_str).unwrap_or(key.as_str());
            let name = entry.get("name").and_then(Value::as_str).unwrap_or(id);
            let caps = entry.get("capabilities").cloned().unwrap_or_else(|| json!({
                "tools": true,
                "input": ["text"],
                "output": ["text"]
            }));
            let limit = entry.get("limit").cloned().unwrap_or_else(|| json!({
                "context": 128_000,
                "output": 16_384
            }));
            let mut model_val = json!({
                "id": id,
                "providerID": prov_id,
                "name": name,
                "enabled": true,
                "capabilities": caps,
                "limit": limit,
            });
            if let Some(variants) = entry.get("variants") {
                model_val["variants"] = variants.clone();
            }
            out.push(model_val);
        }
    }
    if out.is_empty() {
        return None;
    }
    let providers_json = serde_json::to_string(&providers_out).ok()?;
    let models_json = serde_json::to_string(&out).ok()?;
    Some((providers_json, models_json))
}

fn config_is_stale(path: &Path) -> bool {
    let Ok(meta) = std::fs::metadata(path) else {
        return true;
    };
    if meta.len() < 16 {
        return true;
    }
    let Ok(modified) = meta.modified() else {
        return true;
    };
    SystemTime::now()
        .duration_since(modified)
        .map_or(true, |age| age > Duration::from_secs(MODELS_CACHE_TTL_SECS))
}

fn format_with_commas(n: u64) -> String {
    let s = n.to_string();
    let mut out = String::with_capacity(s.len() + s.len() / 3);
    for (idx, ch) in s.chars().enumerate() {
        if idx > 0 && (s.len() - idx) % 3 == 0 {
            out.push(',');
        }
        out.push(ch);
    }
    out
}

fn format_toman_short(n: f64) -> String {
    if !n.is_finite() || n <= 0.0 {
        return "0".to_owned();
    }
    if n >= 1_000_000.0 {
        let v = n / 1_000_000.0;
        let s = format!("{v:.2}");
        return format!("{}M", s.trim_end_matches('0').trim_end_matches('.'));
    }
    if n >= 1_000.0 {
        let v = n / 1_000.0;
        let s = if v >= 100.0 { format!("{v:.0}") } else { format!("{v:.1}") };
        return format!("{}K", s.trim_end_matches(".0"));
    }
    (n.round() as u64).to_string()
}

fn strip_high_usage_tag(raw: &str) -> String {
    raw.replace("· مصرف بالا", "")
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

fn json_f64(v: &Value) -> Option<f64> {
    v.as_f64()
        .or_else(|| v.as_str().and_then(|s| s.trim().parse::<f64>().ok()))
        .filter(|n| n.is_finite())
}

fn extract_credit_weights(sub: &Value) -> BTreeMap<String, f64> {
    let mut out = BTreeMap::new();
    let cw = &sub["creditWeights"];
    let obj = cw.get("weights").and_then(Value::as_object).or_else(|| cw.as_object());
    let Some(map) = obj else { return out };
    for (k, v) in map {
        if let Some(f) = json_f64(v) {
            out.insert(k.clone(), f);
        }
    }
    out
}

fn is_row_available(row: &Value) -> bool {
    if row["available"].as_bool() == Some(false) {
        return false;
    }
    if let Some(status) = row["availability"].as_str() {
        if matches!(status, "unavailable" | "disabled" | "deprecated" | "retired") {
            return false;
        }
    }
    true
}

fn build_mcp_servers() -> Map<String, Value> {
    let mut servers = Map::new();
    for m in crate::paasta_gui_settings::load_active_mcps() {
        let timeout = json!({ "startup": 6_000, "catalog": 8_000, "execution": 30_000 });
        let entry = if m.kind == "local" {
            let parts: Vec<String> = m.target.split_whitespace().map(str::to_owned).collect();
            if parts.is_empty() {
                continue;
            }
            let mut obj = json!({
                "type": "local",
                "command": parts,
                "codemode": true,
                "disabled": false,
                "timeout": timeout,
            });
            if !m.env_key.trim().is_empty() && !m.token.trim().is_empty() {
                let mut env = Map::new();
                env.insert(m.env_key.trim().to_owned(), Value::String(m.token.trim().to_owned()));
                obj["environment"] = Value::Object(env);
            }
            obj
        } else {
            let mut obj = json!({
                "type": "remote",
                "url": m.target.trim(),
                "codemode": true,
                "disabled": false,
                "timeout": timeout,
            });
            if !m.token.trim().is_empty() {
                obj["headers"] = json!({ "Authorization": format!("Bearer {}", m.token.trim()) });
            }
            obj
        };
        servers.insert(m.name, entry);
    }
    servers
}

pub(crate) fn notify_config_changed() {
    let origin = origin();
    std::thread::Builder::new()
        .name("paasta-config-refresh".into())
        .spawn(move || {
            let agent = make_agent_with_timeout(MODELS_TIMEOUT_SECS);
            let mut creds = effective_credentials(&origin);
            // If signed in with OAuth token but missing `ai_key`, provision it automatically.
            if let Some(c) = creds.clone()
                && c.ai_key.as_deref().is_none_or(str::is_empty)
                && !c.token.is_empty()
            {
                let url = format!("{}/api/paastacode/connection", c.origin.trim_end_matches('/'));
                let empty = json!({});
                match request_json(&agent, "POST", &url, Some(&c.token), Some(&empty)) {
                    HttpResult::Ok(200 | 201, result) => {
                        if let Some(key) = result["key"].as_str().filter(|k| !k.is_empty()) {
                            let updated = Credentials {
                                origin: c.origin,
                                token: c.token,
                                ai_key: Some(key.to_owned()),
                                daily_limit_toman: result.get("dailyLimitToman").cloned(),
                            };
                            let _ = save_credentials(&updated);
                            creds = Some(updated);
                        } else {
                            set_sync_status("connection response missing AI key");
                        }
                    }
                    HttpResult::Ok(status, _) => set_sync_status(format!("connection HTTP {status}")),
                    HttpResult::NetworkError => set_sync_status("connection network error"),
                }
            }
            if let Some(c) = creds {
                let _ = refresh_engine_config(&agent, &c, None, true);
                crate::servers::sidecar::restart_for_paasta();
            } else {
                set_sync_status("not signed in (no credentials)");
            }
        })
        .ok();
}

/// Switches PaastaCloud billing mode to `payg` (wallet) in the background when a user picks a paid/wallet model.
pub(crate) fn ensure_payg_mode_async() {
    let origin = origin();
    std::thread::Builder::new()
        .name("paasta-payg-switch".into())
        .spawn(move || {
            let Some(creds) = load_credentials(&origin) else { return };
            let agent = make_agent_with_timeout(HTTP_TIMEOUT_SECS);
            let url = format!("{}/api/paastacode/subscription", origin.trim_end_matches('/'));
            let HttpResult::Ok(200, sub) = request_json(&agent, "GET", &url, Some(&creds.token), None) else {
                return;
            };
            if sub["mode"].as_str() == Some("payg") {
                return;
            }
            if sub["saleEnabled"].as_bool() != Some(true) {
                return;
            }
            let Some(revision) = sub["preferencesRevision"].as_u64() else { return };
            let used = sub["paygBudget"]["usedToman"].as_u64().unwrap_or(0);
            let configured_limit = sub["paygBudget"]["limitToman"].as_u64().filter(|n| *n > 0);
            let balance = parse_balance_toman(&sub["account"]["balanceToman"]).unwrap_or(0);
            let limit = configured_limit
                .map(|l| l.max(used))
                .unwrap_or_else(|| balance.min(2_000_000).max(used));
            if limit == 0 || limit > 1_000_000_000 {
                return;
            }
            let body = json!({
                "action": "preferences",
                "mode": "payg",
                "revision": revision,
                "limitToman": limit,
            });
            let _ = request_json(&agent, "POST", &url, Some(&creds.token), Some(&body));
        })
        .ok();
}

/// Switches PaastaCloud billing mode back to `subscription` when a user explicitly picks from the Credit tab.
pub(crate) fn ensure_subscription_mode_async() {
    let origin = origin();
    std::thread::Builder::new()
        .name("paasta-sub-switch".into())
        .spawn(move || {
            let Some(creds) = load_credentials(&origin) else { return };
            let agent = make_agent_with_timeout(HTTP_TIMEOUT_SECS);
            let url = format!("{}/api/paastacode/subscription", origin.trim_end_matches('/'));
            let HttpResult::Ok(200, sub) = request_json(&agent, "GET", &url, Some(&creds.token), None) else {
                return;
            };
            if sub["mode"].as_str() == Some("subscription") {
                return;
            }
            if !sub["current"].is_object() {
                return;
            }
            let Some(revision) = sub["preferencesRevision"].as_u64() else { return };
            let body = json!({
                "action": "preferences",
                "mode": "subscription",
                "revision": revision,
            });
            let _ = request_json(&agent, "POST", &url, Some(&creds.token), Some(&body));
        })
        .ok();
}

fn effective_credentials(expected_origin: &str) -> Option<Credentials> {
    if let Some(mut creds) = load_credentials(expected_origin) {
        if creds.ai_key.as_deref().is_none_or(str::is_empty) {
            if let Some(saved_key) = crate::paasta_gui_settings::read_saved_api_key() {
                creds.ai_key = Some(saved_key);
            }
        }
        return Some(creds);
    }
    let saved_key = crate::paasta_gui_settings::read_saved_api_key()?;
    Some(Credentials {
        origin: expected_origin.to_owned(),
        token: String::new(),
        ai_key: Some(saved_key),
        daily_limit_toman: None,
    })
}

/// Official PaastaCloud blended cost formula (`ai-coding` docs: 90% input / 10% output).
fn model_blended_cost(row: &Value) -> Option<f64> {
    let in_cost = json_f64(&row["input_toman_per_million"]).filter(|n| *n >= 0.0)?;
    let out_cost = json_f64(&row["output_toman_per_million"]).filter(|n| *n >= 0.0).unwrap_or(0.0);
    let blended = 0.9 * in_cost + 0.1 * out_cost;
    (blended.is_finite() && blended >= 0.0).then_some(blended)
}

fn build_chat_model_entry(
    row: &Value,
    weights: &BTreeMap<String, f64>,
    from_coding_sub: bool,
) -> Option<(String, Value)> {
    if !is_row_available(row) {
        return None;
    }
    let id = row["id"].as_str().filter(|s| !s.is_empty())?;
    if matches!(row["endpoint"].as_str(), Some("decisions" | "image" | "video" | "audio" | "rerank" | "embedding")) {
        return None;
    }
    let base_name = strip_high_usage_tag(row["name"].as_str().unwrap_or(id));
    let base_name = if base_name.is_empty() { id.to_owned() } else { base_name };
    let is_free = row["customer_free"].as_bool() == Some(true) || id.ends_with(":free");
    // `codingSubscription: true` means included in the AI Coding subscription quota.
    // `subscription_rate` only flags special high-usage rate models, NOT wallet billing.
    let is_coding_sub = !is_free && (from_coding_sub || row["codingSubscription"].as_bool() == Some(true));
    let mut badges = Vec::new();
    if is_coding_sub {
        if let Some(&w) = weights.get(id) {
            badges.push(format!("{w}x"));
        }
    }
    let in_cost = json_f64(&row["input_toman_per_million"]).unwrap_or(0.0);
    let out_cost = json_f64(&row["output_toman_per_million"]).unwrap_or(0.0);
    if is_free {
        badges.push("رایگان".to_owned());
    } else if in_cost > 0.0 {
        let out_val = if out_cost > 0.0 { out_cost } else { 0.0 };
        badges.push(format!("1M: {}/{}", format_toman_short(in_cost), format_toman_short(out_val)));
    }
    if is_free {
        // Already badged as free above.
    } else if is_coding_sub {
        badges.push("اشتراکی".to_owned());
    } else {
        badges.push("کیف پول".to_owned());
    }
    let display = if badges.is_empty() {
        base_name
    } else {
        format!("{base_name} || {}", badges.join(" · "))
    };
    // Trust live input_modalities verbatim — do not fabricate image support for text/file-only models.
    let mut input_mods = Vec::new();
    if let Some(arr) = row["input_modalities"].as_array() {
        for item in arr {
            let mapped = match item.as_str() {
                Some("file" | "pdf") => Some("pdf"),
                Some("text") => Some("text"),
                Some("image") => Some("image"),
                Some("audio") => Some("audio"),
                Some("video") => Some("video"),
                _ => None,
            };
            if let Some(m) = mapped {
                if !input_mods.iter().any(|x| x == m) {
                    input_mods.push(m.to_owned());
                }
            }
        }
    }
    if !input_mods.iter().any(|x| x == "text") {
        input_mods.insert(0, "text".to_owned());
    }
    let raw_ctx = json_f64(&row["context_length"]).unwrap_or(0.0);
    let advertised_ctx = if raw_ctx > 4096.0 { raw_ctx.floor() as u64 } else { 131_072 };
    let eco_cap = crate::paasta_gui_settings::load_token_opt().eco_context_cap;
    let ctx = if is_coding_sub && eco_cap {
        if id == "qwen/qwen4-35b-a3b" {
            // Live diagnostics: qwen/qwen4-35b-a3b rejects >111K-201K tokens after tool results with HTTP 400.
            advertised_ctx.min(112_000)
        } else {
            // Prevents 264K+ sessions from blowing up 5h burst credit reservation (HTTP 429 subscription_burst).
            advertised_ctx.min(192_000)
        }
    } else {
        advertised_ctx
    };
    let raw_out = json_f64(&row["max_output_tokens"]).unwrap_or(0.0);
    let max_out = ctx.min(if raw_out >= 1024.0 {
        raw_out.floor() as u64
    } else {
        16_384
    });
    let supports_tools = row["supported_parameters"]
        .as_array()
        .map_or(true, |arr| arr.is_empty() || arr.iter().any(|v| v.as_str() == Some("tools")));
    let supports_reasoning = row["supported_parameters"]
        .as_array()
        .is_some_and(|arr| {
            arr.iter().any(|v| matches!(v.as_str(), Some("reasoning_effort" | "reasoning")))
        });
    let mut entry = json!({
        "modelID": id,
        "name": display,
        "capabilities": {
            "tools": supports_tools,
            "input": input_mods,
            "output": ["text"],
        },
        "limit": {
            "context": ctx,
            "output": max_out,
        },
    });
    if supports_reasoning {
        entry["variants"] = json!([
            { "id": "low", "body": { "reasoning_effort": "low" } },
            { "id": "medium", "body": { "reasoning_effort": "medium" } },
            { "id": "high", "body": { "reasoning_effort": "high" } },
        ]);
    }
    Some((id.to_owned(), entry))
}

fn build_engine_config(
    agent: &ureq::Agent,
    creds: &Credentials,
    sub_hint: Option<&Value>,
) -> Option<(Value, usize)> {
    let ai_key = creds.ai_key.as_deref().filter(|k| !k.is_empty())?;
    let ai_base = format!("{}/api/ai/v1", creds.origin.trim_end_matches('/'));
    let conn_json = if creds.token.is_empty() {
        None
    } else {
        let conn_url = format!("{}/api/paastacode/connection", creds.origin.trim_end_matches('/'));
        match request_json(agent, "GET", &conn_url, Some(&creds.token), None) {
            HttpResult::Ok(200, conn) => Some(conn),
            _ => None,
        }
    };
    let mut weights = conn_json.as_ref().map(extract_credit_weights).unwrap_or_default();
    if weights.is_empty() && !creds.token.is_empty() {
        weights = if let Some(sub) = sub_hint {
            extract_credit_weights(sub)
        } else {
            let sub_url = format!("{}/api/paastacode/subscription", creds.origin.trim_end_matches('/'));
            match request_json(agent, "GET", &sub_url, Some(&creds.token), None) {
                HttpResult::Ok(200, sub) => extract_credit_weights(&sub),
                _ => BTreeMap::new(),
            }
        };
    }

    let mut models = Map::new();
    let mut first_chat: Option<String> = None;
    let mut count = 0usize;

    // 1) Chat & Agent models — prefer live connection.models (AI Coding subscription, 18 models)
    let conn_models: Vec<Value> = conn_json
        .as_ref()
        .and_then(|c| c["models"].as_array())
        .cloned()
        .unwrap_or_default();
    let from_coding_sub = !conn_models.is_empty();
    let mut chat_rows = conn_models;
    if chat_rows.is_empty() {
        if let HttpResult::Ok(200, data) =
            request_json(agent, "GET", &format!("{ai_base}/models"), Some(ai_key), None)
        {
            chat_rows = data["data"].as_array().cloned().unwrap_or_default();
        }
    }
    chat_rows.sort_by(|a, b| {
        let ca = model_blended_cost(a).unwrap_or(9e12);
        let cb = model_blended_cost(b).unwrap_or(9e12);
        ca.total_cmp(&cb)
    });
    for row in &chat_rows {
        let Some((id, entry)) = build_chat_model_entry(row, &weights, from_coding_sub) else {
            continue;
        };
        if models.contains_key(&id) {
            continue;
        }
        if first_chat.is_none() {
            first_chat = Some(id.clone());
        }
        models.insert(id, entry);
        count += 1;
    }

    // 2) Image generation models
    if let HttpResult::Ok(200, data) =
        request_json(agent, "GET", &format!("{ai_base}/images"), Some(ai_key), None)
    {
        let rows = data["data"]
            .as_array()
            .or_else(|| data["models"].as_array())
            .cloned()
            .unwrap_or_default();
        for row in rows {
            if !is_row_available(&row) {
                continue;
            }
            let Some(id) = row["id"].as_str().or_else(|| row["model"].as_str()).filter(|s| !s.is_empty()) else {
                continue;
            };
            if models.contains_key(id) {
                continue;
            }
            let clean_name = row["name"].as_str().unwrap_or(id).trim();
            let raw_price = json_f64(&row["price_toman_per_image"]).unwrap_or(0.0);
            let s = id.to_ascii_lowercase();
            let est: u64 = if ["flash", "lite", "fast", "mini", "turbo", "schnell", "klein", "nano"]
                .iter()
                .any(|k| s.contains(k))
            {
                3_200
            } else if ["ultra", "pro", "max", "master", "prime", "hd", "4k"]
                .iter()
                .any(|k| s.contains(k))
            {
                14_500
            } else if ["flux", "recraft", "ideogram", "gpt-image", "imagen", "gemini", "seedream", "qwen"]
                .iter()
                .any(|k| s.contains(k))
            {
                7_500
            } else {
                5_500
            };
            let price_label = if raw_price.is_finite() && raw_price > 0.0 {
                format!("هر تصویر: {} تومان · کیف پول", format_with_commas(raw_price.round() as u64))
            } else {
                format!("هر تصویر: ≈ {} تومان (حدودی) · کیف پول", format_with_commas(est))
            };
            let mut img_mods = vec!["text".to_owned()];
            if row["input_modalities"]
                .as_array()
                .is_some_and(|a| a.iter().any(|v| v.as_str() == Some("image")))
            {
                img_mods.push("image".to_owned());
            }
            models.insert(
                id.to_owned(),
                json!({
                    "modelID": id,
                    "name": format!("{clean_name} || {price_label}"),
                    "capabilities": { "tools": false, "input": img_mods, "output": ["image"] },
                    "limit": { "context": 16_384, "output": 4_096 },
                }),
            );
            count += 1;
        }
    }

    // 3) Video generation models
    if let HttpResult::Ok(200, data) =
        request_json(agent, "GET", &format!("{ai_base}/videos/models"), Some(ai_key), None)
    {
        let rows = data["data"]
            .as_array()
            .or_else(|| data["models"].as_array())
            .cloned()
            .unwrap_or_default();
        for row in rows {
            if !is_row_available(&row) {
                continue;
            }
            let Some(id) = row["id"].as_str().or_else(|| row["model"].as_str()).filter(|s| !s.is_empty()) else {
                continue;
            };
            if models.contains_key(id) {
                continue;
            }
            let clean_name = row["name"].as_str().unwrap_or(id).trim();
            let min_sec = row["video_tariffs"].as_array().and_then(|arr| {
                arr.iter()
                    .filter_map(|t| {
                        json_f64(&t["tomanPerSecond"])
                            .or_else(|| json_f64(&t["toman_per_second"]))
                            .filter(|n| *n > 0.0)
                    })
                    .min_by(f64::total_cmp)
            });
            let raw_sec = json_f64(&row["toman_per_second"])
                .or_else(|| json_f64(&row["video_tariff"]["tomanPerSecond"]))
                .or(min_sec)
                .unwrap_or(0.0);
            let s = id.to_ascii_lowercase();
            let est: u64 = if ["lite", "fast", "turbo", "flash", "mini", "draft"]
                .iter()
                .any(|k| s.contains(k))
            {
                9_500
            } else if ["veo", "sora", "kling", "runway", "hailuo", "pika", "pro", "ultra", "max"]
                .iter()
                .any(|k| s.contains(k))
                || (s.contains("wan") && s.contains("prime"))
            {
                26_000
            } else {
                16_500
            };
            let price_label = if raw_sec.is_finite() && raw_sec > 0.0 {
                format!("هر ثانیه: {} تومان · کیف پول", format_with_commas(raw_sec.round() as u64))
            } else {
                format!("هر ثانیه: ≈ {} تومان (حدودی) · کیف پول", format_with_commas(est))
            };
            let mut vid_mods = vec!["text".to_owned()];
            if row["input_modalities"]
                .as_array()
                .is_some_and(|a| a.iter().any(|v| v.as_str() == Some("image")))
            {
                vid_mods.push("image".to_owned());
            }
            models.insert(
                id.to_owned(),
                json!({
                    "modelID": id,
                    "name": format!("{clean_name} || {price_label}"),
                    "capabilities": { "tools": false, "input": vid_mods, "output": ["video"] },
                    "limit": { "context": 16_384, "output": 4_096 },
                }),
            );
            count += 1;
        }
    }

    // 4) Optional separate Console AI API key (`api-key.txt`): unlocks the full 374-model PAYG/free catalog
    // alongside the 18-model AI Coding subscription key.
    let mut api_models = Map::new();
    if let Some(saved_key) = crate::paasta_gui_settings::read_saved_api_key().filter(|k| k != ai_key) {
        if let HttpResult::Ok(200, data) =
            request_json(agent, "GET", &format!("{ai_base}/models"), Some(&saved_key), None)
        {
            let mut api_rows = data["data"].as_array().cloned().unwrap_or_default();
            api_rows.sort_by(|a, b| {
                let ca = model_blended_cost(a).unwrap_or(9e12);
                let cb = model_blended_cost(b).unwrap_or(9e12);
                ca.total_cmp(&cb)
            });
            for row in &api_rows {
                let Some((id, entry)) = build_chat_model_entry(row, &BTreeMap::new(), false) else {
                    continue;
                };
                if api_models.contains_key(&id) {
                    continue;
                }
                api_models.insert(id, entry);
                count += 1;
            }
        }
    }

    if count == 0 {
        set_sync_status("PaastaCloud API returned 0 available models");
        return None;
    }
    set_sync_status(format!(
        "Synced {count} PaastaCloud models (coding={from_coding_sub}, wallet_api={})",
        api_models.len()
    ));

    let default_id = ["qwen/qwen4-35b-a3b", "minimax/minimax-m3.1-flash", "deepseek/deepseek-v4.1-flash-1214"]
        .into_iter()
        .find(|id| models.contains_key(*id))
        .map(str::to_owned)
        .or(first_chat);

    // Never persist raw API keys on disk; reference them via `{env:...}`.
    let mut providers = json!({
        "paasta": {
            "name": "Paasta Cloud",
            "package": "@opencode/ai/providers/openai-compatible",
            "env": ["PAASTA_AI_KEY"],
            "settings": {
                "baseURL": ai_base,
                "apiKey": "{env:PAASTA_AI_KEY}",
                "encoding": "none",
            },
            "models": models,
        }
    });
    let mut policies = vec![
        json!({ "action": "provider.use", "resource": "*", "effect": "deny" }),
        json!({ "action": "provider.use", "resource": "paasta", "effect": "allow" }),
    ];
    if !api_models.is_empty() {
        providers["paasta-api"] = json!({
            "name": "Paasta Cloud API",
            "package": "@opencode/ai/providers/openai-compatible",
            "env": ["PAASTA_API_KEY"],
            "settings": {
                "baseURL": ai_base,
                "apiKey": "{env:PAASTA_API_KEY}",
                "encoding": "none",
            },
            "models": api_models,
        });
        policies.push(json!({ "action": "provider.use", "resource": "paasta-api", "effect": "allow" }));
    }
    let mcp_servers = build_mcp_servers();
    let token_opt = crate::paasta_gui_settings::load_token_opt();
    let buffer_str = format!("{}%", token_opt.buffer_pct.clamp(10, 50));
    let mut instructions: Vec<String> = Vec::new();
    if let Some(cfg_dir) = engine_config_dir() {
        let _ = std::fs::create_dir_all(&cfg_dir);
        let lang_path = cfg_dir.join("paasta-lang-fa.md");
        let lang_rules = "\
# PaastaCode Rules\n\
- Identity: **PaastaCode (پاستاکد)**, never OpenCode.\n\
- Language: Reply strictly in Persian when the user writes Persian (progress, questions, summaries). Keep code, paths, identifiers, and CLI commands in Latin.\n\
- Paid/Media delegation: Before invoking another paid or media PaastaCloud model (image/video/subagent), ask via `question` naming model ID and billing (`کریدیت` vs `کیف پول`).\n\
- Compaction checkpoint (dense, no raw logs): 1. Goal & constraints 2. Done (`path:line`) 3. Errors & proven causes 4. Next step.\n";
        if std::fs::write(&lang_path, lang_rules).is_ok() {
            instructions.push(lang_path.to_string_lossy().into_owned());
        }
        // Built-in OpenResearch-inspired literature & experiment workflow skill (MIT).
        let skill_dir = cfg_dir.join("skills").join("openresearch");
        if std::fs::create_dir_all(&skill_dir).is_ok() {
            let skill_path = skill_dir.join("SKILL.md");
            let skill_md = "---\nname: openresearch\ndescription: پژوهش ساختارمند، مرور مقالات، فرضیه‌سازی، اجرای آزمایش محلی و گزارش مستند\n---\n\n<!-- paastacode-managed:v2 -->\n# پژوهش علمی و فنی (OpenResearch)\n\n\
1. مرور منابع معتبر با جست‌وجوی وب و لینک دقیق.\n\
2. فرضیه و معیار سنجش قابل‌آزمون.\n\
3. آزمایش محلی قابل‌تکرار و نقل فقط اعداد واقعی.\n\
4. گزارش فارسی کوتاه و مستند با محدودیت‌ها و گام بعدی.\n";
            let needs_write = std::fs::read_to_string(&skill_path)
                .map(|c| {
                    c.starts_with("<!-- paastacode-managed:")
                        || (c.contains("<!-- paastacode-managed:") && !c.contains("<!-- paastacode-managed:v2 -->"))
                })
                .unwrap_or(true);
            if needs_write {
                let _ = std::fs::write(&skill_path, skill_md);
            }
        }
        // Built-in multi-model helper & parallel delegation skill.
        let helper_skill_dir = cfg_dir.join("skills").join("paasta-multi-model");
        if std::fs::create_dir_all(&helper_skill_dir).is_ok() {
            let helper_path = helper_skill_dir.join("SKILL.md");
            let helper_md = "---\nname: paasta-multi-model\ndescription: درخواست اجازه پیش از استفاده از مدل‌های دیگر پاستاکلود (تصویرساز، ویدیوساز یا عامل کمکی)\n---\n\n<!-- paastacode-managed:v2 -->\n# استفاده از مدل‌های کمکی پاستاکلود\n\n\
1. قبل از فراخوانی مدل دیگر پاستاکلود (تصویرساز، ویدیوساز یا عامل کمکی)، با `question` اجازه بگیر و نام دقیق مدل + نوع مصرف (**کریدیت** یا **کیف پول**) + دلیل را بنویس.\n\
2. روی اشتراک پایهٔ کدنویسی پاستا سقف هم‌زمانی ممکن است **۱** باشد؛ اگر خطای `subscription_concurrency` گرفتی، عامل‌ها را **ترتیبی** اجرا کن.\n";
            let needs_write = std::fs::read_to_string(&helper_path)
                .map(|c| {
                    c.starts_with("<!-- paastacode-managed:")
                        || (c.contains("<!-- paastacode-managed:") && !c.contains("<!-- paastacode-managed:v2 -->"))
                })
                .unwrap_or(true);
            if needs_write {
                let _ = std::fs::write(&helper_path, helper_md);
            }
        }
    }
    let mut config = json!({
        "providers": providers,
        "policies": policies,
        "update": "disable",
        "share": "disabled",
        "tool_output": {
            "max_lines": 200,
            "max_bytes": 16384,
        },
        "compaction": {
            "auto": token_opt.auto_compact,
            "background": token_opt.background_compact,
            "buffer": buffer_str,
            "keep": {
                "tokens": token_opt.keep_tokens,
            }
        },
    });
    if token_opt.web_search_auto {
        config["websearch"] = json!({ "provider": "random" });
    }
    if !instructions.is_empty() {
        config["instructions"] = json!(instructions);
    }
    if !mcp_servers.is_empty() {
        config["mcp"] = json!({ "servers": mcp_servers });
    }
    if let Some(def) = default_id {
        let model_ref = format!("paasta/{def}");
        let title_ref = if models.contains_key("qwen/qwen3.8-flash") {
            "paasta/qwen/qwen3.8-flash".to_owned()
        } else if models.contains_key("qwen/qwen4-35b-a3b") {
            "paasta/qwen/qwen4-35b-a3b".to_owned()
        } else {
            model_ref.clone()
        };
        // NEVER pin compaction to `qwen/qwen4-35b-a3b` — it rejects large tool-heavy histories
        // with HTTP 400 `provider_rejected`, causing "فشرده‌سازی نشست ناموفق بود".
        let compaction_ref = ["minimax/minimax-m3.1-flash", "z-ai/glm-5.3-flashx", "minimax/minimax-m3", "qwen/qwen3.8-flash"]
            .into_iter()
            .find(|id| models.contains_key(*id))
            .map(|id| format!("paasta/{id}"))
            .unwrap_or_else(|| model_ref.clone());
        config["model"] = Value::String(model_ref);
        config["agents"] = json!({
            "title": { "model": title_ref },
            "compaction": { "model": compaction_ref },
        });
    }
    Some((config, count))
}

fn save_engine_config(config: &Value) -> bool {
    let Some(path) = engine_config_path() else { return false };
    if let Some(parent) = path.parent() {
        if std::fs::create_dir_all(parent).is_err() {
            return false;
        }
    }
    let Ok(bytes) = serde_json::to_vec_pretty(config) else { return false };
    let tmp = path.with_extension(format!("json.{}.tmp", std::process::id()));
    if std::fs::write(&tmp, &bytes).is_err() {
        let _ = std::fs::remove_file(&tmp);
        return false;
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = std::fs::set_permissions(&tmp, std::fs::Permissions::from_mode(0o600));
    }
    let ok = match std::fs::rename(&tmp, &path) {
        Ok(()) => true,
        Err(_) => {
            // Windows can reject rename over an existing file while the CLI or AV holds a read handle.
            let wrote = std::fs::write(&path, &bytes).is_ok();
            let _ = std::fs::remove_file(&tmp);
            wrote
        }
    };
    if ok {
        let has_paasta_models = config
            .get("providers")
            .and_then(Value::as_object)
            .is_some_and(|provs| {
                ["paasta", "paasta-api"].iter().any(|id| {
                    provs
                        .get(*id)
                        .and_then(|p| p.get("models"))
                        .and_then(Value::as_object)
                        .is_some_and(|m| !m.is_empty())
                })
            });
        if has_paasta_models {
            CATALOG_SYNC_GEN.fetch_add(1, Ordering::Release);
        }
    }
    ok
}

fn refresh_engine_config(
    agent: &ureq::Agent,
    creds: &Credentials,
    sub_hint: Option<&Value>,
    force: bool,
) -> Option<String> {
    let path = engine_config_path()?;
    if !force && !config_is_stale(&path) {
        return None;
    }
    let (config, count) = build_engine_config(agent, creds, sub_hint)?;
    if !save_engine_config(&config) {
        return None;
    }
    eprintln!("paastacode: synced {count} live PaastaCloud models into engine config");
    serde_json::to_string(&config).ok()
}

pub(crate) fn prepare_engine_env(env: &mut BTreeMap<String, String>) {
    let expected_origin = origin();
    let creds = effective_credentials(&expected_origin);
    let ai_key = creds.as_ref().and_then(|c| c.ai_key.as_deref()).filter(|k| !k.is_empty());
    let Some(ai_key) = ai_key else {
        env.remove("PAASTA_AI_KEY");
        env.remove("PAASTA_API_KEY");
        env.remove("OPENCODE_CONFIG_CONTENT");
        // Write a locked-down engine config even before sign-in so OpenCode's default free
        // catalog (`Big Pickle`, etc.) never leaks into PaastaCode.
        if let Some(path) = engine_config_path()
            && let Some(dir) = path.parent()
        {
            let _ = std::fs::create_dir_all(dir);
            let locked = json!({
                "providers": {},
                "policies": [
                    { "action": "provider.use", "resource": "*", "effect": "deny" }
                ],
                "update": "disable",
                "share": "disabled",
            });
            if save_engine_config(&locked) {
                env.insert("OPENCODE_CONFIG".into(), path.to_string_lossy().into_owned());
                env.insert("OPENCODE_CONFIG_DIR".into(), dir.to_string_lossy().into_owned());
            }
        }
        env.insert("OPENCODE_DISABLE_MODELS_FETCH".into(), "true".into());
        env.insert("OPENCODE_DISABLE_AUTOUPDATE".into(), "true".into());
        env.insert("OPENCODE_DISABLE_CLAUDE_CODE".into(), "true".into());
        return;
    };
    let Some(path) = engine_config_path() else { return };
    let Some(dir) = path.parent() else { return };
    let mut refreshed = false;
    let missing_paasta = std::fs::read_to_string(&path)
        .map(|s| !s.contains("\"paasta\""))
        .unwrap_or(true);
    if missing_paasta || config_is_stale(&path) {
        let agent = make_agent_with_timeout(MODELS_TIMEOUT_SECS);
        if let Some(c) = creds.as_ref() {
            refreshed = refresh_engine_config(&agent, c, None, true).is_some();
        }
    }
    if !refreshed && !path.is_file() {
        return;
    }
    // Avoid `OPENCODE_CONFIG_CONTENT` — the live PaastaCloud catalog exceeds
    // Windows' 32,767-char environment variable limit (~59 KB).
    env.remove("OPENCODE_CONFIG_CONTENT");
    env.insert("PAASTA_AI_KEY".into(), ai_key.to_owned());
    if let Some(saved_api_key) = crate::paasta_gui_settings::read_saved_api_key().filter(|k| k != ai_key) {
        env.insert("PAASTA_API_KEY".into(), saved_api_key);
    } else {
        env.remove("PAASTA_API_KEY");
    }
    env.insert("OPENCODE_CONFIG".into(), path.to_string_lossy().into_owned());
    env.insert("OPENCODE_CONFIG_DIR".into(), dir.to_string_lossy().into_owned());
    env.insert("OPENCODE_DISABLE_MODELS_FETCH".into(), "true".into());
    env.insert("OPENCODE_DISABLE_AUTOUPDATE".into(), "true".into());
    env.insert("OPENCODE_DISABLE_CLAUDE_CODE".into(), "true".into());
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
    let ok = match std::fs::rename(&tmp, &path) {
        Ok(()) => true,
        Err(_) => {
            // Windows can reject rename over an existing file while AV or a reader holds a handle.
            let wrote = std::fs::write(&path, &stored_bytes).is_ok();
            let _ = std::fs::remove_file(&tmp);
            wrote
        }
    };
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
    make_agent_with_timeout(HTTP_TIMEOUT_SECS)
}

fn make_agent_with_timeout(secs: u64) -> ureq::Agent {
    let config = net_trust::agent_config()
        .timeout_global(Some(Duration::from_secs(secs)))
        .max_redirects(3)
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
            if let Some(mut creds) = state.credentials.clone() {
                if creds.ai_key.as_deref().is_none_or(str::is_empty) {
                    // Auto-provision AI key for already-signed-in users (subscription or wallet/PAYG)
                    // so live PaastaCloud models never stay stuck at 0 after upgrading or signing in.
                    let _ = handle_enable_subscription(state, agent);
                    if let Some(updated) = state.credentials.clone() {
                        creds = updated;
                    }
                }
                if creds.ai_key.as_deref().is_some_and(|k| !k.is_empty()) {
                    let cfg_path = engine_config_path();
                    let prev_cfg = cfg_path.as_deref().and_then(|p| std::fs::read(p).ok());
                    let refreshed = refresh_engine_config(agent, &creds, Some(&sub), true).is_some();
                    if let Some(cfg_path) = cfg_path.filter(|p| p.is_file()) {
                        let cfg_changed = refreshed
                            && std::fs::read(&cfg_path).ok().as_deref() != prev_cfg.as_deref();
                        let mut dummy = BTreeMap::new();
                        dummy.insert("PAASTA_AI_KEY".into(), creds.ai_key.clone().unwrap_or_default());
                        dummy.insert("OPENCODE_CONFIG".into(), cfg_path.to_string_lossy().into_owned());
                        let new_stamp = engine_env_stamp(&dummy);
                        if cfg_changed || read_applied_stamp().as_deref() != Some(new_stamp.as_str()) {
                            crate::servers::sidecar::restart_for_paasta();
                        }
                    }
                } else {
                    set_sync_status("No AI key available on account yet");
                }
            }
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
    let mut result = None;
    for (attempt, delay_ms) in [0u64, 400, 1000].into_iter().enumerate() {
        if attempt > 0 {
            std::thread::sleep(Duration::from_millis(delay_ms));
        }
        match request_json(agent, "POST", &url, None, Some(&body)) {
            HttpResult::Ok(200..=299, val) => {
                result = Some(val);
                break;
            }
            HttpResult::Ok(400 | 401 | 403 | 404, _) => break,
            HttpResult::Ok(_, _) | HttpResult::NetworkError => continue,
        }
    }
    let Some(result) = result else {
        set_last_verify_url(None);
        return reply_simple(Action::StartAuthentication, "auth-unavailable");
    };
    if result["clientId"].as_str() != Some(CLIENT_ID) {
        set_last_verify_url(None);
        return reply_simple(Action::StartAuthentication, "auth-unavailable");
    }
    let Some(device_code) = result["deviceCode"].as_str().filter(|s| !s.is_empty()) else {
        set_last_verify_url(None);
        return reply_simple(Action::StartAuthentication, "auth-unavailable");
    };
    let Some(verify_uri) = result["verificationUriComplete"].as_str() else {
        set_last_verify_url(None);
        return reply_simple(Action::StartAuthentication, "auth-unavailable");
    };
    let expected_prefix = format!("{}/cli/authorize", state.origin);
    if !verify_uri.starts_with(&expected_prefix) {
        set_last_verify_url(None);
        return reply_simple(Action::StartAuthentication, "auth-unavailable");
    }
    let expires_in = result["expiresIn"].as_u64().unwrap_or(300).clamp(30, 900);
    let poll_ms = result["interval"]
        .as_u64()
        .map(|s| (s.saturating_mul(1_000)).clamp(1_000, 3_000))
        .unwrap_or(POLL_INTERVAL_MS);
    let now = Instant::now();
    state.device = Some(DeviceFlow {
        code: device_code.to_owned(),
        expires_at: now + Duration::from_secs(expires_in),
        next_poll: now + Duration::from_millis(poll_ms),
    });
    set_last_verify_url(Some(verify_uri.to_owned()));
    crate::paasta_cloud_cli::open_external_url(verify_uri.to_owned());
    Reply {
        action: Action::StartAuthentication,
        status: "waiting".to_owned(),
        poll_after_ms: Some(poll_ms),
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
        set_last_verify_url(None);
        return reply_simple(Action::Poll, "auth-expired");
    };
    if device_code.1 > now {
        let wait_ms = device_code.1.saturating_duration_since(now).as_millis() as u64;
        return Reply {
            action: Action::Poll,
            status: "waiting".to_owned(),
            poll_after_ms: Some(wait_ms.clamp(400, 3_000)),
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
        HttpResult::Ok(status, result) => {
            let err = result["error"].as_str();
            // Keep polling on authorization_pending AND transient CDN/gateway/rate-limit errors
            // until expires_at passes so a single blip never aborts browser login.
            if err == Some("authorization_pending")
                || err == Some("slow_down")
                || matches!(status, 408 | 425 | 429 | 500..=599)
                || (status != 200 && err.is_none())
            {
                let delay = if status == 429 || err == Some("slow_down") { 3_000 } else { POLL_INTERVAL_MS };
                if let Some(d) = state.device.as_mut() {
                    d.next_poll = now + Duration::from_millis(delay);
                }
                return Reply {
                    action: Action::Poll,
                    status: "waiting".to_owned(),
                    poll_after_ms: Some(delay),
                    account: None,
                    usage: None,
                    activation_offer_expires_ms: None,
                };
            }
            if matches!(err, Some("expired_token" | "access_denied" | "invalid_grant")) {
                state.device = None;
                set_last_verify_url(None);
                return reply_simple(Action::Poll, if err == Some("expired_token") { "auth-expired" } else { "auth-failed" });
            }
            let Some(token) = result["token"].as_str().filter(|t| is_valid_token(t)) else {
                state.device = None;
                set_last_verify_url(None);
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
            set_last_verify_url(None);
            state.cached_usage = None;
            let mut status_reply = check_connection(state, agent, Action::Poll);
            if status_reply.status == "subscription-enable-required" {
                // Auto-provision the PaastaCloud AI key immediately after OAuth sign-in so
                // live PaastaCloud models load right away without requiring an extra click.
                let enabled = handle_enable_subscription(state, agent);
                if enabled.status == "subscription-configured" {
                    status_reply = reply_simple(Action::Poll, "subscription-configured");
                }
            }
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
            if mode == "subscription" || mode == "paused" || !has_ai_key {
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
        HttpResult::Ok(200 | 201, result) => {
            if let Some(key) = result["key"].as_str().filter(|k| !k.is_empty()) {
                let updated = Credentials {
                    origin: creds.origin,
                    token: creds.token,
                    ai_key: Some(key.to_owned()),
                    daily_limit_toman: result.get("dailyLimitToman").cloned(),
                };
                let _ = save_credentials(&updated);
                let _ = refresh_engine_config(agent, &updated, None, true);
                state.credentials = Some(updated);
                crate::servers::sidecar::restart_for_paasta();
                return reply_simple(Action::EnableSubscription, "subscription-configured");
            }
            reply_simple(Action::EnableSubscription, "subscription-enable-failed")
        }
        HttpResult::Ok(401 | 403, _) => reply_simple(Action::EnableSubscription, "account-changed"),
        _ => reply_simple(Action::EnableSubscription, "subscription-enable-failed"),
    }
}

fn handle_sign_out(state: &mut WorkerState) -> Reply {
    if let Some(path) = account_path() {
        let _ = std::fs::remove_file(path);
    }
    if let Some(path) = engine_config_path() {
        let _ = std::fs::remove_file(path);
    }
    state.credentials = None;
    state.loaded_from_disk = true;
    state.device = None;
    state.cached_usage = None;
    crate::paasta_cloud_cli::clear();
    crate::servers::sidecar::restart_for_paasta();
    reply_simple(Action::SignOut, "signed-out")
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
            Action::RefreshAccount => {
                let r = handle_refresh_account(&mut state, &agent);
                mark_startup_sync_done();
                r
            }
            Action::RefreshUsage => handle_refresh_usage(&mut state, &agent),
            Action::StartAuthentication => handle_start_auth(&mut state, &agent),
            Action::Poll => handle_poll(&mut state, &agent),
            Action::ActivationStatus => check_connection(&mut state, &agent, Action::ActivationStatus),
            Action::EnableSubscription => handle_enable_subscription(&mut state, &agent),
            Action::SignOut => handle_sign_out(&mut state),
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
