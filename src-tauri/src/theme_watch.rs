use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError, Sender};
use std::sync::Arc;
use std::thread::{self, JoinHandle};
use std::time::Duration;

use notify::{Config, PollWatcher, RecursiveMode, Watcher};
use tauri::Emitter;

const DEBOUNCE: Duration = Duration::from_millis(120);
const IDLE_POLL: Duration = Duration::from_secs(1);
const SCAN_INTERVAL: Duration = Duration::from_millis(700);

pub struct ThemeWatch {
    watcher: Option<PollWatcher>,
    stopped: Arc<AtomicBool>,
    wake: Sender<()>,
    worker: Option<JoinHandle<()>>,
}

impl ThemeWatch {
    pub fn start(app: tauri::AppHandle) -> Self {
        let Ok(document_dir) = crate::paths::user_themes_dir() else {
            return Self::disabled();
        };
        let Ok(ui_dir) = crate::paths::user_ui_styles_dir() else {
            return Self::disabled();
        };
        if let Err(error) = crate::paths::ensure_dir(&document_dir) {
            crate::debug_log!(
                "[nota] could not create document theme directory {}: {error}",
                document_dir.display()
            );
        }
        if let Err(error) = crate::paths::ensure_dir(&ui_dir) {
            crate::debug_log!(
                "[nota] could not create UI theme directory {}: {error}",
                ui_dir.display()
            );
        }

        let stopped = Arc::new(AtomicBool::new(false));
        let (change_tx, change_rx) = mpsc::channel::<()>();
        let stopped_for_watch = stopped.clone();
        let change_tx_for_watch = change_tx.clone();
        let mut watcher = match PollWatcher::new(
            move |result: notify::Result<notify::Event>| {
                if stopped_for_watch.load(Ordering::Relaxed) {
                    return;
                }
                let Ok(event) = result else {
                    return;
                };
                if matches!(event.kind, notify::EventKind::Access(_)) {
                    return;
                }
                let _ = change_tx_for_watch.send(());
            },
            Config::default().with_poll_interval(SCAN_INTERVAL),
        ) {
            Ok(watcher) => watcher,
            Err(error) => {
                crate::debug_log!("[nota] could not start theme watcher: {error}");
                return Self::disabled();
            }
        };

        let mut watched_any = false;
        for directory in [&document_dir, &ui_dir] {
            match watcher.watch(directory, RecursiveMode::Recursive) {
                Ok(()) => watched_any = true,
                Err(error) => crate::debug_log!(
                    "[nota] could not watch theme directory {}: {error}",
                    directory.display()
                ),
            }
        }
        if !watched_any {
            return Self::disabled();
        }

        let app_for_worker = app;
        let stopped_for_worker = stopped.clone();
        let worker = thread::Builder::new()
            .name("nota-theme-watch".to_owned())
            .spawn(move || {
                while !stopped_for_worker.load(Ordering::Relaxed) {
                    match change_rx.recv_timeout(IDLE_POLL) {
                        Ok(()) => {}
                        Err(RecvTimeoutError::Timeout) => continue,
                        Err(RecvTimeoutError::Disconnected) => break,
                    }

                    while change_rx.recv_timeout(DEBOUNCE).is_ok() {}
                    if stopped_for_worker.load(Ordering::Relaxed) {
                        break;
                    }
                    if let Err(error) = app_for_worker.emit("nota:themes-changed", ()) {
                        crate::debug_log!("[nota] could not announce theme changes: {error}");
                    }
                }
            })
            .ok();

        Self {
            watcher: Some(watcher),
            stopped,
            wake: change_tx,
            worker,
        }
    }

    fn disabled() -> Self {
        let (wake, _) = mpsc::channel();
        Self {
            watcher: None,
            stopped: Arc::new(AtomicBool::new(true)),
            wake,
            worker: None,
        }
    }
}

impl Drop for ThemeWatch {
    fn drop(&mut self) {
        self.stopped.store(true, Ordering::Relaxed);
        let _ = self.wake.send(());
        self.watcher.take();
        if let Some(worker) = self.worker.take() {
            let _ = worker.join();
        }
    }
}
