//! Executor method implementations (split from computer_use/mod.rs, Phase 1).
use super::*;

impl Executor {
    fn session(&self) -> Result<MutexGuard<'_, Option<Session>>, &'static str> {
        self.session.lock().map_err(|_| "executor_unavailable")
    }

    pub(super) fn open(
        &self,
        scope: Scope,
        duration_seconds: u64,
        cloud_vision: Option<bool>,
    ) -> Result<Status, &'static str> {
        if duration_seconds == 0 && !matches!(scope, Scope::Desktop)
            || duration_seconds != 0 && !(30..=900).contains(&duration_seconds)
        {
            return Err("invalid_duration");
        }
        if let Scope::Window { window } = scope {
            if !native::valid_window(window) {
                return Err("window_unavailable");
            }
        }
        native::start_monitor()?;
        if !native::unlocked() {
            return Err("desktop_locked");
        }
        let mut session = self.session()?;
        if let Some(active) = session.as_mut() {
            active.check();
            if active.stopped.is_none() {
                return Err("session_already_open");
            }
        }
        let device_id = session
            .as_ref()
            .map(|s| s.device_id.clone())
            .map_or_else(random_id, Ok)?;
        native::arm_monitor(if duration_seconds == 0 { u64::MAX } else { duration_seconds });
        *session = Some(Session {
            id: random_id()?,
            device_id,
            scope,
            cloud_vision,
            expires: (duration_seconds != 0)
                .then(|| Instant::now() + Duration::from_secs(duration_seconds)),
            paused: false,
            stopped: None,
            activity: native::activity(),
            emergency: native::emergency(),
            escape: native::escape(),
            pause_toggle: native::pause_toggle(),
            revision: 0,
            task: None,
            seen_tasks: HashSet::new(),
            peer: None,
        });
        drop(session);
        self.status()
    }

    pub fn status(&self) -> Result<Status, &'static str> {
        let mut guard = self.session()?;
        let Some(session) = guard.as_mut() else {
            return Ok(Status {
                supported: cfg!(windows),
                session_id: None,
                device_id: None,
                scope: None,
                cloud_vision: None,
                state: "closed",
                reason: None,
                remaining_ms: 0,
                switch_authorization: false,
                focus_ready: false,
                task_id: None,
                steps: 0,
            });
        };
        session.check();
        Ok(Status {
            supported: cfg!(windows),
            session_id: Some(session.id.clone()),
            device_id: Some(session.device_id.clone()),
            scope: Some(session.scope),
            cloud_vision: if session.stopped.is_none() {
                session.cloud_vision
            } else {
                None
            },
            state: if session.stopped.is_some() {
                "closed"
            } else if session.paused {
                "paused"
            } else if session.task.is_some() {
                "running"
            } else {
                "ready"
            },
            reason: session.stopped.or(session.paused.then_some("paused")),
            remaining_ms: if session.stopped.is_some() {
                0
            } else {
                session
                    .expires
                    .map_or(900_000, |expires| expires.saturating_duration_since(Instant::now()).as_millis() as u64)
            },
            switch_authorization: session.expires.is_none(),
            focus_ready: session.stopped.is_none() && native::surface(session.surface_scope()).is_ok(),
            task_id: session.task.as_ref().map(|t| t.id.clone()),
            steps: session.task.as_ref().map_or(0, |t| t.next - 1),
        })
    }

    pub(super) fn control(&self, control: Control) -> Result<Status, &'static str> {
        if let Some(session) = self.session()?.as_mut() {
            session.check();
            match control {
                Control::Stop => {
                    session.stopped = Some("user_stopped");
                    native::arm_monitor(0);
                }
                Control::Pause => session.set_paused(true),
                Control::Resume if session.stopped.is_none() => {
                    session.activity = native::activity();
                    session.set_paused(false);
                }
                Control::Resume => {}
            }
            if let Some(task) = session.task.as_mut() {
                task.frame = None;
            }
        }
        self.status()
    }

    pub fn stop(&self) {
        let _ = self.control(Control::Stop);
    }

    pub(super) fn stop_matching(&self, session_id: &str, reason: &'static str) {
        if let Ok(mut guard) = self.session() {
            if let Some(session) = guard
                .as_mut()
                .filter(|session| session.id == session_id && session.stopped.is_none())
            {
                session.stopped = Some(reason);
                session.task = None;
                native::arm_monitor(0);
            }
        }
    }

    pub(super) fn sync_peer(
        &self,
        session_id: &str,
        task_id: Option<String>,
        agent_cue: Option<Cue>,
        expires: Instant,
    ) -> Result<(), &'static str> {
        let mut guard = self.session()?;
        let session = guard
            .as_mut()
            .filter(|session| session.id == session_id)
            .ok_or("authorization_ended")?;
        session.check();
        if session.stopped.is_some() {
            return Err("authorization_ended");
        }
        if session
            .task
            .as_ref()
            .is_some_and(|task| Some(&task.id) != task_id.as_ref())
        {
            session.task = None;
        }
        session.peer = Some(Peer { expires, task_id, agent_cue });
        if session
            .peer
            .as_ref()
            .is_some_and(|peer| peer.task_id.is_none() && peer.agent_cue.is_none())
        {
            native::arm_escape(None, Duration::ZERO);
        }
        Ok(())
    }

    #[cfg(windows)]
    pub(super) fn cue(&self, session_id: &str) -> Option<Option<Cue>> {
        let mut guard = self.session().ok()?;
        let session = guard.as_mut().filter(|session| session.id == session_id)?;
        session.check();
        if session.stopped.is_some() {
            return None;
        }
        let Some(peer) = session.peer.as_ref() else { return Some(None) };
        let remaining = peer.expires.saturating_duration_since(Instant::now());
        if let Some(cue) = peer.agent_cue {
            native::arm_escape(Some(Scope::Desktop), remaining);
            return Some(Some(if session.paused { Cue::Weak } else { cue }));
        }
        let scope = session.surface_scope();
        let legacy = !session.paused && peer.task_id.is_some() && native::surface(scope).is_ok();
        native::arm_escape((legacy && session.expires.is_none()).then_some(scope), remaining);
        Some(legacy.then_some(Cue::Legacy))
    }

    #[cfg(test)]
    pub(super) fn finish(&self, session_id: &str, task_id: &str) {
        if let Ok(mut guard) = self.session() {
            if let Some(session) = guard.as_mut().filter(|s| s.id == session_id) {
                if session.task.as_ref().is_some_and(|task| task.id == task_id) {
                    session.task = None;
                }
            }
        }
    }

    pub fn step(
        &self,
        step: Step,
        vision: Option<&vision::Locator<'_>>,
        expires: Instant,
    ) -> Receipt {
        let mut input_attempted = false;
        match self.execute(step, vision, expires, &mut input_attempted) {
            Ok(receipt) => receipt,
            Err(_) if input_attempted => Receipt::error("failed", "outcome_unknown"),
            Err(receipt) => receipt,
        }
    }

    fn execute(
        &self,
        step: Step,
        vision: Option<&vision::Locator<'_>>,
        expires: Instant,
        input_attempted: &mut bool,
    ) -> Result<Receipt, Receipt> {
        if Instant::now() >= expires {
            return Err(Receipt::error("stale", "delivery_expired"));
        }
        let _worker = self
            .worker
            .try_lock()
            .map_err(|_| Receipt::error("failed", "busy"))?;
        let (scope, previous, revision, cloud_vision) = {
            let mut guard = self.session().map_err(|e| Receipt::error("failed", e))?;
            let session = match_session(&mut guard, &step)?;
            session.check();
            if let Some(reason) = session.stopped {
                return Err(Receipt::error("canceled", reason));
            }
            if step.seq == 1
                && session.task.is_none()
                && (matches!(step.action, Action::Observe {})
                    || session.expires.is_none() && matches!(step.action, Action::ListWindows {}))
                && (1..=80).contains(&step.task_id.len())
                && !session.seen_tasks.contains(&step.task_id)
            {
                // The owner may focus the approved window before the first step.
                if session.expires.is_some() {
                    native::surface(session.scope).map_err(|e| Receipt::error("stale", e))?;
                }
                session.activity = native::activity();
                session.seen_tasks.insert(step.task_id.clone());
                session.task = Some(Task {
                    id: step.task_id.clone(),
                    next: 1,
                    deadline: Instant::now() + TASK_TTL,
                    frame: None,
                    selected: None,
                    windows: vec![],
                });
            }
            session.active()?;
            let switch_authorization = session.expires.is_none();
            let task = match_task(session, &step)?;
            if task.next != step.seq || step.seq > MAX_STEPS {
                return Err(Receipt::error("stale", "invalid_sequence"));
            }
            task.next += 1;
            let previous = task.frame.take();
            if switch_authorization {
                match step.action {
                    Action::ListWindows {} => {
                        task.windows = native::windows().map_err(|e| Receipt::error("failed", e))?
                            .into_iter().take(32).collect();
                        return Ok(Receipt { status: "ok", reason: None, observation: None,
                            windows: Some(task.windows.clone()) });
                    }
                    Action::FocusWindow { handle } => {
                        let selected = task.windows.iter().find(|choice| choice.id.handle == handle)
                            .ok_or_else(|| Receipt::error("failed", "window_unavailable"))?.id;
                        native::focus_window(selected).map_err(|e| Receipt::error("failed", e))?;
                        task.selected = Some(selected);
                    }
                    _ if task.selected.is_none() => {
                        return Err(Receipt::error("failed", "window_selection_required"));
                    }
                    _ => {}
                }
            } else if matches!(step.action, Action::ListWindows {} | Action::FocusWindow { .. }) {
                return Err(Receipt::error("failed", "window_selection_unavailable"));
            }
            (
                session.surface_scope(),
                previous,
                session.revision,
                session.cloud_vision == Some(true),
            )
        };

        let before = native::surface(scope).map_err(|e| Receipt::error("stale", e))?;
        let mut action = step.action.clone();
        let observing = matches!(action, Action::Observe {} | Action::FocusWindow { .. });
        if !observing {
            let frame = previous
                .as_ref()
                .filter(|f| {
                    Some(f.version) == step.frame
                        && f.at.elapsed() <= FRAME_TTL
                        && f.surface == before
                })
                .ok_or_else(|| Receipt::error("stale", "observation_changed"))?;
            let mut current_nodes = None;
            let mut located_in_cloud = false;
            let mut vision_deadline = None;
            for (target_index, target) in action.targets().enumerate() {
                if let Target::Visual { description } = target {
                    let name = description.trim();
                    if name.is_empty() || name.len() > 256 {
                        return Err(Receipt::error("failed", "invalid_description"));
                    }
                    let mut candidates = frame
                        .nodes
                        .iter()
                        .filter(|node| node.name.eq_ignore_ascii_case(name));
                    *target = match (candidates.next(), candidates.next()) {
                        (Some(node), None) => Target::Element { id: node.id },
                        _ => {
                            let locator = vision
                                .ok_or_else(|| Receipt::error("failed", "vision_not_configured"))?;
                            if locator.is_cloud() {
                                if !cloud_vision {
                                    return Err(Receipt::error(
                                        "failed",
                                        "cloud_vision_not_authorized",
                                    ));
                                }
                                recheck_image(scope, before, frame.digest)?;
                                located_in_cloud = true;
                            }
                            let deadline = *vision_deadline.get_or_insert_with(|| {
                                let now = Instant::now();
                                (now + locator.timeout).min(
                                    expires
                                        .checked_sub(Duration::from_millis(500))
                                        .unwrap_or(now),
                                )
                            });
                            self.recheck(&step, before, (expires, revision), |_| Ok(()))?;
                            let timeout = deadline.saturating_duration_since(Instant::now());
                            if timeout.is_zero() {
                                return Err(Receipt::error("failed", "vision_timeout"));
                            }
                            self.await_vision(&step, before, (expires, revision),
                                locator.locate(&step, target_index, &frame.jpeg, name, timeout))?
                        }
                    };
                }
                match target {
                    Target::Element { id } => {
                        let original = frame.nodes.iter().find(|node| node.id == *id);
                        if original.is_none()
                            || !current_nodes
                                .get_or_insert_with(|| native::nodes(before))
                                .iter()
                                .any(|node| Some(node) == original)
                        {
                            return Err(Receipt::error("stale", "element_changed"));
                        }
                    }
                    Target::Point { .. } => {}
                    Target::Visual { .. } => {
                        return Err(Receipt::error("failed", "vision_unresolved"))
                    }
                }
            }
            if matches!(action, Action::VerifyVisual {}) {
                if !cloud_vision {
                    return Err(Receipt::error("failed", "cloud_vision_not_authorized"));
                }
                let locator = vision.ok_or_else(|| Receipt::error("failed", "vision_not_configured"))?;
                recheck_image(scope, before, frame.digest)?;
                let timeout = locator.timeout.min(expires.saturating_duration_since(Instant::now())
                    .saturating_sub(Duration::from_millis(500)));
                if timeout.is_zero() {
                    return Err(Receipt::error("failed", "vision_timeout"));
                }
                self.await_vision(&step, before, (expires, revision), locator.verify(&step, &frame.jpeg, timeout))?;
                recheck_image(scope, before, frame.digest)?;
            } else if let Action::Wait { ms } = &action {
                if *ms > 2_000 {
                    return Err(Receipt::error("failed", "invalid_wait"));
                }
                let deadline = Instant::now() + Duration::from_millis(*ms);
                while Instant::now() < deadline {
                    self.recheck(&step, before, (expires, revision), |_| Ok(()))?;
                    std::thread::sleep(Duration::from_millis(20));
                }
            } else if let Action::TypeText { text } = &action {
                if text.is_empty() || text.len() > 256 {
                    return Err(Receipt::error("failed", "invalid_text"));
                }
                // Some Windows controls resolve VK_PACKET lazily. Space scalar
                // batches so the control consumes one before the next arrives.
                for scalar in text.chars() {
                    self.recheck(&step, before, (expires, revision), |_| {
                        let mut buffer = [0u16; 2];
                        native::type_scalar(scalar.encode_utf16(&mut buffer), input_attempted)
                            .map_err(|reason| Receipt::error("failed", reason))
                    })?;
                    std::thread::sleep(Duration::from_millis(48));
                }
                std::thread::sleep(Duration::from_millis(100));
            } else {
                if action
                    .targets()
                    .any(|target| matches!(target, Target::Point { .. }))
                {
                    self.recheck(&step, before, (expires, revision), |_| Ok(()))?;
                    recheck_image(scope, before, frame.digest)?;
                }
                self.recheck(&step, before, (expires, revision), |_| {
                    let frame_ttl = if located_in_cloud {
                        CLOUD_FRAME_TTL
                    } else {
                        FRAME_TTL
                    };
                    if frame.at.elapsed() > frame_ttl {
                        return Err(Receipt::error("stale", "observation_expired"));
                    }
                    native::perform(&action, frame, input_attempted)
                        .map_err(|e| Receipt::error("failed", e))
                })?;
                // Let the target drain the input queue before observing the result.
                std::thread::sleep(Duration::from_millis(140));
            }
        }

        let after = native::surface(scope).map_err(|reason| {
            let _ = self.status();
            Receipt::error("canceled", reason)
        })?;
        let (jpeg, digest) =
            native::capture(scope, after).map_err(|e| Receipt::error("failed", e))?;
        let captured = Instant::now();
        let captured_at_ms = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap_or_default()
            .as_millis() as u64;
        let (jpeg_width, jpeg_height) =
            image::ImageReader::with_format(std::io::Cursor::new(&jpeg), image::ImageFormat::Jpeg)
                .into_dimensions()
                .map_err(|_| Receipt::error("failed", "invalid_frame"))?;
        let nodes = native::nodes(after);
        let changed = previous
            .as_ref()
            .is_some_and(|f| f.surface != after || f.digest != digest);
        self.recheck(&step, after, (expires, revision), |task| {
            task.frame = Some(Frame {
                at: captured,
                version: step.seq,
                surface: after,
                digest,
                desktop_scope: matches!(scope, Scope::Desktop),
                nodes: nodes.clone(),
                jpeg,
            });
            Ok(())
        })?;
        Ok(Receipt {
            status: if changed { "changed" } else { "ok" },
            reason: None,
            observation: Some(Observation {
                version: step.seq,
                jpeg_width,
                jpeg_height,
                captured_at_ms,
                surface: after,
                nodes,
            }),
            windows: None,
        })
    }

    fn await_vision<T>(
        &self, step: &Step, surface: Surface, binding: (Instant, u64),
        call: impl std::future::Future<Output = Result<T, &'static str>>,
    ) -> Result<T, Receipt> {
        self.recheck(step, surface, binding, |_| Ok(()))?;
        tauri::async_runtime::block_on(async {
            tokio::pin!(call);
            loop {
                tokio::select! {
                    result = &mut call => break result.map_err(|reason| Receipt::error("failed", reason)),
                    _ = tokio::time::sleep(Duration::from_millis(100)) => {
                        self.recheck(step, surface, binding, |_| Ok(()))?;
                    }
                }
            }
        })
    }

    fn recheck(
        &self,
        step: &Step,
        expected: Surface,
        (expires, revision): (Instant, u64),
        apply: impl FnOnce(&mut Task) -> Result<(), Receipt>,
    ) -> Result<(), Receipt> {
        let mut guard = self.session().map_err(|e| Receipt::error("failed", e))?;
        let session = match_session(&mut guard, step)?;
        session.active()?;
        if native::surface(session.surface_scope()) != Ok(expected) {
            return Err(Receipt::error("stale", "observation_changed"));
        }
        session.active()?;
        if Instant::now() >= expires {
            return Err(Receipt::error("stale", "delivery_expired"));
        }
        if session.revision != revision {
            return Err(Receipt::error("stale", "session_resumed"));
        }
        apply(match_task(session, step)?)
    }
}
