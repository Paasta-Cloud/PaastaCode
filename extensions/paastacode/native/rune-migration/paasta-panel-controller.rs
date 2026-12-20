//! Paasta branded desktop window's private launcher panel adapter.
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use opencode_kernel::Slot;
use rune::{Tx, Waker};
use crate::App;
use crate::paasta_panel_stdio::{Action, NativePanel};
use crate::view::{regions, sidebar};

static CLAIMED: AtomicBool = AtomicBool::new(false);
pub(crate) static PANEL: Slot<Option<State>> = Slot::new();

pub(crate) struct State {
    pipe: NativePanel,
    activated: bool,
    controller: bool,
    phase: u8,
    poll_at: Option<Instant>,
    reply_by: Option<Instant>,
    login_by: Option<Instant>,
}

// No IPC in ordinary Rune, secondary windows, or older launchers.
pub(crate) fn setup(s: &mut App, wake: Waker) {
    if !crate::paasta_brand::enabled() || !crate::flag("--paasta-native-panel-ipc")
        || CLAIMED.swap(true, Ordering::AcqRel) { return; }
    if let Some(pipe) = crate::paasta_panel_stdio::start(wake) {
        *s.kernel.slots.get_mut(&PANEL) = Some(State {
            pipe, activated: false, controller: false, phase: 0,
            poll_at: None, reply_by: None, login_by: None,
        });
    }
}
pub(crate) fn phase(s: &App) -> u8 {
    s.kernel.slots.try_get(&PANEL).and_then(Option::as_ref).map_or(0, |p| p.phase)
}

fn send(p: &mut State, action: Action, now: Instant) -> bool {
    if p.reply_by.is_some() || !p.pipe.enqueue(action) { return false; }
    p.reply_by = Some(now + Duration::from_secs(30));
    true
}

fn control(s: &mut App, _: regions::PaastaUsageAction, tx: &mut Tx) {
    let Some(p) = s.kernel.slots.try_get_mut(&PANEL).and_then(Option::as_mut) else { return };
    let now = Instant::now();
    if p.controller && p.login_by.is_none() && send(p, Action::StartAuthentication, now) {
        p.phase = 1;
        p.login_by = Some(now + Duration::from_secs(10 * 60));
        p.controller = false;
        regions::set_paasta_usage_controller(s, None);
        tx.instant();
        tx.wake_after(Duration::from_secs(30));
    }
}

pub(crate) fn poll(s: &mut App, tx: &mut Tx) -> bool {
    let Some(p) = s.kernel.slots.try_get_mut(&PANEL).and_then(Option::as_mut) else { return false };
    let now = Instant::now();
    let mut changed = false;
    let mut footer = None;
    let mut dead = false;
    if !p.activated && p.pipe.ready() {
        p.activated = true;
        changed = true;
        // A pre-existing verified account may already be available; never write or spend.
        send(p, Action::RefreshAccount, now);
    }
    while let Ok(reply) = p.pipe.replies.try_recv() {
        p.reply_by = None;
        changed = true;
        match reply.action {
            Action::RefreshAccount if reply.status == "account-ready" => {
                let snapshot = reply.account.as_ref().and_then(|a|
                    sidebar::PaastaSidebarAccount::from_verified_display(&a.name, a.balance_toman));
                if snapshot.is_some() && p.phase != 4 { p.phase = 2; }
                footer = Some(snapshot);
            }
            Action::RefreshAccount => { footer = Some(None); }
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
                p.phase = if reply.status == "subscription-enable-required" { 4 } else { 5 };
                send(p, Action::RefreshAccount, now);
            }
            Action::StartAuthentication | Action::Poll => {
                p.poll_at = None;
                p.login_by = None;
                p.phase = 3;
                if reply.status == "account-changed" { footer = Some(None); }
            }
            Action::EnableSubscription | Action::Cancel => {}
        }
    }
    if p.activated && !p.pipe.ready() || p.reply_by.is_some_and(|deadline| deadline <= now) {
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
        && matches!(p.phase, 0 | 3);
    let bind = (ready != p.controller).then_some(ready);
    p.controller = ready;
    for at in [p.reply_by, p.poll_at, p.login_by].into_iter().flatten() {
        if !dead { tx.wake_after(at.saturating_duration_since(now)); }
    }
    if let Some(ready) = bind {
        regions::set_paasta_usage_controller(s, if ready { Some(control) } else { None });
        changed = true;
    }
    if let Some(snapshot) = footer {
        sidebar::set_paasta_sidebar_account_snapshot(s, snapshot);
        changed = true;
    }
    if dead { *s.kernel.slots.get_mut(&PANEL) = None; }
    changed
}
