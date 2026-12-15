use std::cmp::Reverse;
use std::collections::{BinaryHeap, HashMap, HashSet};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, RwLock};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use mlua::{LuaSerdeExt, Table, Value as LuaValue};
use serde_json::Value;

use super::events::PluginEventBus;
use super::manifest::Manifest;
use super::types::{PluginMenuItem, PluginPanel, PluginSettingOption};
use crate::error::{NotaError, Result};
use crate::lua::api::timer::TIMER_CALLBACKS_REGISTRY;
use crate::lua::{HostContext, LuaPlugin, LuaWorkerBridge};

static NEXT_WORKER_ID: AtomicU64 = AtomicU64::new(1);

#[derive(Clone, Debug, Default)]
pub struct PluginMetadata {
    pub panels: Vec<PluginPanel>,
    pub menus: Vec<PluginMenuItem>,
    pub commands: HashSet<String>,
    pub setting_options: HashMap<String, Vec<PluginSettingOption>>,
}

pub enum WorkerRequest {
    Call {
        command: String,
        args: Value,
        reply: Sender<std::result::Result<Value, String>>,
    },
    RenderPanel {
        panel: String,
        reply: Sender<std::result::Result<Value, String>>,
    },
    RefreshMetadata {
        reply: Sender<std::result::Result<(), String>>,
    },
    Event {
        channel: String,
        payload: Value,
    },
    ScheduleTimer {
        id: u64,
        delay_ms: u64,
        repeat: bool,
    },
    CancelTimer {
        id: u64,
    },
    Shutdown,
}

#[derive(Clone)]
pub struct PluginClient {
    plugin_id: String,
    sender: Sender<WorkerRequest>,
    metadata: Arc<RwLock<PluginMetadata>>,
}

impl PluginClient {
    pub fn plugin_id(&self) -> &str {
        &self.plugin_id
    }

    pub fn metadata(&self) -> PluginMetadata {
        self.metadata
            .read()
            .map(|value| value.clone())
            .unwrap_or_default()
    }

    pub fn call_command(&self, command: &str, args: Value) -> Result<Value> {
        self.request(|reply| WorkerRequest::Call {
            command: command.to_owned(),
            args,
            reply,
        })
    }

    pub fn render_panel(&self, panel: &str) -> Result<Value> {
        self.request(|reply| WorkerRequest::RenderPanel {
            panel: panel.to_owned(),
            reply,
        })
    }

    pub fn refresh_metadata(&self) -> Result<()> {
        self.request(|reply| WorkerRequest::RefreshMetadata { reply })
    }

    fn request<T: Send + 'static>(
        &self,
        build: impl FnOnce(Sender<std::result::Result<T, String>>) -> WorkerRequest,
    ) -> Result<T> {
        let (reply, receive) = mpsc::channel();
        self.sender
            .send(build(reply))
            .map_err(|_| NotaError::other(format!(
                "Extension {} stopped responding",
                self.plugin_id
            )))?;
        match receive.recv() {
            Ok(Ok(value)) => Ok(value),
            Ok(Err(error)) => Err(NotaError::other(error)),
            Err(_) => Err(NotaError::other(format!(
                "Extension {} stopped before answering",
                self.plugin_id
            ))),
        }
    }
}

pub struct PluginRuntime {
    pub client: PluginClient,
    sender: Sender<WorkerRequest>,
    join: Option<JoinHandle<()>>,
}

