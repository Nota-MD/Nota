use std::path::{Path, PathBuf};
use std::time::Duration;

use mlua::{Lua, Table, Value};

use super::{lua_err, mlua_to_nota};
use crate::error::{NotaError, Result as NotaResult};
use crate::lua::HostContext;
use crate::proc::{run_capture, Ran, RunOpts};

const ALLOWED_COMMANDS: [&str; 3] = ["git", "pandoc", "slidev"];
const DEFAULT_TIMEOUT: Duration = Duration::from_secs(30);
const MAX_TIMEOUT: Duration = Duration::from_secs(300);
const MAX_ARGS: usize = 64;
const MAX_ARG_BYTES: usize = 4096;
const MAX_ARGUMENT_BYTES: usize = 32 * 1024;
const MAX_STDIN_BYTES: usize = 1024 * 1024;
const MAX_OUTPUT_BYTES: usize = 2 * 1024 * 1024;

pub fn build(lua: &Lua, ctx: &HostContext) -> NotaResult<Table> {
    let table = lua.create_table().map_err(mlua_to_nota)?;
    let ctx = ctx.clone();
    let run = lua
        .create_function(move |lua, spec: Table| run_table(lua, &ctx, &spec))
        .map_err(mlua_to_nota)?;
    table.set("run", run).map_err(mlua_to_nota)?;
    Ok(table)
}

fn run_table(lua: &Lua, ctx: &HostContext, spec: &Table) -> mlua::Result<Table> {
    let command: String = spec
        .get("command")
        .map_err(|_| mlua::Error::RuntimeError("nota.process.run requires `command`".to_owned()))?;
    check_command(&command)?;
    let args = read_args(spec.get::<Option<Table>>("args").ok().flatten())?;
    let cwd = resolve_cwd(ctx, spec.get::<Option<String>>("cwd").ok().flatten())
        .map_err(lua_err)?;
    let timeout = read_timeout(spec)?;
    let stdin = spec
        .get::<Option<String>>("stdin")
        .ok()
        .flatten()
        .filter(|text| !text.is_empty());
    if stdin.as_ref().is_some_and(|text| text.len() > MAX_STDIN_BYTES) {
        return Err(mlua::Error::RuntimeError(format!(
            "nota.process.run stdin is above the {MAX_STDIN_BYTES} byte limit"
        )));
    }

    let mut options = RunOpts::timeout(timeout).cwd(&cwd);
    if let Some(stdin) = stdin {
        options = options.stdin(stdin);
    }
    let out = lua.create_table()?;
    out.set("command", command.clone())?;
    out.set("cwd", cwd.to_string_lossy().to_string())?;
    match run_capture(&command, &args, options) {
        Ran::Done { ok, stdout, stderr } => {
            let (stdout, stdout_truncated) = limit_output(stdout);
            let (stderr, stderr_truncated) = limit_output(stderr);
            out.set("ok", ok)?;
            out.set("stdout", stdout)?;
            out.set("stderr", stderr)?;
            out.set("stdout_truncated", stdout_truncated)?;
            out.set("stderr_truncated", stderr_truncated)?;
        }
        Ran::NoProgram => {
            out.set("ok", false)?;
            out.set("error", format!("Command `{command}` was not found"))?;
        }
        Ran::Timeout => {
            out.set("ok", false)?;
            out.set("timed_out", true)?;
            out.set(
                "error",
                format!(
                    "Command `{command}` exceeded its {} ms timeout",
                    timeout.as_millis()
                ),
            )?;
        }
        Ran::Failed(error) => {
            out.set("ok", false)?;
            out.set("error", error)?;
        }
    }
    Ok(out)
}

fn check_command(command: &str) -> mlua::Result<()> {
    if ALLOWED_COMMANDS.contains(&command) {
        return Ok(());
    }
    Err(mlua::Error::RuntimeError(format!(
        "Command `{command}` is not allowed through nota.process; allowed commands: {}",
        ALLOWED_COMMANDS.join(", ")
    )))
}

