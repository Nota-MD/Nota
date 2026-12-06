pub mod alarm;

use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;

use tauri::{Emitter, Manager};

use crate::settings::Focus;

const TICK_INTERVAL: Duration = Duration::from_millis(1000);

const MIN_REVIVAL_THRESHOLD_MS: i64 = 10_000;
const MAX_REVIVAL_THRESHOLD_MS: i64 = 60_000;

pub const EVENT_FOCUS: &str = "nota:focus-state";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum FocusStage {
    Focusing,

    Away { started_at: Instant },

    Alarm,
}

impl FocusStage {
    fn as_str(&self) -> &'static str {
        match self {
            FocusStage::Focusing => "focusing",
            FocusStage::Away { .. } => "away",
            FocusStage::Alarm => "alarm",
        }
    }
}

struct FocusSession {
    balance_ms: i64,
    cap_ms: i64,
    started_at: Instant,
    last_tick_at: Instant,
    stage: FocusStage,

    focused_duration: Duration,

    away_duration: Duration,

    alarm_count: u32,

    cooldown_active: bool,
}

impl FocusSession {
    fn revival_threshold_ms(&self) -> i64 {
        (self.cap_ms / 4).clamp(MIN_REVIVAL_THRESHOLD_MS, MAX_REVIVAL_THRESHOLD_MS)
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct FocusSnapshot {
    pub running: bool,

    pub balance_ms: i64,

    pub cap_ms: i64,

    pub phase: &'static str,

    pub away_ms: u64,

    pub grace_ms: u64,

    pub elapsed_ms: u64,

    pub focused_ms: u64,

    pub away_total_ms: u64,

    pub alarms: u32,
}

impl FocusSnapshot {
    fn empty() -> Self {
        Self {
            running: false,
            balance_ms: 0,
            cap_ms: 0,
            phase: "focusing",
            away_ms: 0,
            grace_ms: 0,
            elapsed_ms: 0,
            focused_ms: 0,
            away_total_ms: 0,
            alarms: 0,
        }
    }
}

#[derive(Default)]
pub struct FocusState {
    inner: Mutex<Option<FocusSession>>,
}

pub fn start_session(state: &FocusState, settings: &Focus) -> FocusSnapshot {
    let mut inner = match state.inner.lock() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    };

    if let Some(session) = inner.as_ref() {
        return build_snapshot(session, settings);
    }
    let now = Instant::now();
    *inner = Some(FocusSession {
        balance_ms: settings.initial_millis(),
        cap_ms: settings.cap_millis(),
        started_at: now,
        last_tick_at: now,
        stage: FocusStage::Focusing,
        focused_duration: Duration::ZERO,
        away_duration: Duration::ZERO,
        alarm_count: 0,
        cooldown_active: false,
    });
    build_snapshot(inner.as_ref().unwrap(), settings)
}

pub fn stop_session(state: &FocusState) -> FocusSnapshot {
    let mut inner = match state.inner.lock() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    };
    *inner = None;
    FocusSnapshot::empty()
}

pub fn snapshot(state: &FocusState) -> FocusSnapshot {
    let inner = match state.inner.lock() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    };
    match inner.as_ref() {
        None => FocusSnapshot::empty(),

        Some(session) => build_snapshot(session, &Focus::default()),
    }
}

pub fn set_window_focused(state: &FocusState, focused: bool) {
    let mut inner = match state.inner.lock() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    };
    let Some(session) = inner.as_mut() else {
        return;
    };
    match (focused, session.stage) {
        (true, FocusStage::Away { .. }) => session.stage = FocusStage::Focusing,

        (false, FocusStage::Focusing) => {
            session.stage = FocusStage::Away {
                started_at: Instant::now(),
            }
        }
        _ => {}
    }
}

pub fn acknowledge_alarm(state: &FocusState) -> FocusSnapshot {
    let mut inner = match state.inner.lock() {
        Ok(guard) => guard,
        Err(poisoned) => poisoned.into_inner(),
    };
    let Some(session) = inner.as_mut() else {
        return FocusSnapshot::empty();
    };
    session.stage = FocusStage::Focusing;
    session.balance_ms = 0;
    session.cooldown_active = true;
    build_snapshot(session, &Focus::default())
}

fn build_snapshot(session: &FocusSession, settings: &Focus) -> FocusSnapshot {
    let now = Instant::now();

    let phase = session.stage.as_str();
    let away_elapsed = match session.stage {
        FocusStage::Away { started_at } => now.saturating_duration_since(started_at),
        _ => Duration::ZERO,
    };
    FocusSnapshot {
        running: true,
        balance_ms: session.balance_ms,
        cap_ms: session.cap_ms,
        phase,
        away_ms: away_elapsed.as_millis() as u64,
        elapsed_ms: now
            .saturating_duration_since(session.started_at)
            .as_millis() as u64,
        grace_ms: settings.grace_seconds as u64 * 1000,
        focused_ms: session.focused_duration.as_millis() as u64,
        away_total_ms: session.away_duration.as_millis() as u64,
        alarms: session.alarm_count,
    }
}

