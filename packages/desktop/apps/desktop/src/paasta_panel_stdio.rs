// Additive Rust worker for the PaastaCode staged launcher. Do not initialize in
// ordinary Rune launches or from plugins. The main thread owns button consent.
// Use Cargo's existing serde_json dependency. No process, shell, HTTP or wallet API.
use std::io::{BufRead, Write};
use std::sync::mpsc::{self, Receiver, SyncSender, TrySendError};
use std::sync::{
    Arc,
    atomic::{AtomicBool, Ordering},
};

const PREFIX: &str = "PAASTA-RUNE-PANEL/1 ";
const BOUND: usize = 1024;

#[derive(Clone, Copy)]
pub(crate) enum Action {
    StartAuthentication,
    Poll,
    EnableSubscription,
    ActivationStatus,
    RefreshAccount,
    RefreshUsage,
    SignOut,
    Cancel,
}

impl Action {
    fn wire(self) -> &'static str {
        match self {
            Self::StartAuthentication => "login",
            Self::Poll => "poll",
            Self::EnableSubscription => "enable-subscription",
            Self::ActivationStatus => "activation-status",
            Self::RefreshAccount => "snapshot",
            Self::RefreshUsage => "usage",
            Self::SignOut => "sign-out",
            Self::Cancel => "cancel",
        }
    }
}

pub(crate) struct Account {
    pub name: String,
    pub balance_toman: Option<u64>,
}
pub(crate) struct Usage {
    pub five_hour: bool,
    pub burst: Option<(f64, f64)>,
    pub week: Option<(f64, f64)>,
}
fn usage_projection(value: &serde_json::Value) -> Option<Usage> {
    if value["dispatchEnabled"].as_bool() != Some(false) || value["walletFallback"].as_bool() != Some(false) { return None; }
    let window = |v: &serde_json::Value| -> Option<(f64, f64)> {
        if v["unit"].as_str() != Some("credits") { return None; }
        let left = v["remaining"].as_f64()?;
        let total = v["total"].as_f64()?;
        (left.is_finite() && total.is_finite() && 0.0 <= left && left <= total && total <= 1_000_000_000.0).then_some((left,total))
    };
    let meta = &value["quotaMeta"];
    let five_hour = meta["verifiedFiveHour"].as_bool()==Some(true) && meta["burstSeconds"].as_u64()==Some(18_000);
    Some(Usage { five_hour, burst: window(&value["quota"]["burst"]), week: window(&value["quota"]["week"]) })
}

fn activation_offer_ms(value: &serde_json::Value, action: Action, status: &str) -> Option<u64> {
    if status != "subscription-enable-required" ||
        !matches!(action, Action::Poll | Action::ActivationStatus) { return None; }
    let offer = value["subscriptionOffer"].as_object()?;
    if offer.len() != 3 || offer.get("eligible")?.as_bool() != Some(true)
        || offer.get("sameAccountVerified")?.as_bool() != Some(true) { return None; }
    let expires = offer.get("expiresAtMs")?.as_u64()?;
    (expires <= 9_007_199_254_740_991).then_some(expires)
}

pub(crate) struct Reply {
    pub action: Action,
    pub status: String,
    pub poll_after_ms: Option<u64>,
    pub account: Option<Account>,
    pub usage: Option<Usage>,
    pub activation_offer_expires_ms: Option<u64>,
}

pub(crate) struct NativePanel {
    actions: SyncSender<Action>,
    pub replies: Receiver<Reply>,
    ready: Arc<AtomicBool>,
}
impl NativePanel {
    pub(crate) fn from_parts(
        actions: SyncSender<Action>,
        replies: Receiver<Reply>,
        ready: Arc<AtomicBool>,
    ) -> Self {
        Self { actions, replies, ready }
    }
    pub(crate) fn ready(&self) -> bool {
        self.ready.load(Ordering::Acquire)
    }
    /// Call only from the app-owned button/controller and the bounded polling timer.
    pub(crate) fn enqueue(&self, action: Action) -> bool {
        self.ready()
            && !matches!(
                self.actions.try_send(action),
                Err(TrySendError::Full(_) | TrySendError::Disconnected(_))
            )
    }
}