impl PluginRuntime {
    pub fn spawn(
        manifest: Manifest,
        ctx: HostContext,
        events: Arc<PluginEventBus>,
    ) -> std::result::Result<Self, String> {
        let worker_id = NEXT_WORKER_ID.fetch_add(1, Ordering::Relaxed);
        let (sender, receiver) = mpsc::channel();
        let (ready_sender, ready_receiver) = mpsc::sync_channel(1);
        let metadata = Arc::new(RwLock::new(PluginMetadata::default()));
        let worker_metadata = metadata.clone();
        let bus = events.clone();
        let worker_bus = events.clone();
        let worker_sender = sender.clone();
        let plugin_id = manifest.meta.id.clone();
        let thread_name = format!("nota-plugin-{plugin_id}");

        bus.register_worker(worker_id, sender.clone());

        let join = thread::Builder::new()
            .name(thread_name)
            .spawn(move || {
                let worker_ctx = HostContext {
                    worker: Some(Arc::new(LuaWorkerBridge {
                        worker_id,
                        events: worker_bus.clone(),
                        sender: worker_sender,
                    })),
                    ..ctx
                };
                let lua = LuaPlugin::load(manifest.clone(), worker_ctx);
                if !lua.is_loaded() {
                    let reason = match &lua.state {
                        crate::lua::PluginState::Failed(reason) => reason.clone(),
                        _ => "extension did not load".to_owned(),
                    };
                    let _ = ready_sender.send(Err(reason));
                    worker_bus.remove_worker(worker_id);
                    return;
                }

                let initial = collect_metadata(&lua, &manifest, true);
                if let Ok(mut slot) = worker_metadata.write() {
                    *slot = initial;
                }
                if ready_sender.send(Ok(())).is_err() {
                    lua.unload();
                    worker_bus.remove_worker(worker_id);
                    return;
                }

                run_worker(lua, manifest, receiver, worker_metadata, worker_bus, worker_id);
            })
            .map_err(|error| format!("Could not start extension worker: {error}"))?;

        match ready_receiver.recv() {
            Ok(Ok(())) => Ok(Self {
                client: PluginClient {
                    plugin_id,
                    sender: sender.clone(),
                    metadata,
                },
                sender,
                join: Some(join),
            }),
            Ok(Err(reason)) => {
                let _ = join.join();
                Err(reason)
            }
            Err(_) => {
                let _ = join.join();
                Err("Extension worker stopped while loading".to_owned())
            }
        }
    }

    pub fn shutdown(&mut self) {
        let _ = self.sender.send(WorkerRequest::Shutdown);
        if let Some(join) = self.join.take() {
            let _ = join.join();
        }
    }
}

impl Drop for PluginRuntime {
    fn drop(&mut self) {
        if self.join.is_some() {
            let _ = self.sender.send(WorkerRequest::Shutdown);
        }
    }
}

struct TimerSpec {
    delay: Duration,
    repeat: bool,
    next: Instant,
}

