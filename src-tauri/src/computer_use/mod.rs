//! Local, process-scoped authorization and sequenced execution.
mod native;
#[cfg(windows)]
mod overlay;
mod transport;
mod vision;

use std::collections::HashSet;
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{Manager, WebviewWindow};

const MAX_STEPS: u32 = 40;
const FRAME_TTL: Duration = Duration::from_secs(24);
const CLOUD_FRAME_TTL: Duration = Duration::from_secs(52);
const TASK_TTL: Duration = Duration::from_secs(180);

#[derive(Clone, Copy, Debug, PartialEq, Eq, Deserialize, Serialize)]
#[serde(deny_unknown_fields)]
pub struct WindowId {
    handle: u64,
    pid: u32,
    thread: u32,
    created: [u32; 2],
}

#[derive(Clone, Debug, Serialize)]
pub struct WindowChoice {
    id: WindowId,
    title: String,
}

#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum Scope {
    Window { window: WindowId },
    Desktop,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct Bounds {
    x: i32,
    y: i32,
    width: i32,
    height: i32,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub struct Surface {
    window: WindowId,
    bounds: Bounds,
    desktop: Bounds,
    dpi: u32,
    focused: u64,
}

#[derive(Clone, PartialEq, Eq, Serialize)]
pub struct Node {
    id: u32,
    name: String,
    control_type: i32,
    value: Option<String>,
    bounds: Bounds,
    focused: bool,
}

#[derive(Serialize)]
pub struct Observation {
    version: u32,
    jpeg_width: u32,
    jpeg_height: u32,
    captured_at_ms: u64,
    surface: Surface,
    nodes: Vec<Node>,
}

#[derive(Clone, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum Target {
    Element { id: u32 },
    Point { x: f64, y: f64 },
    Visual { description: String },
}

#[derive(Clone, Copy, Debug, Default, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Button {
    #[default]
    Left,
    Right,
    Middle,
}

#[derive(Clone, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case", deny_unknown_fields)]
pub enum Action {
    Observe {},
    ListWindows {},
    FocusWindow { handle: u64 },
    VerifyVisual {},
    Click {
        target: Target,
        #[serde(default)]
        button: Button,
    },
    DoubleClick {
        target: Target,
    },
    Move {
        target: Target,
    },
    Scroll {
        target: Target,
        ticks: i32,
    },
    TypeText {
        text: String,
    },
    PressKey {
        key: String,
    },
    Hotkey {
        keys: Vec<String>,
    },
    Drag {
        from: Target,
        to: Target,
    },
    Wait {
        ms: u64,
    },
}

impl Action {
    fn targets(&mut self) -> impl Iterator<Item = &mut Target> {
        let targets = match self {
            Self::Click { target, .. }
            | Self::DoubleClick { target }
            | Self::Move { target }
            | Self::Scroll { target, .. } => [Some(target), None],
            Self::Drag { from, to } => [Some(from), Some(to)],
            _ => [None, None],
        };
        targets.into_iter().flatten()
    }
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Step {
    pub device_id: String,
    pub session_id: String,
    pub task_id: String,
    pub seq: u32,
    pub frame: Option<u32>,
    pub action: Action,
}

#[derive(Serialize)]
pub struct Receipt {
    status: &'static str,
    reason: Option<&'static str>,
    observation: Option<Observation>,
    #[serde(skip_serializing_if = "Option::is_none")]
    windows: Option<Vec<WindowChoice>>,
}

impl Receipt {
    fn error(status: &'static str, reason: &'static str) -> Self {
        Self {
            status,
            reason: Some(reason),
            observation: None,
            windows: None,
        }
    }
}

#[derive(Clone, Default)]
pub struct Executor {
    session: Arc<Mutex<Option<Session>>>,
    worker: Arc<Mutex<()>>,
}

struct Session {
    id: String,
    device_id: String,
    scope: Scope,
    cloud_vision: Option<bool>,
    expires: Option<Instant>,
    paused: bool,
    stopped: Option<&'static str>,
    activity: u64,
    emergency: u64,
    escape: u64,
    pause_toggle: u64,
    revision: u64,
    task: Option<Task>,
    seen_tasks: HashSet<String>,
    peer: Option<Peer>,
}

struct Peer {
    expires: Instant,
    task_id: Option<String>,
    agent_cue: Option<Cue>,
}

#[derive(Clone, Copy, Debug, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
enum Cue {
    Active,
    Weak,
    #[serde(skip)]
    Legacy,
}

struct Task {
    id: String,
    next: u32,
    deadline: Instant,
    frame: Option<Frame>,
    selected: Option<WindowId>,
    windows: Vec<WindowChoice>,
}

struct Frame {
    at: Instant,
    version: u32,
    surface: Surface,
    nodes: Vec<Node>,
    digest: [u8; 32],
    desktop_scope: bool,
    jpeg: Vec<u8>,
}

#[derive(Clone, Debug, Serialize)]
pub struct Status {
    supported: bool,
    #[serde(skip_serializing)]
    session_id: Option<String>,
    #[serde(skip_serializing)]
    device_id: Option<String>,
    scope: Option<Scope>,
    cloud_vision: Option<bool>,
    state: &'static str,
    reason: Option<&'static str>,
    remaining_ms: u64,
    switch_authorization: bool,
    focus_ready: bool,
    task_id: Option<String>,
    steps: u32,
}

impl Session {
    fn surface_scope(&self) -> Scope {
        self.task.as_ref().and_then(|task| task.selected)
            .map_or(self.scope, |window| Scope::Window { window })
    }

