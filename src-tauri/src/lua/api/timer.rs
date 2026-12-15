use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

use mlua::{Function, Lua, Table, Value};

use super::mlua_to_nota;
use crate::error::Result as NotaResult;
use crate::lua::LuaWorkerBridge;
use crate::plugin::worker::WorkerRequest;

pub(crate) const TIMER_CALLBACKS_REGISTRY: &str = "nota_timer_callbacks";
pub(crate) const MAX_TIMERS_PER_PLUGIN: usize = 32;
pub(crate) const MIN_TIMER_MS: u64 = 10;
pub(crate) const MAX_TIMER_MS: u64 = 24 * 60 * 60 * 1000;

pub fn build(lua: &Lua, worker: Option<Arc<LuaWorkerBridge>>) -> NotaResult<Table> {
    if lua
        .named_registry_value::<Table>(TIMER_CALLBACKS_REGISTRY)
        .is_err()
    {
        lua.set_named_registry_value(TIMER_CALLBACKS_REGISTRY, lua.create_table().map_err(mlua_to_nota)?)
            .map_err(mlua_to_nota)?;
    }

    let table = lua.create_table().map_err(mlua_to_nota)?;
    let next_id = Arc::new(AtomicU64::new(1));

    let after = schedule_function(lua, worker.clone(), next_id.clone(), false)?;
    table.set("after", after).map_err(mlua_to_nota)?;

    let every = schedule_function(lua, worker.clone(), next_id, true)?;
    table.set("every", every).map_err(mlua_to_nota)?;

    let cancel = lua
        .create_function(move |lua, id: u64| {
            let callbacks: Table = lua.named_registry_value(TIMER_CALLBACKS_REGISTRY)?;
            let existed = matches!(
                callbacks.get::<Value>(id),
                Ok(Value::Function(_)) | Ok(Value::Thread(_))
            );
            callbacks.raw_set(id, Value::Nil)?;
            if existed {
                if let Some(worker) = &worker {
                    worker
                        .sender
                        .send(WorkerRequest::CancelTimer { id })
                        .map_err(|_| {
                            mlua::Error::RuntimeError(
                                "The extension worker is no longer available".to_owned(),
                            )
                        })?;
                }
            }
            Ok(existed)
        })
        .map_err(mlua_to_nota)?;
    table.set("cancel", cancel).map_err(mlua_to_nota)?;

    Ok(table)
}

fn schedule_function(
    lua: &Lua,
    worker: Option<Arc<LuaWorkerBridge>>,
    next_id: Arc<AtomicU64>,
    repeat: bool,
) -> NotaResult<Function> {
    lua.create_function(move |lua, (ms, callback): (u64, Function)| {
        validate_delay(ms)?;
        let worker = worker.as_ref().ok_or_else(|| {
            mlua::Error::RuntimeError(
                "Timers are available only in the extension worker runtime".to_owned(),
            )
        })?;
        let callbacks: Table = lua.named_registry_value(TIMER_CALLBACKS_REGISTRY)?;
        let active = callbacks
            .pairs::<Value, Value>()
            .filter_map(|pair| pair.ok())
            .filter(|(_, value)| matches!(value, Value::Function(_)))
            .count();
        if active >= MAX_TIMERS_PER_PLUGIN {
            return Err(mlua::Error::RuntimeError(format!(
                "The extension already has {MAX_TIMERS_PER_PLUGIN} active timers"
            )));
        }

        let id = next_id.fetch_add(1, Ordering::Relaxed);
        callbacks.raw_set(id, callback)?;
        if worker
            .sender
            .send(WorkerRequest::ScheduleTimer {
                id,
                delay_ms: ms,
                repeat,
            })
            .is_err()
        {
            let _ = callbacks.raw_set(id, Value::Nil);
            return Err(mlua::Error::RuntimeError(
                "The extension worker is no longer available".to_owned(),
            ));
        }
        Ok(id)
    })
    .map_err(mlua_to_nota)
}

pub(crate) fn validate_delay(ms: u64) -> mlua::Result<()> {
    if !(MIN_TIMER_MS..=MAX_TIMER_MS).contains(&ms) {
        return Err(mlua::Error::RuntimeError(format!(
            "Timer delay must be between {MIN_TIMER_MS} and {MAX_TIMER_MS} milliseconds"
        )));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn timer_delay_is_bounded() {
        assert!(validate_delay(MIN_TIMER_MS).is_ok());
        assert!(validate_delay(MAX_TIMER_MS).is_ok());
        assert!(validate_delay(MIN_TIMER_MS - 1).is_err());
        assert!(validate_delay(MAX_TIMER_MS + 1).is_err());
    }
}