enum TickOutcome {
    Idle,
    Expired,
}

fn process_tick(session: &mut FocusSession, settings: &Focus, now: Instant) -> TickOutcome {
    let elapsed = now.saturating_duration_since(session.last_tick_at);
    session.last_tick_at = now;
    let elapsed_ms = elapsed.as_millis() as i64;
    if elapsed_ms <= 0 {
        return TickOutcome::Idle;
    }

    match session.stage {
        FocusStage::Focusing => {
            session.focused_duration += elapsed;
            session.balance_ms =
                (session.balance_ms + settings.gain(elapsed_ms)).min(session.cap_ms);
        }
        FocusStage::Away { started_at } => {
            let away_elapsed = now.saturating_duration_since(started_at);
            let grace_period = Duration::from_secs(settings.grace_seconds as u64);
            if away_elapsed > grace_period {
                let drained_ms = settings.drain(elapsed_ms);
                session.away_duration += elapsed;
                session.balance_ms = (session.balance_ms - drained_ms).max(0);
            }
        }

        FocusStage::Alarm => {}
    }

    if session.cooldown_active && session.balance_ms >= session.revival_threshold_ms() {
        session.cooldown_active = false;
    }

    if session.balance_ms <= 0 && !session.cooldown_active && session.stage != FocusStage::Alarm {
        session.stage = FocusStage::Alarm;
        session.alarm_count += 1;
        session.cooldown_active = true;
        return TickOutcome::Expired;
    }
    TickOutcome::Idle
}