fn run_worker(
    lua: LuaPlugin,
    manifest: Manifest,
    receiver: Receiver<WorkerRequest>,
    metadata: Arc<RwLock<PluginMetadata>>,
    events: Arc<PluginEventBus>,
    worker_id: u64,
) {
    let mut timers: HashMap<u64, TimerSpec> = HashMap::new();
    let mut deadlines: BinaryHeap<Reverse<(Instant, u64)>> = BinaryHeap::new();

    loop {
        run_due_timers(&lua, &manifest, &metadata, &mut timers, &mut deadlines);
        let wait = next_wait(&mut deadlines, &timers);
        let request = match wait {
            Some(wait) => match receiver.recv_timeout(wait) {
                Ok(request) => request,
                Err(mpsc::RecvTimeoutError::Timeout) => continue,
                Err(mpsc::RecvTimeoutError::Disconnected) => break,
            },
            None => match receiver.recv() {
                Ok(request) => request,
                Err(_) => break,
            },
        };

        match request {
            WorkerRequest::Call {
                command,
                args,
                reply,
            } => {
                let result = call_command(&lua, &command, &args);
                refresh_declarations(&lua, &manifest, &metadata);
                let _ = reply.send(result);
            }
            WorkerRequest::RenderPanel { panel, reply } => {
                let result = crate::lua::api::ui::render_panel_content(
                    &lua.lua,
                    &manifest.meta.id,
                    &panel,
                )
                .and_then(|value| {
                    serde_json::to_value(value)
                        .map_err(|error| NotaError::other(error.to_string()))
                })
                .map_err(|error| error.to_string());
                refresh_declarations(&lua, &manifest, &metadata);
                let _ = reply.send(result);
            }
            WorkerRequest::RefreshMetadata { reply } => {
                refresh_metadata(&lua, &manifest, &metadata);
                let _ = reply.send(Ok(()));
            }
            WorkerRequest::Event { channel, payload } => {
                if let Err(error) = crate::lua::api::dispatch_event(&lua.lua, &channel, &payload) {
                    crate::debug_log!("[nota] plugin {} event failed: {error}", manifest.meta.id);
                }
                refresh_declarations(&lua, &manifest, &metadata);
            }
            WorkerRequest::ScheduleTimer {
                id,
                delay_ms,
                repeat,
            } => {
                if timers.len() >= crate::lua::api::timer::MAX_TIMERS_PER_PLUGIN {
                    crate::debug_log!(
                        "[nota] plugin {} reached its timer limit",
                        manifest.meta.id
                    );
                    continue;
                }
                let delay = Duration::from_millis(delay_ms);
                let next = Instant::now() + delay;
                timers.insert(
                    id,
                    TimerSpec {
                        delay,
                        repeat,
                        next,
                    },
                );
                deadlines.push(Reverse((next, id)));
            }
            WorkerRequest::CancelTimer { id } => {
                timers.remove(&id);
            }
            WorkerRequest::Shutdown => break,
        }
    }

    lua.unload();
    events.remove_worker(worker_id);
}

fn next_wait(
    deadlines: &mut BinaryHeap<Reverse<(Instant, u64)>>,
    timers: &HashMap<u64, TimerSpec>,
) -> Option<Duration> {
    while let Some(Reverse((_, id))) = deadlines.peek().copied() {
        let Some(spec) = timers.get(&id) else {
            deadlines.pop();
            continue;
        };
        if spec.next <= Instant::now() {
            return Some(Duration::ZERO);
        }
        return Some(spec.next.saturating_duration_since(Instant::now()));
    }
    None
}

fn run_due_timers(
    lua: &LuaPlugin,
    manifest: &Manifest,
    metadata: &Arc<RwLock<PluginMetadata>>,
    timers: &mut HashMap<u64, TimerSpec>,
    deadlines: &mut BinaryHeap<Reverse<(Instant, u64)>>,
) {
    let now = Instant::now();
    let mut fired = false;
    while let Some(Reverse((deadline, id))) = deadlines.peek().copied() {
        if deadline > now {
            break;
        }
        deadlines.pop();
        let Some(spec) = timers.get(&id) else {
            continue;
        };
        if spec.next != deadline {
            continue;
        }
        fired = true;

        let callback = lua
            .lua
            .named_registry_value::<Table>(TIMER_CALLBACKS_REGISTRY)
            .ok()
            .and_then(|table| table.get::<mlua::Function>(id).ok());
        let Some(callback) = callback else {
            timers.remove(&id);
            continue;
        };

        let result = crate::lua::rearm_lua_execution_budget(&lua.lua).and_then(|_| {
            callback
                .call::<()>(())
                .map_err(|error| NotaError::other(error.to_string()))
        });
        if let Err(error) = result {
            crate::debug_log!(
                "[nota] plugin {} timer callback failed: {error}",
                manifest.meta.id
            );
            timers.remove(&id);
            remove_timer_callback(&lua.lua, id);
            continue;
        }

        if let Some(spec) = timers.get_mut(&id) {
            if spec.repeat {
                spec.next = Instant::now() + spec.delay;
                deadlines.push(Reverse((spec.next, id)));
            } else {
                timers.remove(&id);
                remove_timer_callback(&lua.lua, id);
            }
        }
    }
    if fired {
        refresh_declarations(lua, manifest, metadata);
    }
}

