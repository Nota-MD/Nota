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

pub fn begin_session(state: &FocusState, settings: &Focus) -> FocusSnapshot {
    let mut inner = match state.inner.lock() {
        Ok(g) => g,
        Err(p) => p.into_inner(),
    };

    if let Some(s) = inner.as_ref() {
        return build_snapshot(s, settings);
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
        Ok(g) => g,
        Err(p) => p.into_inner(),
    };
    *inner = None;
    FocusSnapshot::empty()
}

pub fn current_snapshot(state: &FocusState) -> FocusSnapshot {
    let inner = match state.inner.lock() {
        Ok(g) => g,
        Err(p) => p.into_inner(),
    };
    match inner.as_ref() {
        None => FocusSnapshot::empty(),

        Some(s) => build_snapshot(s, &Focus::default()),
    }
}

pub fn update_window_focus(state: &FocusState, focused: bool) {
    let mut inner = match state.inner.lock() {
        Ok(g) => g,
        Err(p) => p.into_inner(),
    };
    let Some(s) = inner.as_mut() else { return };
    match (focused, s.stage) {
        (true, FocusStage::Away { .. }) => s.stage = FocusStage::Focusing,

        (false, FocusStage::Focusing) => {
            s.stage = FocusStage::Away {
                started_at: Instant::now(),
            }
        }
        _ => {}
    }
}

pub fn acknowledge_alarm(state: &FocusState) -> FocusSnapshot {
    let mut inner = match state.inner.lock() {
        Ok(g) => g,
        Err(p) => p.into_inner(),
    };
    let Some(s) = inner.as_mut() else {
        return FocusSnapshot::empty();
    };
    s.stage = FocusStage::Focusing;
    s.balance_ms = 0;
    s.cooldown_active = true;
    build_snapshot(s, &Focus::default())
}

fn build_snapshot(s: &FocusSession, settings: &Focus) -> FocusSnapshot {
    let now = Instant::now();

    let phase_name = s.stage.as_str();
    let away_elapsed = match s.stage {
        FocusStage::Away { started_at } => now.saturating_duration_since(started_at),
        _ => Duration::ZERO,
    };
    FocusSnapshot {
        running: true,
        balance_ms: s.balance_ms,
        cap_ms: s.cap_ms,
        phase: phase_name,
        away_ms: away_elapsed.as_millis() as u64,
        elapsed_ms: now.saturating_duration_since(s.started_at).as_millis() as u64,
        grace_ms: settings.grace_seconds as u64 * 1000,
        focused_ms: s.focused_duration.as_millis() as u64,
        away_total_ms: s.away_duration.as_millis() as u64,
        alarms: s.alarm_count,
    }
}

enum TickOutcome {
    Idle,
    AlarmTriggered,
}

fn process_tick(s: &mut FocusSession, settings: &Focus, now: Instant) -> TickOutcome {
    let elapsed_since_tick = now.saturating_duration_since(s.last_tick_at);
    s.last_tick_at = now;
    let delta_ms = elapsed_since_tick.as_millis() as i64;
    if delta_ms <= 0 {
        return TickOutcome::Idle;
    }

    match s.stage {
        FocusStage::Focusing => {
            s.focused_duration += elapsed_since_tick;
            s.balance_ms = (s.balance_ms + settings.gain(delta_ms)).min(s.cap_ms);
        }
        FocusStage::Away { started_at } => {
            let away_elapsed = now.saturating_duration_since(started_at);
            let grace_duration = Duration::from_secs(settings.grace_seconds as u64);
            if away_elapsed > grace_duration {
                let drained_ms = settings.drain(delta_ms);
                s.away_duration += elapsed_since_tick;
                s.balance_ms = (s.balance_ms - drained_ms).max(0);
            }
        }

        FocusStage::Alarm => {}
    }

    if s.cooldown_active && s.balance_ms >= s.revival_threshold_ms() {
        s.cooldown_active = false;
    }

    if s.balance_ms <= 0 && !s.cooldown_active && s.stage != FocusStage::Alarm {
        s.stage = FocusStage::Alarm;
        s.alarm_count += 1;
        s.cooldown_active = true;
        return TickOutcome::AlarmTriggered;
    }
    TickOutcome::Idle
}

