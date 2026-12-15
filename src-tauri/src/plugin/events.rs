use std::collections::{HashMap, HashSet};
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex};

use serde_json::Value;

use super::worker::WorkerRequest;

enum BusCommand {
    RegisterWorker {
        id: u64,
        sender: Sender<WorkerRequest>,
    },
    RemoveWorker {
        id: u64,
    },
    Subscribe {
        id: u64,
        channel: String,
    },
    Unsubscribe {
        id: u64,
        channel: String,
    },
    Emit {
        channel: String,
        payload: Value,
    },
}

/// A small event router for plugin-to-plugin and host-to-plugin events.
///
/// Workers never call each other directly. Every delivery crosses this queue,
/// so a slow subscriber cannot hold the sender or the plugin host lock.
pub struct PluginEventBus {
    sender: Mutex<Sender<BusCommand>>,
}

impl PluginEventBus {
    pub fn new() -> Arc<Self> {
        let (sender, receiver) = mpsc::channel::<BusCommand>();
        let _ = std::thread::Builder::new()
            .name("nota-plugin-events".to_owned())
            .spawn(move || run_bus(receiver));
        Arc::new(Self {
            sender: Mutex::new(sender),
        })
    }

    pub fn register_worker(&self, id: u64, sender: Sender<WorkerRequest>) {
        self.send(BusCommand::RegisterWorker { id, sender });
    }

    pub fn remove_worker(&self, id: u64) {
        self.send(BusCommand::RemoveWorker { id });
    }

    pub fn subscribe(&self, id: u64, channel: impl Into<String>) {
        self.send(BusCommand::Subscribe {
            id,
            channel: channel.into(),
        });
    }

    pub fn unsubscribe(&self, id: u64, channel: impl Into<String>) {
        self.send(BusCommand::Unsubscribe {
            id,
            channel: channel.into(),
        });
    }

    pub fn emit(&self, channel: impl Into<String>, payload: Value) {
        self.send(BusCommand::Emit {
            channel: channel.into(),
            payload,
        });
    }

    fn send(&self, command: BusCommand) {
        if let Ok(sender) = self.sender.lock() {
            let _ = sender.send(command);
        }
    }
}

fn run_bus(receiver: mpsc::Receiver<BusCommand>) {
    let mut workers: HashMap<u64, Sender<WorkerRequest>> = HashMap::new();
    let mut subscriptions: HashMap<String, HashSet<u64>> = HashMap::new();

    while let Ok(command) = receiver.recv() {
        match command {
            BusCommand::RegisterWorker { id, sender } => {
                workers.insert(id, sender);
            }
            BusCommand::RemoveWorker { id } => {
                workers.remove(&id);
                subscriptions.retain(|_, subscribers| {
                    subscribers.remove(&id);
                    !subscribers.is_empty()
                });
            }
            BusCommand::Subscribe { id, channel } => {
                if workers.contains_key(&id) {
                    subscriptions.entry(channel).or_default().insert(id);
                }
            }
            BusCommand::Unsubscribe { id, channel } => {
                if let Some(subscribers) = subscriptions.get_mut(&channel) {
                    subscribers.remove(&id);
                    if subscribers.is_empty() {
                        subscriptions.remove(&channel);
                    }
                }
            }
            BusCommand::Emit { channel, payload } => {
                let Some(subscribers) = subscriptions.get(&channel) else {
                    continue;
                };
                let targets: Vec<u64> = subscribers.iter().copied().collect();
                let mut dead = Vec::new();
                for id in targets {
                    let Some(sender) = workers.get(&id) else {
                        dead.push(id);
                        continue;
                    };
                    if sender
                        .send(WorkerRequest::Event {
                            channel: channel.clone(),
                            payload: payload.clone(),
                        })
                        .is_err()
                    {
                        dead.push(id);
                    }
                }
                for id in dead {
                    workers.remove(&id);
                    subscriptions.retain(|_, subscribers| {
                        subscribers.remove(&id);
                        !subscribers.is_empty()
                    });
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[test]
    fn event_bus_delivers_only_to_subscribers() {
        let bus = PluginEventBus::new();
        let (first_tx, first_rx) = mpsc::channel();
        let (second_tx, second_rx) = mpsc::channel();
        bus.register_worker(1, first_tx);
        bus.register_worker(2, second_tx);
        bus.subscribe(1, "host:document-activated");
        bus.emit(
            "host:document-activated",
            serde_json::json!({ "id": 7 }),
        );

        match first_rx.recv_timeout(Duration::from_secs(1)) {
            Ok(WorkerRequest::Event { channel, payload }) => {
                assert_eq!(channel, "host:document-activated");
                assert_eq!(payload["id"], 7);
            }
            _ => panic!("the subscribed worker did not receive the event"),
        }
        assert!(second_rx.try_recv().is_err());
    }

    #[test]
    fn removing_a_worker_drops_its_subscriptions() {
        let bus = PluginEventBus::new();
        let (tx, rx) = mpsc::channel();
        bus.register_worker(3, tx);
        bus.subscribe(3, "plugin:nota-a:ready");
        bus.remove_worker(3);
        bus.emit("plugin:nota-a:ready", serde_json::json!(true));
        assert!(rx.recv_timeout(Duration::from_millis(50)).is_err());
    }
}