fn read_args(table: Option<Table>) -> mlua::Result<Vec<String>> {
    let Some(table) = table else {
        return Ok(Vec::new());
    };
    if table.raw_len() > MAX_ARGS {
        return Err(mlua::Error::RuntimeError(format!(
            "nota.process.run accepts at most {MAX_ARGS} arguments"
        )));
    }
    let mut args = Vec::new();
    let mut total = 0usize;
    for value in table.sequence_values::<Value>() {
        let Value::String(value) = value? else {
            return Err(mlua::Error::RuntimeError(
                "nota.process.run arguments must be strings".to_owned(),
            ));
        };
        let value = value.to_str()?.to_owned();
        if value.len() > MAX_ARG_BYTES {
            return Err(mlua::Error::RuntimeError(format!(
                "A process argument is {} bytes, above the {MAX_ARG_BYTES} byte limit",
                value.len()
            )));
        }
        if value.contains('\0') {
            return Err(mlua::Error::RuntimeError(
                "A process argument cannot contain a NUL byte".to_owned(),
            ));
        }
        total += value.len();
        if total > MAX_ARGUMENT_BYTES {
            return Err(mlua::Error::RuntimeError(format!(
                "nota.process.run arguments exceed the {MAX_ARGUMENT_BYTES} byte total limit"
            )));
        }
        args.push(value);
    }
    Ok(args)
}

fn read_timeout(spec: &Table) -> mlua::Result<Duration> {
    let timeout_ms = spec.get::<Option<u64>>("timeout_ms").ok().flatten();
    let Some(timeout_ms) = timeout_ms else {
        return Ok(DEFAULT_TIMEOUT);
    };
    if timeout_ms == 0 {
        return Err(mlua::Error::RuntimeError(
            "timeout_ms cannot be 0".to_owned(),
        ));
    }
    Ok(Duration::from_millis(timeout_ms).min(MAX_TIMEOUT))
}

fn resolve_cwd(ctx: &HostContext, requested: Option<String>) -> NotaResult<PathBuf> {
    let root = sandbox_root(ctx)?;
    let candidate = match requested {
        Some(value) => {
            let path = Path::new(&value);
            if path.is_absolute() {
                path.to_path_buf()
            } else {
                root.join(path)
            }
        }
        None => root.clone(),
    };
    let real = candidate.canonicalize().map_err(|source| NotaError::Read {
        path: candidate,
        source,
    })?;
    if !real.is_dir() {
        return Err(NotaError::other(format!(
            "nota.process.run cwd is not a directory: {}",
            real.display()
        )));
    }
    if !real.starts_with(&root) {
        return Err(NotaError::other(format!(
            "nota.process.run cwd must remain inside the workspace sandbox: {}",
            real.display()
        )));
    }
    Ok(real)
}

fn sandbox_root(ctx: &HostContext) -> NotaResult<PathBuf> {
    let workspace = ctx.workspace.lock().unwrap().clone();
    let document = ctx
        .documents
        .lock()
        .unwrap()
        .active()
        .and_then(|document| document.path.clone())
        .and_then(|path| path.parent().map(Path::to_path_buf));
    let root = workspace.or(document).ok_or_else(|| {
        NotaError::other("nota.process.run requires a workspace or a saved active document")
    })?;
    root.canonicalize().map_err(|source| NotaError::Read {
        path: root,
        source,
    })
}

fn limit_output(mut text: String) -> (String, bool) {
    if text.len() <= MAX_OUTPUT_BYTES {
        return (text, false);
    }
    let mut end = MAX_OUTPUT_BYTES;
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    text.truncate(end);
    (text, true)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_declared_commands_are_allowed() {
        for command in ALLOWED_COMMANDS {
            assert!(check_command(command).is_ok());
        }
        for command in ["sh", "bash", "/usr/bin/git", "npx"] {
            assert!(check_command(command).is_err());
        }
    }

    #[test]
    fn arguments_are_bounded_and_string_only() {
        let lua = Lua::new();
        let table = lua.create_table().unwrap();
        table.set(1, "status").unwrap();
        table.set(2, "--short").unwrap();
        assert_eq!(read_args(Some(table)).unwrap(), ["status", "--short"]);

        let bad = lua.create_table().unwrap();
        bad.set(1, 1).unwrap();
        assert!(read_args(Some(bad)).is_err());
    }

    #[test]
    fn output_is_truncated_on_a_utf8_boundary() {
        let over = "a".repeat(MAX_OUTPUT_BYTES - 1) + "中";
        let (text, truncated) = limit_output(over);
        assert!(truncated);
        assert!(text.len() <= MAX_OUTPUT_BYTES);
        assert!(std::str::from_utf8(text.as_bytes()).is_ok());
    }
}