fn line(reader: &mut impl BufRead) -> Option<String> {
    let mut buffer = Vec::new();
    loop {
        let bytes = reader.fill_buf().ok()?;
        if bytes.is_empty() {
            return None;
        }
        let end = bytes.iter().position(|b| *b == b'\n');
        let n = end.map_or(bytes.len(), |i| i + 1);
        if n > BOUND - buffer.len() {
            return None;
        }
        buffer.extend_from_slice(&bytes[..n]);
        reader.consume(n);
        if end.is_some() {
            return String::from_utf8(buffer)
                .ok()
                .map(|s| s.trim_end_matches(['\r', '\n']).to_owned());
        }
    }
}

fn packet(reader: &mut impl BufRead) -> Option<serde_json::Value> {
    let next = line(reader)?;
    serde_json::from_str(next.strip_prefix(PREFIX)?).ok()
}

fn run(actions: Receiver<Action>, replies: SyncSender<Reply>, ready: &AtomicBool, wake: &dyn Fn()) {
    let mut stdin = std::io::stdin().lock();
    let mut stdout = std::io::stdout();
    let Some(hello) = packet(&mut stdin) else {
        return;
    };
    let Some(token) = hello["token"].as_str().filter(|x| {
        x.len() == 43
            && x.bytes()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'_' | b'-'))
    }) else {
        return;
    };
    if hello["hello"].as_u64() != Some(1) {
        return;
    }
    ready.store(true, Ordering::Release);
    wake();
    let mut sequence = 0u64;
    while let Ok(action) = actions.recv() {
        let Some(seq) = sequence.checked_add(1) else {
            break;
        };
        sequence = seq;
        let outgoing = serde_json::json!({"seq": seq, "token": token, "command": action.wire()});
        if writeln!(stdout, "{PREFIX}{outgoing}")
            .and_then(|_| stdout.flush())
            .is_err()
        {
            break;
        }
        let Some(value) = packet(&mut stdin) else {
            break;
        };
        if value["seq"].as_u64() != Some(seq) {
            break;
        }
        let Some(status) = value["state"].as_str().filter(|x| {
            !x.is_empty() && x.len() <= 40 && x.bytes().all(|c| c.is_ascii_lowercase() || c == b'-')
        }) else {
            break;
        };
        let account =
            if matches!(action, Action::RefreshAccount) && status == "account-ready" {
                value["account"]["name"]
                    .as_str()
                    .filter(|n| {
                        !n.trim().is_empty() && n.chars().count() <= 80 && !n.chars().any(|c| {
                            c.is_control()
                                || matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
                        })
                    })
                    .map(|n| Account {
                        name: n.into(),
                        balance_toman: value["account"]["balanceToman"]
                            .as_u64()
                            .filter(|t| *t <= 9_007_199_254_740_991),
                    })
            } else {
                None
            };
        let reply = Reply {
            action,
            status: status.into(),
            activation_offer_expires_ms: activation_offer_ms(&value,action,status),
            poll_after_ms: value["pollAfterMs"]
                .as_u64()
                .filter(|n| (1..=5_000).contains(n)),
            account,
            usage: if matches!(action, Action::RefreshUsage) && status=="usage-ready" {
                usage_projection(&value["usage"])
            } else { None },
        };
        if replies.try_send(reply).is_err() { break; }
        wake();
        if matches!(action, Action::Cancel) { break; }
    }
}

/// Launcher must attach inherited private stdin/stdout before adding this flag.
/// Missing flag or malformed hello never falls back to public transport.
pub(crate) fn start(wake: rune::Waker) -> Option<NativePanel> {
    if !std::env::args_os().any(|arg| arg == "--paasta-native-panel-ipc") {
        return None;
    }
    let (tx, rx) = mpsc::sync_channel(2);
    let (reply_tx, reply_rx) = mpsc::sync_channel(3);
    let ready = Arc::new(AtomicBool::new(false));
    let worker_ready = ready.clone();
    std::thread::Builder::new()
        .name("paasta-native-panel".into())
        .spawn(move || {
            run(rx, reply_tx, &worker_ready, wake.as_ref());
            worker_ready.store(false, Ordering::Release);
            wake();
        })
        .ok()?;
    Some(NativePanel {
        actions: tx,
        replies: reply_rx,
        ready,
    })
}
