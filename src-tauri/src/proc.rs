use std::ffi::OsStr;
use std::io::Write;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::time::Duration;

pub(crate) fn background_command(program: impl AsRef<OsStr>) -> Command {
    let mut command = Command::new(program);
    hide_console_window(&mut command);
    command
}

/// Build a command that intentionally owns a visible GUI window.
///
/// This bypasses `CREATE_NO_WINDOW` because hiding the process would also hide
/// the browser or system application the user is expected to interact with.
pub(crate) fn visible_command(program: impl AsRef<OsStr>) -> Command {
    Command::new(program)
}

/** Create a visible console process for explicit diagnostic surfaces. */
pub fn console_command(program: impl AsRef<OsStr>) -> Command {
    Command::new(program)
}

#[cfg(windows)]
pub(crate) fn hide_console_window(command: &mut Command) {
    use std::os::windows::process::CommandExt;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    command.creation_flags(CREATE_NO_WINDOW);
}

#[cfg(not(windows))]
pub(crate) fn hide_console_window(_command: &mut Command) {}

pub(crate) fn split_command(cmd: &str) -> Option<(String, Vec<String>)> {
    let mut parts = cmd.split_whitespace();
    let program = parts.next()?;
    Some((program.to_string(), parts.map(str::to_string).collect()))
}

pub(crate) fn command_or_default(key: &str, default: &str) -> String {
    std::env::var(key).unwrap_or_else(|_| default.to_string())
}

pub(crate) fn kill_group(pid: u32) {
    let _ = background_command(kill_program())
        .args(kill_args(pid))
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status();
}

#[cfg(unix)]
fn kill_program() -> &'static str {
    "kill"
}

#[cfg(unix)]
fn kill_args(pid: u32) -> Vec<String> {
    vec!["-TERM".to_string(), format!("-{pid}")]
}

#[cfg(windows)]
fn kill_program() -> &'static str {
    "taskkill"
}

#[cfg(windows)]
fn kill_args(pid: u32) -> Vec<String> {
    vec![
        "/T".to_string(),
        "/F".to_string(),
        "/PID".to_string(),
        pid.to_string(),
    ]
}

pub(crate) struct RunOpts {
    pub cwd: Option<PathBuf>,

    pub envs: Vec<(String, String)>,

    pub stdin: Option<String>,
    pub timeout: Duration,
}

impl RunOpts {
    pub(crate) fn timeout(timeout: Duration) -> Self {
        Self {
            cwd: None,
            envs: Vec::new(),
            stdin: None,
            timeout,
        }
    }

    pub(crate) fn cwd(mut self, dir: impl Into<PathBuf>) -> Self {
        self.cwd = Some(dir.into());
        self
    }

    pub(crate) fn env(mut self, key: &str, value: &str) -> Self {
        self.envs.push((key.to_string(), value.to_string()));
        self
    }

    pub(crate) fn stdin(mut self, text: impl Into<String>) -> Self {
        self.stdin = Some(text.into());
        self
    }
}

pub(crate) fn spawn_retrying(command: &mut Command) -> std::io::Result<Child> {
    const WAIT: [Duration; 3] = [
        Duration::from_millis(5),
        Duration::from_millis(20),
        Duration::from_millis(60),
    ];

    hide_console_window(command);
    let mut attempt_index = 0;
    loop {
        match command.spawn() {
            Ok(child) => return Ok(child),
            Err(e) if is_retryable_busy_error(&e) && attempt_index < WAIT.len() => {
                std::thread::sleep(WAIT[attempt_index]);
                attempt_index += 1;
            }
            Err(e) => return Err(e),
        }
    }
}

#[cfg(unix)]
fn is_retryable_busy_error(e: &std::io::Error) -> bool {
    e.raw_os_error() == Some(26)
}

#[cfg(not(unix))]
fn is_retryable_busy_error(_: &std::io::Error) -> bool {
    false
}

#[derive(Debug)]
pub(crate) enum Ran {
    Done {
        ok: bool,
        stdout: String,
        stderr: String,
    },

    NoProgram,

    Timeout,

    Failed(String),
}