pub fn spawn_tick_loop(app: tauri::AppHandle) {
    std::thread::spawn(move || loop {
        std::thread::sleep(TICK_INTERVAL);

        let Some(state) = app.try_state::<FocusState>() else {
            continue;
        };
        let Some(app_state) = app.try_state::<crate::state::AppState>() else {
            continue;
        };

        let settings = match app_state.settings.lock() {
            Ok(g) => g.focus.clone(),
            Err(_) => continue,
        };

        let (snapshot, alarm_triggered, stage) = {
            let mut inner = match state.inner.lock() {
                Ok(g) => g,
                Err(p) => p.into_inner(),
            };
            let Some(s) = inner.as_mut() else { continue };
            let r = process_tick(s, &settings, Instant::now());
            (
                build_snapshot(s, &settings),
                matches!(r, TickOutcome::AlarmTriggered),
                s.stage,
            )
        };

        let _ = app.emit(EVENT_FOCUS, &snapshot);

        if alarm_triggered {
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

    fn advance_ticks(s: &mut FocusSession, settings: &Focus, tick_count: u32) -> u32 {
        let mut t = Instant::now();
        let mut alarm_triggered = 0;
        for _ in 0..tick_count {
            t += Duration::from_secs(1);
            if matches!(process_tick(s, settings, t), TickOutcome::AlarmTriggered) {
                alarm_triggered += 1;
            }
        }
        alarm_triggered
    }

    #[test]
    fn focusing_before_cooldown_refills_to_cap() {
        let settings = Focus::default();
        let mut s = new_session(&settings);

        s.balance_ms = 0;
        advance_ticks(&mut s, &settings, 3600);
        assert_eq!(s.balance_ms, settings.cap_millis());
        assert_eq!(s.alarm_count, 0);
    }

    #[test]
    fn away_time_triggers_only_one_alarm_during_cooldown() {
        let settings = Focus::default();
        let mut s = new_session(&settings);

        s.stage = FocusStage::Away {
            started_at: Instant::now() - Duration::from_secs(60),
        };
        let alarm_triggered = advance_ticks(&mut s, &settings, 25 * 60);
        assert_eq!(
            alarm_triggered, 1,
            "the default settings should trigger only one alarm during cooldown",
        );
        assert_eq!(s.balance_ms, 0);
    }

    #[test]
    fn grace_period_preserves_balance() {
        let settings = Focus::default();
        let mut s = new_session(&settings);
        let initial_balance = s.balance_ms;
        s.stage = FocusStage::Away {
            started_at: Instant::now(),
        };

        advance_ticks(&mut s, &settings, 5);
        assert_eq!(
            s.balance_ms, initial_balance,
            "balance should not be reduced during the grace period",
        );
    }

    #[test]
    fn away_time_after_grace_drains_balance() {
        let settings = Focus::default();
        let mut s = new_session(&settings);
        let initial_balance = s.balance_ms;
        s.stage = FocusStage::Away {
            started_at: Instant::now() - Duration::from_secs(11),
        };
        advance_ticks(&mut s, &settings, 10);

        let drained_ms = initial_balance - s.balance_ms;
        assert!(
            (9_000..=11_000).contains(&drained_ms),
            "about ten seconds should be drained, but {drained_ms} ms was drained",
        );
    }

    #[test]
    fn brief_focus_restores_some_balance_before_the_next_alarm() {
        let settings = Focus::default();
        let mut s = new_session(&settings);

        s.stage = FocusStage::Away {
            started_at: Instant::now() - Duration::from_secs(11),
        };
        advance_ticks(&mut s, &settings, 19 * 60);
        assert_eq!(
            s.alarm_count, 0,
            "nineteen minutes away should not trigger an alarm",
        );

        assert!(
            (58_000..=62_000).contains(&s.balance_ms),
            "nineteen minutes away should leave about one minute, but left {}",
            s.balance_ms,
        );

        s.stage = FocusStage::Focusing;
        advance_ticks(&mut s, &settings, 3);
        assert!(
            s.balance_ms < 66_000,
            "three seconds focused should restore only three seconds, but reached {}",
            s.balance_ms,
        );

        s.stage = FocusStage::Away {
            started_at: Instant::now() - Duration::from_secs(11),
        };
        let alarm_triggered = advance_ticks(&mut s, &settings, 120);
        assert_eq!(
            alarm_triggered, 1,
            "the balance restored by three focused seconds should soon expire",
        );
        assert_eq!(s.alarm_count, 1, "cooldown should prevent a second alarm",);
    }

    #[test]
    fn alarm_stage_does_not_repeat_or_change_balance() {
        let settings = Focus::default();
        let mut s = new_session(&settings);
        s.stage = FocusStage::Alarm;
        s.balance_ms = 0;
        let alarm_triggered = advance_ticks(&mut s, &settings, 600);
        assert_eq!(
            alarm_triggered, 0,
            "the alarm stage should not trigger another alarm",
        );
        assert_eq!(
            s.balance_ms, 0,
            "the alarm stage should not change the balance",
        );
    }

    #[test]
    fn cooldown_clears_at_revival_threshold() {
        let settings = Focus::default();
        let mut s = new_session(&settings);
        s.cooldown_active = true;
        s.balance_ms = 0;
        s.stage = FocusStage::Focusing;

        advance_ticks(&mut s, &settings, 10);
        assert!(
            s.cooldown_active,
            "ten seconds of focus should not clear cooldown",
        );
        assert!(s.balance_ms < s.revival_threshold_ms());

        advance_ticks(&mut s, &settings, 120);
        assert!(
            !s.cooldown_active,
            "reaching the revival threshold should clear cooldown",
        );
    }

    #[test]
    fn confirm_sets_zero_balance_and_enters_cooldown() {
        let state = FocusState::default();
        let settings = Focus::default();
        begin_session(&state, &settings);
        acknowledge_alarm(&state);
        let snapshot = current_snapshot(&state);
        assert!(snapshot.running);
        assert_eq!(snapshot.balance_ms, 0);
    }

    #[test]
    fn new_state_snapshot_is_empty() {
        let state = FocusState::default();
        let snapshot = current_snapshot(&state);
        assert!(!snapshot.running);
        assert_eq!(snapshot.balance_ms, 0);
    }

    #[test]
    fn second_start_preserves_existing_balance() {
        let state = FocusState::default();
        let settings = Focus::default();
        begin_session(&state, &settings);
        {
            let mut inner = state.inner.lock().unwrap();
            inner.as_mut().unwrap().balance_ms = 12345;
        }
        let snapshot = begin_session(&state, &settings);
        assert_eq!(
            snapshot.balance_ms, 12345,
            "starting again should preserve the existing balance",
        );
    }

    #[test]
    fn stop_clears_session() {
        let state = FocusState::default();
        begin_session(&state, &Focus::default());
        stop_session(&state);
        assert!(!current_snapshot(&state).running);
    }

    #[test]
    fn focus_loss_and_return_update_phase() {
        let state = FocusState::default();
        begin_session(&state, &Focus::default());
        update_window_focus(&state, false);
        assert_eq!(current_snapshot(&state).phase, "away");
        update_window_focus(&state, true);
        assert_eq!(current_snapshot(&state).phase, "focusing");
    }

    #[test]
    fn focus_change_does_not_replace_alarm_stage() {
        let state = FocusState::default();
        begin_session(&state, &Focus::default());
        {
            let mut inner = state.inner.lock().unwrap();
            inner.as_mut().unwrap().stage = FocusStage::Alarm;
        }
        update_window_focus(&state, false);
        assert_eq!(
            current_snapshot(&state).phase,
            "alarm",
            "a focus event must not replace the alarm stage",
        );
    }
}
