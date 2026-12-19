#[cfg(target_os = "linux")]
use tauri::{Emitter, Manager};

#[cfg(target_os = "linux")]
#[derive(Clone, serde::Serialize)]
struct PinchZoomEvent {
    phase: &'static str,
    scale: f64,
}

#[cfg(target_os = "linux")]
pub fn configure(app: &tauri::AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let event_window = window.clone();
    if let Err(error) = window.with_webview(move |webview| {
        use gtk::glib::Propagation;
        use gtk::prelude::WidgetExt;

        webview.inner().connect_event(move |_, event| {
            let Some(pinch) = event.downcast_ref::<gtk::gdk::EventTouchpadPinch>() else {
                return Propagation::Proceed;
            };
            let raw: &gtk::gdk::ffi::GdkEventTouchpadPinch = pinch.as_ref();
            let phase = match raw.phase {
                0 => "begin",
                1 => "update",
                2 => "end",
                _ => "cancel",
            };
            let scale = raw.scale;
            crate::debug_log!("[nota] pinch zoom phase={phase} scale={scale:.4}");
            let _ = event_window.emit(
                "nota:pinch-zoom",
                PinchZoomEvent { phase, scale },
            );
            Propagation::Stop
        });
    }) {
        crate::debug_log!("[nota] Linux pinch interception unavailable: {error}");
    }
}

#[cfg(not(target_os = "linux"))]
pub fn configure(_app: &tauri::AppHandle) {}