    fn check(&mut self) {
        if self.stopped.is_some() {
            return;
        }
        self.stopped = if self.escape != native::escape() {
            Some("escape_cancel")
        } else if self.emergency != native::emergency() {
            Some("emergency_stop")
        } else if self
            .peer
            .as_ref()
            .is_some_and(|peer| peer.expires <= Instant::now())
        {
            Some("backend_offline")
        } else if self.expires.is_some_and(|expires| expires <= Instant::now()) {
            Some("expired")
        } else if !native::unlocked() {
            Some("desktop_locked")
        } else if self.expires.is_some() && self.task.is_some() && native::surface(self.scope).is_err() {
            Some("scope_changed")
        } else if self
            .task
            .as_ref()
            .is_some_and(|t| t.deadline <= Instant::now())
        {
            if self.expires.is_some() {
                Some("task_expired")
            } else {
                self.task = None;
                None
            }
        } else {
            None
        };
        if self.stopped.is_some() {
            native::arm_monitor(0);
            if let Some(task) = &mut self.task {
                task.frame = None;
            }
        } else {
            let toggle = native::pause_toggle();
            if self.pause_toggle != toggle {
                let flipped = (toggle.wrapping_sub(self.pause_toggle) % 2) == 1;
                self.pause_toggle = toggle;
                self.activity = native::activity();
                self.set_paused(self.paused ^ flipped);
            } else if self.task.is_some() && self.activity != native::activity() {
                self.activity = native::activity();
                self.set_paused(true);
            }
        }
    }

    fn set_paused(&mut self, paused: bool) {
        self.paused = paused;
        if paused {
            native::arm_escape(None, Duration::ZERO);
        }
        self.revision = self.revision.wrapping_add(1);
        if let Some(task) = &mut self.task {
            task.frame = None;
        }
    }

    fn active(&mut self) -> Result<(), Receipt> {
        self.check();
        if let Some(reason) = self.stopped {
            return Err(Receipt::error("canceled", reason));
        }
        if self.paused {
            return Err(Receipt::error("canceled", "paused"));
        }
        Ok(())
    }
}


fn recheck_image(scope: Scope, surface: Surface, digest: [u8; 32]) -> Result<(), Receipt> {
    let (_, current) = native::capture(scope, surface).map_err(|e| Receipt::error("failed", e))?;
    if current != digest {
        return Err(Receipt::error("stale", "image_changed"));
    }
    Ok(())
}

fn match_session<'a>(
    session: &'a mut Option<Session>,
    step: &Step,
) -> Result<&'a mut Session, Receipt> {
    session
        .as_mut()
        .filter(|s| {
            s.id == step.session_id
                && s.device_id == step.device_id
                && s.peer
                    .as_ref()
                    .is_none_or(|peer| peer.task_id.as_deref() == Some(&step.task_id))
        })
        .ok_or_else(|| Receipt::error("canceled", "no_matching_session"))
}

fn match_task<'a>(session: &'a mut Session, step: &Step) -> Result<&'a mut Task, Receipt> {
    session
        .task
        .as_mut()
        .filter(|task| task.id == step.task_id)
        .ok_or_else(|| Receipt::error("stale", "no_matching_task"))
}

fn random_id() -> Result<String, &'static str> {
    let mut bytes = [0u8; 16];
    getrandom::fill(&mut bytes).map_err(|_| "random_unavailable")?;
    Ok(bytes.iter().map(|byte| format!("{byte:02x}")).collect())
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Control {
    Pause,
    Resume,
    Stop,
}

fn check_control_window(window: &WebviewWindow) -> Result<(), &'static str> {
    if window.label() == "main" {
        Ok(())
    } else {
        Err("invalid_control_window")
    }
}

mod commands;
mod executor_impl;

pub use commands::*;

#[cfg(test)]
mod tests;
