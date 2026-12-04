use std::io::{Read, Write};
use std::net::{Ipv4Addr, SocketAddrV4, TcpListener, TcpStream};
use std::path::PathBuf;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{Emitter, Manager};

use crate::error::{NotaError, Result};

pub const EVENT_UPDATE_INSTALL_REQUESTED: &str = "nota:update-install-requested";
pub const EVENT_QUIT_REQUESTED: &str = "nota:close-requested";

const REQUEST_TIMEOUT: Duration = Duration::from_millis(750);

#[derive(Debug, Deserialize, Serialize)]
struct ControlState {
    pid: u32,
    port: u16,
}

pub struct EditorWindowControl {
    state_path: PathBuf,
}

impl Drop for EditorWindowControl {
    fn drop(&mut self) {
        let current = read_state(&self.state_path);
        if current.is_some_and(|state| state.pid == std::process::id()) {
            let _ = std::fs::remove_file(&self.state_path);
        }
    }
}

fn state_path(pid: u32) -> Result<PathBuf> {
    Ok(crate::paths::config_dir()?.join(format!("editor-window-{pid}.state")))
}

fn read_state(path: &PathBuf) -> Option<ControlState> {
    let text = std::fs::read_to_string(path).ok()?;
    serde_json::from_str(&text).ok()
}

fn focus_window(app: &tauri::AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

pub fn start(app: tauri::AppHandle) -> Result<EditorWindowControl> {
    let listener = TcpListener::bind(SocketAddrV4::new(Ipv4Addr::LOCALHOST, 0))
        .map_err(|error| NotaError::other(format!("Could not bind editor control: {error}")))?;
    let port = listener
        .local_addr()
        .map_err(|error| NotaError::other(format!("Could not read editor control port: {error}")))?
        .port();
    let path = state_path(std::process::id())?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|error| {
            NotaError::other(format!("Could not create editor state directory: {error}"))
        })?;
    }
    let state = ControlState {
        pid: std::process::id(),
        port,
    };
    std::fs::write(
        &path,
        serde_json::to_vec(&state)
            .map_err(|error| NotaError::other(format!("Could not encode editor state: {error}")))?,
    )
    .map_err(|error| NotaError::other(format!("Could not write editor state: {error}")))?;

    std::thread::spawn(move || {
        for stream in listener.incoming() {
            let Ok(mut stream) = stream else {
                continue;
            };
            let mut request = [0_u8; 16];
            let _ = stream.set_read_timeout(Some(Duration::from_millis(250)));
            let read = stream.read(&mut request).unwrap_or(0);
            match request[..read].trim_ascii() {
                b"ping" => {
                    let _ = write!(stream, "ok {}", std::process::id());
                }
                b"update" => {
                    focus_window(&app);
                    let _ = app.emit(EVENT_UPDATE_INSTALL_REQUESTED, ());
                    let _ = write!(stream, "ok {}", std::process::id());
                }
                b"quit" => {
                    focus_window(&app);
                    let _ = app.emit(EVENT_QUIT_REQUESTED, ());
                    let _ = write!(stream, "ok {}", std::process::id());
                }
                _ => {}
            }
        }
    });

    Ok(EditorWindowControl { state_path: path })
}

pub fn is_alive(pid: u32) -> bool {
    request(pid, b"ping\n").is_some()
}

pub fn request_update(pid: u32) -> Result<()> {
    request(pid, b"update\n")
        .map(|_| ())
        .ok_or_else(|| NotaError::other("The owning editor window is no longer running"))
}

pub fn request_quit(pid: u32) -> Result<()> {
    request(pid, b"quit\n")
        .map(|_| ())
        .ok_or_else(|| NotaError::other("The owning editor window is no longer running"))
}

fn request(pid: u32, command: &[u8]) -> Option<u32> {
    let state = read_state(&state_path(pid).ok()?)?;
    if state.pid != pid {
        return None;
    }
    let mut stream = TcpStream::connect_timeout(
        &SocketAddrV4::new(Ipv4Addr::LOCALHOST, state.port).into(),
        REQUEST_TIMEOUT,
    )
    .ok()?;
    let _ = stream.set_read_timeout(Some(REQUEST_TIMEOUT));
    stream.write_all(command).ok()?;
    let mut response = String::new();
    stream.read_to_string(&mut response).ok()?;
    response
        .strip_prefix("ok ")
        .and_then(|pid| pid.trim().parse().ok())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn control_state_round_trips() {
        let state = ControlState {
            pid: 321,
            port: 45678,
        };
        let encoded = serde_json::to_string(&state).unwrap();
        let decoded: ControlState = serde_json::from_str(&encoded).unwrap();
        assert_eq!(decoded.pid, 321);
        assert_eq!(decoded.port, 45678);
    }

    #[test]
    fn state_paths_are_scoped_to_one_editor() {
        let first = state_path(10).unwrap();
        let second = state_path(11).unwrap();
        assert_ne!(first, second);
        assert!(first.to_string_lossy().contains("editor-window-10.state"));
    }
}