pub(crate) fn run_capture(program: &str, args: &[String], opts: RunOpts) -> Ran {
    let mut command = background_command(program);
    command
        .args(args)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    command.stdin(if opts.stdin.is_some() {
        Stdio::piped()
    } else {
        Stdio::null()
    });
    for (k, v) in &opts.envs {
        command.env(k, v);
    }
    if let Some(dir) = &opts.cwd {
        command.current_dir(dir);
    }

    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        command.process_group(0);
    }

    let mut child = match spawn_retrying(&mut command) {
        Ok(c) => c,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ran::NoProgram,
        Err(e) => return Ran::Failed(format!("Could not start `{program}`: {e}")),
    };

    if let Some(text) = opts.stdin {
        if let Some(mut four) = child.stdin.take() {
            std::thread::spawn(move || {
                let _ = four.write_all(text.as_bytes());

                drop(four);
            });
        }
    }

    let pid = child.id();
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let _ = tx.send(child.wait_with_output());
    });

    match rx.recv_timeout(opts.timeout) {
        Ok(Ok(out)) => Ran::Done {
            ok: out.status.success(),
            stdout: String::from_utf8_lossy(&out.stdout).into_owned(),
            stderr: String::from_utf8_lossy(&out.stderr).into_owned(),
        },
        Ok(Err(e)) => Ran::Failed(format!("Could not read `{program}` output: {e}")),
        Err(_) => {
            kill_group(pid);
            Ran::Timeout
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn split_command_output_by_whitespace() {
        assert_eq!(
            split_command("npx @slidev/cli").unwrap(),
            ("npx".to_string(), vec!["@slidev/cli".to_string()])
        );

        assert!(split_command("   ").is_none());
    }

    #[test]
    fn kill_args_match_platform_conventions() {
        #[cfg(unix)]
        {
            let args = kill_args(4321);
            assert_eq!(args, vec!["-TERM".to_string(), "-4321".to_string()]);
            assert!(args[1].starts_with('-'), "组号必须带负号");
            assert_eq!(kill_program(), "kill");
        }
        #[cfg(windows)]
        {
            assert_eq!(kill_args(4321), vec!["/T", "/F", "/PID", "4321"]);
        }
    }

    #[test]
    fn command_or_default_uses_fallback() {
        assert_eq!(
            command_or_default("NOTA_绝对没有这个变量", "默认命令"),
            "默认命令"
        );
    }

    #[test]
    #[cfg(unix)]
    fn run_reports_busy_executable() {
        use std::io::Write as _;
        use std::os::unix::fs::PermissionsExt;
        let dir = std::env::temp_dir().join(format!("nota-proc-test-busy-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let call_current = dir.join("假命令");
        let by_main = {
            let mut f = std::fs::File::create(&call_current).unwrap();
            f.write_all("#!/bin/sh\necho 起来了\n".as_bytes()).unwrap();
            std::fs::set_permissions(&call_current, std::fs::Permissions::from_mode(0o755))
                .unwrap();
            f
        };
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(40));
            drop(by_main);
        });

        let ran = run_capture(
            &call_current.display().to_string(),
            &[],
            RunOpts::timeout(Duration::from_secs(10)),
        );
        match ran {
            Ran::Done { ok, stdout, .. } => {
                assert!(ok);
                assert!(stdout.contains("起来了"), "{stdout}");
            }
            other => panic!("该等一下之后起来，却是 {other:?}"),
        }
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    #[cfg(unix)]
    fn run_captures_stdout() {
        let out = run_capture(
            "printf",
            &["%s".to_string(), "1.2.3".to_string()],
            RunOpts::timeout(Duration::from_secs(10)),
        );
        match out {
            Ran::Done { ok, stdout, .. } => {
                assert!(ok);
                assert_eq!(stdout, "1.2.3");
            }
            other => panic!("应该是跑完了：{other:?}"),
        }
    }

    #[test]
    fn missing_program_is_reported() {
        let out = run_capture(
            "nota-绝对没有这个命令",
            &[],
            RunOpts::timeout(Duration::from_secs(5)),
        );
        assert!(matches!(out, Ran::NoProgram), "{out:?}");
    }

    #[test]
    #[cfg(unix)]
    fn run_reports_timeout() {
        let out = run_capture(
            "sleep",
            &["30".to_string()],
            RunOpts::timeout(Duration::from_millis(300)),
        );
        assert!(matches!(out, Ran::Timeout), "应该是超时：{out:?}");
    }

    #[test]
    #[cfg(unix)]
    fn run_writes_stdin() {
        let out = run_capture(
            "cat",
            &[],
            RunOpts::timeout(Duration::from_secs(10)).stdin("# 标题\n正文 🎉\n"),
        );
        match out {
            Ran::Done { ok, stdout, .. } => {
                assert!(ok);
                assert_eq!(stdout, "# 标题\n正文 🎉\n");
            }
            other => panic!("应该是跑完了：{other:?}"),
        }
    }

    #[test]
    #[cfg(unix)]
    fn non_zero_exit_reports_stderr() {
        let out = run_capture(
            "sh",
            &["-c".to_string(), "echo 坏消息 >&2; exit 3".to_string()],
            RunOpts::timeout(Duration::from_secs(10)),
        );
        match out {
            Ran::Done { ok, stderr, .. } => {
                assert!(!ok);
                assert!(stderr.contains("坏消息"), "{stderr}");
            }
            other => panic!("应该是跑完了但失败：{other:?}"),
        }
    }
}