pub fn start(app: tauri::AppHandle) {
    std::thread::spawn(move || loop {
        std::thread::sleep(TICK_INTERVAL);

        let Some(state) = app.try_state::<FocusState>() else {
            continue;
        };
        let Some(app_state) = app.try_state::<crate::state::AppState>() else {
            continue;
        };

        let settings = match app_state.settings.lock() {
            Ok(guard) => guard.focus.clone(),
            Err(_) => continue,
        };

        let (current, expired, stage) = {
            let mut inner = match state.inner.lock() {
                Ok(guard) => guard,
                Err(poisoned) => poisoned.into_inner(),
            };
            let Some(session) = inner.as_mut() else {
                continue;
            };
            let outcome = process_tick(session, &settings, Instant::now());
            (
                build_snapshot(session, &settings),
                matches!(outcome, TickOutcome::Expired),
                session.stage,
            )
        };

        let _ = app.emit(EVENT_FOCUS, &current);

        if expired {
            alarm::sound_alarm(&app, &settings);
        }

        alarm::reconcile(&app, stage);
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn new_session(settings: &Focus) -> FocusSession {
        let now = Instant::now();
        FocusSession {
            balance_ms: settings.initial_millis(),
            cap_ms: settings.cap_millis(),
            started_at: now,
            last_tick_at: now,
            stage: FocusStage::Focusing,
            focused_duration: Duration::ZERO,
            away_duration: Duration::ZERO,
            alarm_count: 0,
            cooldown_active: false,
        }
    }

    fn run_ticks(session: &mut FocusSession, settings: &Focus, seconds: u32) -> u32 {
        let mut now = Instant::now();
        let mut expired = 0;
        for _ in 0..seconds {
            now += Duration::from_secs(1);
            if matches!(process_tick(session, settings, now), TickOutcome::Expired) {
                expired += 1;
            }
        }
        expired
    }

    #[test]
    fn focusing_restores_balance_up_to_cap() {
        let settings = Focus::default();
        let mut session = new_session(&settings);

        session.balance_ms = 0;
        run_ticks(&mut session, &settings, 3600);
        assert_eq!(session.balance_ms, settings.cap_millis());
        assert_eq!(session.alarm_count, 0);
    }

    #[test]
    fn away_past_grace_triggers_one_alarm_and_keeps_cooldown() {
        let settings = Focus::default();
        let mut session = new_session(&settings);
        session.stage = FocusStage::Away {
            started_at: Instant::now(),
        };

        session.stage = FocusStage::Away {
            started_at: Instant::now() - Duration::from_secs(60),
        };
        let expired = run_ticks(&mut session, &settings, 25 * 60);
        assert_eq!(
            expired, 1,
            "default settings should trigger one alarm after cooldown"
        );
        assert_eq!(session.balance_ms, 0);
    }

    #[test]
    fn no_drain_within_grace_period() {
        let settings = Focus::default();
        let mut session = new_session(&settings);
        let initial_balance = session.balance_ms;
        session.stage = FocusStage::Away {
            started_at: Instant::now(),
        };

        run_ticks(&mut session, &settings, 5);
        assert_eq!(
            session.balance_ms, initial_balance,
            "balance must not drain during the grace period"
        );
    }

    #[test]
    fn drains_balance_after_grace_period() {
        let settings = Focus::default();
        let mut session = new_session(&settings);
        let initial_balance = session.balance_ms;
        session.stage = FocusStage::Away {
            started_at: Instant::now() - Duration::from_secs(11),
        };
        run_ticks(&mut session, &settings, 10);

        let drained = initial_balance - session.balance_ms;
        assert!(
            (9_000..=11_000).contains(&drained),
            "expected about 10 seconds of drain, got {drained} ms"
        );
    }

    #[test]
    fn returning_to_focus_stops_drain_and_refills_balance() {
        let settings = Focus::default();
        let mut session = new_session(&settings);

        session.stage = FocusStage::Away {
            started_at: Instant::now() - Duration::from_secs(11),
        };
        run_ticks(&mut session, &settings, 19 * 60);
        assert_eq!(
            session.alarm_count, 0,
            "no alarm should fire after 19 minutes away"
        );

        assert!(
            (58_000..=62_000).contains(&session.balance_ms),
            "about one minute of balance should remain, got {}",
            session.balance_ms
        );

        session.stage = FocusStage::Focusing;
        run_ticks(&mut session, &settings, 3);
        assert!(
            session.balance_ms < 66_000,
            "returning for 3 seconds should add about 3 seconds, got {}",
            session.balance_ms
        );

        session.stage = FocusStage::Away {
            started_at: Instant::now() - Duration::from_secs(11),
        };
        let expired = run_ticks(&mut session, &settings, 120);
        assert_eq!(expired, 1, "the refilled balance should trigger one alarm");
        assert_eq!(
            session.alarm_count, 1,
            "cooldown should suppress repeated alarms"
        );
    }

    #[test]
    fn alarm_stage_does_not_retrigger() {
        let settings = Focus::default();
        let mut session = new_session(&settings);
        session.stage = FocusStage::Alarm;
        session.balance_ms = 0;
        let expired = run_ticks(&mut session, &settings, 600);
        assert_eq!(expired, 0, "alarm stage must not re-trigger");
        assert_eq!(session.balance_ms, 0, "alarm stage must not change balance");
    }

    #[test]
    fn cooldown_clears_after_revival_threshold() {
        let settings = Focus::default();
        let mut session = new_session(&settings);
        session.cooldown_active = true;
        session.balance_ms = 0;
        session.stage = FocusStage::Focusing;

        run_ticks(&mut session, &settings, 10);
        assert!(
            session.cooldown_active,
            "cooldown should remain active after 10 seconds"
        );
        assert!(session.balance_ms < session.revival_threshold_ms());

        run_ticks(&mut session, &settings, 120);
        assert!(
            !session.cooldown_active,
            "cooldown should clear after reaching the revival threshold"
        );
    }

    #[test]
    fn acknowledge_resets_balance_and_starts_cooldown() {
        let state = FocusState::default();
        let settings = Focus::default();
        start_session(&state, &settings);
        acknowledge_alarm(&state);
        let current = snapshot(&state);
        assert!(current.running);
        assert_eq!(current.balance_ms, 0);
    }

    #[test]
    fn snapshot_is_empty_before_start() {
        let state = FocusState::default();
        let current = snapshot(&state);
        assert!(!current.running);
        assert_eq!(current.balance_ms, 0);
    }

    #[test]
    fn starting_existing_session_preserves_balance() {
        let state = FocusState::default();
        let settings = Focus::default();
        start_session(&state, &settings);
        {
            let mut inner = state.inner.lock().unwrap();
            inner.as_mut().unwrap().balance_ms = 12345;
        }
        let current = start_session(&state, &settings);
        assert_eq!(
            current.balance_ms, 12345,
            "restarting should not reset existing balance"
        );
    }

    #[test]
    fn stop_clears_session() {
        let state = FocusState::default();
        start_session(&state, &Focus::default());
        stop_session(&state);
        assert!(!snapshot(&state).running);
    }

    #[test]
    fn window_focus_updates_phase() {
        let state = FocusState::default();
        start_session(&state, &Focus::default());
        set_window_focused(&state, false);
        assert_eq!(snapshot(&state).phase, "away");
        set_window_focused(&state, true);
        assert_eq!(snapshot(&state).phase, "focusing");
    }

    #[test]
    fn window_focus_change_does_not_override_alarm_stage() {
        let state = FocusState::default();
        start_session(&state, &Focus::default());
        {
            let mut inner = state.inner.lock().unwrap();
            inner.as_mut().unwrap().stage = FocusStage::Alarm;
        }
        set_window_focused(&state, false);
        assert_eq!(
            snapshot(&state).phase,
            "alarm",
            "focus changes must not override the alarm stage"
        );
    }
}
