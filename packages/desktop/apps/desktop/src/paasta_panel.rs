//! Paasta branded desktop window's private launcher panel adapter.
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use opencode_kernel::Slot;
use rune::{Tx, Waker};
use crate::App;
use crate::paasta_panel_stdio::{Action, NativePanel};
use crate::view::{regions, sidebar};

static CLAIMED: AtomicBool = AtomicBool::new(false);
static PANEL_WAKER: std::sync::Mutex<Option<Waker>> = std::sync::Mutex::new(None);
pub(crate) static PANEL: Slot<Option<State>> = Slot::new();

pub(crate) struct State {
    pipe: NativePanel,
    activated: bool,
    controller: bool,
    phase: u8,
    poll_at: Option<Instant>,
    reply_by: Option<Instant>,
    login_by: Option<Instant>,
    offer_until: Option<Instant>,
    enable_attempted: bool,
    enable_ack_awaited: bool,
}

pub(crate) fn is_disconnected(s: &App) -> bool {
    s.kernel.slots.try_get(&PANEL).and_then(Option::as_ref).is_none()
}

pub(crate) fn retry_connection(s: &mut App, tx: &mut Tx) {
    if !crate::paasta_brand::enabled() { return; }
    let Some(wake) = PANEL_WAKER.lock().ok().and_then(|g| g.clone()) else { return };
    let pipe = if crate::flag("--paasta-native-panel-ipc") {
        crate::paasta_panel_stdio::start(wake)
    } else {
        crate::paasta_direct_auth::start(wake)
    };
    if let Some(pipe) = pipe {
        *s.kernel.slots.get_mut(&PANEL) = Some(State {
            pipe, activated: false, controller: false, phase: 0,
            poll_at: None, reply_by: None, login_by: None, offer_until: None,
            enable_attempted: false, enable_ack_awaited: false,
        });
        tx.instant();
        tx.wake_after(Duration::from_secs(2));
    }
}

// Use the private stdio broker when launched with `--paasta-native-panel-ipc`,
// otherwise run the standalone pure-Rust PaastaCloud auth adapter directly.
pub(crate) fn setup(s: &mut App, wake: Waker) {
    if !crate::paasta_brand::enabled() || CLAIMED.swap(true, Ordering::AcqRel) { return; }
    if let Ok(mut g) = PANEL_WAKER.lock() { *g = Some(wake.clone()); }
    let pipe = if crate::flag("--paasta-native-panel-ipc") {
        crate::paasta_panel_stdio::start(wake)
    } else {
        crate::paasta_direct_auth::start(wake)
    };
    if let Some(pipe) = pipe {
        *s.kernel.slots.get_mut(&PANEL) = Some(State {
            pipe, activated: false, controller: false, phase: 0,
            poll_at: None, reply_by: None, login_by: None, offer_until: None,
            enable_attempted:false, enable_ack_awaited:false,
        });
    }
}
pub(crate) fn phase(s: &App) -> u8 {
    s.kernel.slots.try_get(&PANEL).and_then(Option::as_ref).map_or(0, |p| p.phase)
}

fn send(p: &mut State, action: Action, now: Instant) -> bool {
    if p.reply_by.is_some() || !p.pipe.enqueue(action) { return false; }
    p.reply_by = Some(now + Duration::from_secs(60));
    true
}



// A positive, sequence-bound broker reply permits a single read-only quota refresh. It
// does not depend on profile/wallet fields or imply model dispatch is enabled.
const SUBSCRIPTION_CONNECTED: u8 = 9;
fn configured_usage_once(p: &mut State, now: Instant) {
    p.phase = SUBSCRIPTION_CONNECTED;
    send(p, Action::RefreshUsage, now);
}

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