fn remove_timer_callback(lua: &mlua::Lua, id: u64) {
    if let Ok(table) = lua.named_registry_value::<Table>(TIMER_CALLBACKS_REGISTRY) {
        let _ = table.raw_set(id, LuaValue::Nil);
    }
}

fn call_command(lua: &LuaPlugin, command: &str, args: &Value) -> std::result::Result<Value, String> {
    let lua_args = crate::lua::api::json_to_lua(&lua.lua, args)
        .map_err(|error| format!("Could not convert arguments: {error}"))?;
    let result = lua
        .call_command(command, lua_args)
        .map_err(|error| error.to_string())?;
    lua.lua
        .from_value::<Value>(result)
        .map_err(|error| format!("Could not convert the return value: {error}"))
}

fn refresh_declarations(lua: &LuaPlugin, manifest: &Manifest, metadata: &Arc<RwLock<PluginMetadata>>) {
    let mut next = collect_metadata(lua, manifest, false);
    if let Ok(current) = metadata.read() {
        next.setting_options = current.setting_options.clone();
    }
    if let Ok(mut slot) = metadata.write() {
        slot.panels = next.panels;
        slot.menus = next.menus;
        slot.commands = next.commands;
    }
}

fn refresh_metadata(lua: &LuaPlugin, manifest: &Manifest, metadata: &Arc<RwLock<PluginMetadata>>) {
    let next = collect_metadata(lua, manifest, true);
    if let Ok(mut slot) = metadata.write() {
        *slot = next;
    }
}

fn collect_metadata(lua: &LuaPlugin, manifest: &Manifest, with_options: bool) -> PluginMetadata {
    PluginMetadata {
        panels: crate::plugin::read_panels(&lua.lua, &manifest.meta.id),
        menus: crate::plugin::read_registered_menu_items(&lua.lua, &manifest.meta.id),
        commands: command_names(&lua.lua),
        setting_options: if with_options {
            collect_setting_options(lua, manifest)
        } else {
            HashMap::new()
        },
    }
}

fn command_names(lua: &mlua::Lua) -> HashSet<String> {
    let Ok(commands) = lua.named_registry_value::<Table>("nota_commands") else {
        return HashSet::new();
    };
    commands
        .pairs::<LuaValue, LuaValue>()
        .filter_map(|pair| match pair {
            Ok((LuaValue::String(name), LuaValue::Function(_))) => {
                Some(name.to_string_lossy().to_string())
            }
            _ => None,
        })
        .collect()
}

fn collect_setting_options(
    lua: &LuaPlugin,
    manifest: &Manifest,
) -> HashMap<String, Vec<PluginSettingOption>> {
    let mut out = HashMap::new();
    for setting in &manifest.settings {
        if setting.kind != "select" || setting.options_command.is_empty() {
            continue;
        }
        let Ok(LuaValue::Table(items)) =
            lua.call_command(&setting.options_command, LuaValue::Nil)
        else {
            continue;
        };
        let options = items
            .sequence_values::<Table>()
            .filter_map(|item| {
                let item = item.ok()?;
                let value = item.get::<String>("value").ok()?;
                if value.is_empty()
                    && item.get::<Option<String>>("label").ok().flatten().is_none()
                {
                    return None;
                }
                let label = item
                    .get::<Option<String>>("label")
                    .ok()
                    .flatten()
                    .unwrap_or_else(|| value.clone());
                Some(PluginSettingOption {
                    value,
                    label,
                    editable: item
                        .get::<Option<bool>>("editable")
                        .ok()
                        .flatten()
                        .unwrap_or(false),
                    deletable: item
                        .get::<Option<bool>>("deletable")
                        .ok()
                        .flatten()
                        .unwrap_or(false),
                })
            })
            .collect();
        out.insert(setting.key.clone(), options);
    }
    out
}