pub(crate) fn controls(s: &App) -> u8 {
    s.kernel.slots.try_get(&PANEL).and_then(Option::as_ref).map_or(0, |p| {
        if !p.pipe.ready() || p.reply_by.is_some() || p.login_by.is_some() || p.enable_ack_awaited { return 0; }
        let refresh = matches!(p.phase, 2 | 4 | 5 | 7 | 8 | SUBSCRIPTION_CONNECTED) as u8;
        let enable = activation_button_allowed(p.phase,p.enable_attempted,p.offer_until,Instant::now()) as u8;
        refresh | (enable << 1)
    })
}
pub(crate) fn refresh_snapshot(s: &mut App, tx: &mut Tx) {
    if !matches!(regions::paasta_page(s), regions::PaastaPage::Usage | regions::PaastaPage::Cloud) || controls(s) & 1 == 0 { return; }
    if let Some(p) = s.kernel.slots.try_get_mut(&PANEL).and_then(Option::as_mut) {
        p.offer_until = None;
        if send(p, Action::ActivationStatus, Instant::now()) {
            tx.instant(); tx.wake_after(Duration::from_secs(30));
        }
    }
}
pub(crate) fn enable_existing_subscription(s: &mut App, tx: &mut Tx) {
    if !matches!(regions::paasta_page(s), regions::PaastaPage::Usage | regions::PaastaPage::Cloud) && !crate::paasta_onboarding::is_visible(s) { return; }
    if controls(s) & 2 == 0 { return; }
    if let Some(p) = s.kernel.slots.try_get_mut(&PANEL).and_then(Option::as_mut) {
        let now = Instant::now();
        if !activation_button_allowed(p.phase,p.enable_attempted,p.offer_until,now) { return; }
        p.offer_until = None;
        if send(p, Action::EnableSubscription, now) {
            p.enable_attempted = true;
            p.enable_ack_awaited = true;
            p.phase = 6;
            tx.instant(); tx.wake_after(Duration::from_secs(30));
        }
    }
}
pub(crate) fn sign_out(s: &mut App, tx: &mut Tx) {
    let Some(p) = s.kernel.slots.try_get_mut(&PANEL).and_then(Option::as_mut) else { return };
    let now = Instant::now();
    if p.reply_by.is_some() || !p.pipe.ready() { return; }
    p.poll_at = None;
    p.login_by = None;
    p.offer_until = None;
    p.enable_attempted = false;
    p.enable_ack_awaited = false;
    if send(p, Action::SignOut, now) {
        tx.instant();
        tx.wake_after(Duration::from_secs(30));
    }
}
fn control(s: &mut App, _: regions::PaastaUsageAction, tx: &mut Tx) {
    let Some(p) = s.kernel.slots.try_get_mut(&PANEL).and_then(Option::as_mut) else { return };
    let now = Instant::now();
    if p.controller && p.login_by.is_none() && send(p, Action::StartAuthentication, now) {
        p.offer_until = None;
        p.phase = 1;
        p.login_by = Some(now + Duration::from_secs(10 * 60));
        p.controller = false;
        regions::set_paasta_usage_controller(s, None);
        tx.instant();
        tx.wake_after(Duration::from_secs(30));
    }
}

static USAGE_REFRESH_DUE: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
static LAST_AUTO_REFRESH_AT: std::sync::Mutex<Option<Instant>> = std::sync::Mutex::new(None);
const AUTO_REFRESH_INTERVAL: Duration = Duration::from_secs(300);
const TURN_REFRESH_MIN_GAP: Duration = Duration::from_secs(10);

pub(crate) fn mark_usage_refresh_due() {
    USAGE_REFRESH_DUE.store(true, std::sync::atomic::Ordering::Release);
}

pub(crate) fn poll(s: &mut App, tx: &mut Tx) -> bool {
    let mut changed = crate::paasta_teams::poll(s, tx);
    let Some(p) = s.kernel.slots.try_get_mut(&PANEL).and_then(Option::as_mut) else { return changed };
    let now = Instant::now();
    let mut footer = None;
    let mut credit = None;
    let mut dead = false;
    if !p.activated && p.pipe.ready() {
        p.activated = true;
        changed = true;
        if let Ok(mut g) = LAST_AUTO_REFRESH_AT.lock() { *g = Some(now); }
        // A pre-existing verified account may already be available; never write or spend.
        send(p, Action::RefreshAccount, now);
    } else if p.activated
        && p.pipe.ready()
        && p.reply_by.is_none()
        && matches!(p.phase, 2 | 4 | 5 | SUBSCRIPTION_CONNECTED)
    {
        let due_flag = USAGE_REFRESH_DUE.load(std::sync::atomic::Ordering::Acquire);
        let elapsed = LAST_AUTO_REFRESH_AT
            .lock()
            .ok()
            .and_then(|g| *g)
            .map_or(AUTO_REFRESH_INTERVAL, |t| now.saturating_duration_since(t));
        if elapsed >= AUTO_REFRESH_INTERVAL || (due_flag && elapsed >= TURN_REFRESH_MIN_GAP) {
            USAGE_REFRESH_DUE.store(false, std::sync::atomic::Ordering::Release);
            if let Ok(mut g) = LAST_AUTO_REFRESH_AT.lock() { *g = Some(now); }
            send(p, Action::RefreshAccount, now);
            changed = true;
        }
    }
    while let Ok(reply) = p.pipe.replies.try_recv() {
        p.reply_by = None;
        changed = true;
        match reply.action {
            Action::RefreshAccount if reply.status == "account-ready" => {
                crate::paasta_direct_auth::mark_startup_sync_done();
                let snapshot = reply.account.as_ref().and_then(|a|
                    sidebar::PaastaSidebarAccount::from_verified_display(&a.name, a.balance_toman));
                if snapshot.is_some() && !matches!(p.phase, 4 | 6 | 7 | 8 | SUBSCRIPTION_CONNECTED) { p.phase = 2; }
                if snapshot.is_some() && matches!(p.phase, 2 | 4 | 5 | SUBSCRIPTION_CONNECTED) { send(p, Action::RefreshUsage, now); }
                footer = Some(snapshot);
            }
            Action::RefreshAccount => {
                crate::paasta_direct_auth::mark_startup_sync_done();
                p.offer_until = None;
                if matches!(reply.status.as_str(), "account-changed" | "account-not-ready" | "account-unavailable" | "closed") {
                    footer = Some(None);
                    // Only surface "Sign-in did not complete" (phase 3) after an actual sign-in failure;
                    // passive unauthenticated startup checks stay idle (phase 0).
                    if p.phase != 3 { p.phase = 0; }
                }
            }
            Action::RefreshUsage => {
                credit = Some(reply.usage.as_ref().map(|view| sidebar::PaastaSidebarCredit {
                    burst_seconds: view.five_hour.then_some(18_000),
                    burst: view.burst.map(|(remaining,total)| sidebar::PaastaCreditWindow { remaining,total }),
                    week: view.week.map(|(remaining,total)| sidebar::PaastaCreditWindow { remaining,total }),
                }));
            }
            Action::StartAuthentication | Action::Poll if reply.status == "waiting" => {
                let delay = reply.poll_after_ms.map(Duration::from_millis);
                p.poll_at = delay
                    .filter(|_| p.login_by.is_some_and(|deadline| deadline > now))
                    .map(|delay| now + delay);
                if p.poll_at.is_none() { p.phase = 3; p.login_by = None; }
            }
            Action::StartAuthentication | Action::Poll
                if matches!(reply.status.as_str(), "signed-in" | "subscription-configured" | "subscription-enable-required") => {
                p.poll_at = None;
                p.login_by = None;
                p.offer_until = deadline_from_proof(reply.activation_offer_expires_ms,now);
                p.phase = match reply.status.as_str() {
                    "subscription-enable-required" => 4,
                    "subscription-configured" => SUBSCRIPTION_CONNECTED,
                    _ => 5,
                };
                send(p, Action::RefreshAccount, now);
            }
            Action::StartAuthentication | Action::Poll => {
                p.poll_at = None;
                p.login_by = None;
                p.phase = 3;
                if reply.status == "account-changed" { footer = Some(None); }
            }
            Action::ActivationStatus => {
                p.offer_until = None;
                match reply.status.as_str() {
                    "subscription-enable-required" if !p.enable_attempted => {
                        p.offer_until = deadline_from_proof(reply.activation_offer_expires_ms,now);
                        p.phase = 4;
                    }
                    "subscription-configured" => { configured_usage_once(p, now); }
                    "account-changed" | "account-not-ready" | "closed" => { footer = Some(None); p.phase = 3; }
                    "subscription-required" if !p.enable_attempted => { p.phase = 4; }
                    _ if p.enable_attempted => { p.phase = 7; }
                    _ => { p.phase = 8; }
                }
            }
            Action::EnableSubscription => {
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
            }
            Action::SignOut => {
                p.poll_at = None;
                p.login_by = None;
                p.offer_until = None;
                p.enable_attempted = false;
                p.enable_ack_awaited = false;
                p.phase = 0;
                footer = Some(None);
                credit = Some(None);
            }
            Action::Cancel => {}
        }
    }
    if p.offer_until.is_some_and(|end| end <= now) {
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
    if p.activated && !p.pipe.ready() || p.reply_by.is_some_and(|deadline| deadline <= now) {
        crate::paasta_direct_auth::mark_startup_sync_done();
        // Discard the controller and stale display. No retries, fallback, or replay.
        p.poll_at = None;
        p.login_by = None;
        p.phase = 3;
        footer = Some(None);
        dead = true;
        changed = true;
    } else if p.login_by.is_some_and(|deadline| deadline <= now) {
        p.poll_at = None;
        p.login_by = None;
        p.phase = 3;
        changed = true;
    } else if p.poll_at.is_some_and(|due| due <= now) {
        p.poll_at = None;
        if !send(p, Action::Poll, now) {
            p.login_by = None;
            p.phase = 3;
            changed = true;
        }
    }
    let ready = !dead && p.pipe.ready() && p.reply_by.is_none() && p.login_by.is_none()
        && !p.enable_ack_awaited && matches!(p.phase, 0 | 3);
    let bind = (ready != p.controller).then_some(ready);
    p.controller = ready;
    for at in [p.reply_by, p.poll_at, p.login_by, p.offer_until].into_iter().flatten() {
        if !dead { tx.wake_after(at.saturating_duration_since(now)); }
    }
    if !dead && p.activated && matches!(p.phase, 2 | 4 | 5 | SUBSCRIPTION_CONNECTED) {
        let next_auto = LAST_AUTO_REFRESH_AT
            .lock()
            .ok()
            .and_then(|g| *g)
            .map(|t| t + AUTO_REFRESH_INTERVAL)
            .unwrap_or(now + AUTO_REFRESH_INTERVAL);
        tx.wake_after(next_auto.saturating_duration_since(now));
    }
    if let Some(ready) = bind {
        regions::set_paasta_usage_controller(s, if ready { Some(control) } else { None });
        changed = true;
    }
    if let Some(snapshot) = footer {
        let ready = snapshot.is_some();
        sidebar::set_paasta_sidebar_account_snapshot(s, snapshot);
        let access = if ready { regions::PaastaCloudAccess::Ready } else { regions::PaastaCloudAccess::AccountRequired };
        let prev = s.kernel.slots.try_get(&regions::PAASTA_CLOUD_SNAPSHOT).copied().unwrap_or_default();
        regions::set_paasta_cloud_snapshot(s, regions::PaastaCloudSnapshot {
            access,
            project_count: if ready { Some(0) } else { None },
            deployment_count: if ready { Some(0) } else { None },
            tab: prev.tab,
        });
        changed = true;
    }
    if let Some(view) = credit {
        sidebar::set_paasta_sidebar_credit(s, view);
        changed = true;
    }
    if dead { *s.kernel.slots.get_mut(&PANEL) = None; }
    if ensure_cached_paasta_models(s) {
        changed = true;
    }
    static LAST_CLOUD_VER: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let cloud_ver = crate::paasta_cloud_cli::version();
    if cloud_ver != LAST_CLOUD_VER.swap(cloud_ver, std::sync::atomic::Ordering::AcqRel) {
        changed = true;
    }
    crate::paasta_updater::maybe_check_on_startup();
    static LAST_UPD_VER: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let upd_ver = crate::paasta_updater::version();
    if upd_ver != LAST_UPD_VER.swap(upd_ver, std::sync::atomic::Ordering::AcqRel) {
        changed = true;
    }
    changed
}

fn purge_opencode_selections(s: &mut App, fallback: Option<(String, String)>) -> bool {
    let fb = fallback.as_ref().map(|(p, id)| (p.as_str(), id.as_str()));
    s.composer_ext.pickers.selections.purge_opencode_models(fb)
}

fn ensure_cached_paasta_models(s: &mut App) -> bool {
    static LAST_APPLIED_GEN: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    static LAST_REFRESH_MS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    static LAST_LIVE_POLL_MS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);

    let (has_paasta, has_opencode, first_paasta) = {
        let models = &s.composer_ext.pickers.catalog_untracked().models;
        let has_paasta = models.iter().any(|m| matches!(m.provider(), "paasta" | "paasta-api"));
        let has_opencode = models.iter().any(|m| m.provider() == "opencode" || m.provider().starts_with("opencode-"));
        let first_paasta = models
            .iter()
            .find(|m| matches!(m.provider(), "paasta" | "paasta-api"))
            .map(|m| (m.provider().to_owned(), m.id().to_owned()));
        (has_paasta, has_opencode, first_paasta)
    };
    let mut changed = purge_opencode_selections(s, first_paasta);

    let sync_gen = crate::paasta_direct_auth::catalog_sync_gen();
    let applied_gen = LAST_APPLIED_GEN.load(std::sync::atomic::Ordering::Acquire);
    let need_seed = !has_paasta || has_opencode || sync_gen != applied_gen;
    if !need_seed {
        return changed;
    }

    let now_ms = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_or(0, |d| d.as_millis() as u64);

    // Always prefer immediately loading freshly-synced PaastaCloud models from engine-config/opencode.json
    // rather than letting an empty `[]` sidecar response permanently lock the picker at 0 models.
    if let Some((providers_json, models_json)) = crate::paasta_direct_auth::cached_models_payload() {
        LAST_APPLIED_GEN.store(sync_gen, std::sync::atomic::Ordering::Release);
        s.composer_ext.pickers.load_providers_str(&providers_json);
        s.composer_ext.pickers.load_models_str(&models_json);
        s.composer_ext.pickers.clear_items_cache();
        let first_after = s
            .composer_ext
            .pickers
            .catalog_untracked()
            .models
            .iter()
            .find(|m| matches!(m.provider(), "paasta" | "paasta-api"))
            .map(|m| (m.provider().to_owned(), m.id().to_owned()));
        purge_opencode_selections(s, first_after);
        let count = s.composer_ext.pickers.catalog_untracked().models.len();
        eprintln!("paastacode: loaded {count} PaastaCloud models into picker catalog (gen={sync_gen})");
        changed = true;
    }

    let ready = s
        .kernel
        .slots
        .try_get(&regions::PAASTA_CLOUD_SNAPSHOT)
        .is_some_and(|snap| snap.access == regions::PaastaCloudAccess::Ready);

    if ready {
        let prev_live = LAST_LIVE_POLL_MS.load(std::sync::atomic::Ordering::Relaxed);
        if s.live() && (prev_live == 0 || now_ms.saturating_sub(prev_live) >= 4_000) {
            LAST_LIVE_POLL_MS.store(now_ms, std::sync::atomic::Ordering::Relaxed);
            crate::connect::picker_reads::refresh_if_stale(
                s,
                &[
                    crate::connect::PickerList::Providers,
                    crate::connect::PickerList::Config,
                    crate::connect::PickerList::Models,
                ],
                Duration::from_secs(4),
            );
        }
        // If no PaastaCloud models are on disk yet, self-heal by triggering a background API sync.
        let prev_ref = LAST_REFRESH_MS.load(std::sync::atomic::Ordering::Relaxed);
        if !has_paasta && (prev_ref == 0 || now_ms.saturating_sub(prev_ref) >= 15_000) {
            LAST_REFRESH_MS.store(now_ms, std::sync::atomic::Ordering::Relaxed);
            crate::paasta_direct_auth::notify_config_changed();
        }
    }
    changed
}
