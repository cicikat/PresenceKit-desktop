use super::*;

#[test]
fn strict_action_schema() {
    assert!(serde_json::from_str::<Action>(
        r#"{"kind":"click","target":{"kind":"point","x":0.3,"y":0.5}}"#
    )
    .is_ok());
    assert!(serde_json::from_str::<Action>(
        r#"{"kind":"click","target":{"kind":"point","x":0.3,"y":0.5,"version":1}}"#
    )
    .is_err());
    assert!(serde_json::from_str::<Action>(r#"{"kind":"observe","desktop":true}"#).is_err());
    assert!(serde_json::from_str::<Action>(r#"{"kind":"run","command":"test"}"#).is_err());
}

#[cfg(windows)]
#[test]
#[ignore = "requires an unlocked interactive desktop and changes focus to a temporary Notepad document"]
fn notepad_smoke() {
    let existing = std::env::var("PRESENCEKIT_CU_NOTEPAD_FIXTURE").ok();
    let name = existing
        .clone()
        .unwrap_or_else(|| format!("presencekit-cu-{}.txt", random_id().unwrap()));
    assert!(
        name.starts_with("presencekit-cu-")
            && name.ends_with(".txt")
            && !name.contains(['/', '\\'])
    );
    let path = std::env::temp_dir().join(&name);
    if existing.is_none() {
        std::fs::write(&path, "initial").unwrap();
        std::process::Command::new("notepad.exe")
            .arg(&path)
            .spawn()
            .unwrap();
    }
    let deadline = Instant::now() + Duration::from_secs(10);
    let mut reason = "fixture_window_unavailable";
    let window = loop {
        if let Ok(choices) = native::windows() {
            if let Some(choice) = choices
                .into_iter()
                .find(|choice| choice.title.contains(&name))
            {
                match native::surface(Scope::Window { window: choice.id }) {
                    Ok(_) => break choice.id,
                    Err(error) => reason = error,
                }
            }
        }
        assert!(
            Instant::now() < deadline,
            "temporary Notepad unavailable: {reason}"
        );
        std::thread::sleep(Duration::from_millis(100));
    };
    let executor = Executor::default();
    let session = executor.open(Scope::Window { window }, 60, None).unwrap();
    let session_id = session.session_id.unwrap();
    let device_id = session.device_id.unwrap();
    let run = |seq, frame, action| {
        executor.step(
            Step {
                device_id: device_id.clone(),
                session_id: session_id.clone(),
                task_id: "smoke".into(),
                seq,
                frame,
                action,
            },
            None,
            Instant::now() + Duration::from_secs(20),
        )
    };
    let steps = [
        Action::Observe {},
        Action::Hotkey {
            keys: vec!["Ctrl".into(), "A".into()],
        },
        Action::TypeText {
            text: "PresenceKit computer use".into(),
        },
        Action::Hotkey {
            keys: vec!["Ctrl".into(), "S".into()],
        },
    ];
    let mut frame = None;
    for (index, action) in steps.into_iter().enumerate() {
        let started = Instant::now();
        let receipt = run(index as u32 + 1, frame, action);
        assert!(
            matches!(receipt.status, "ok" | "changed"),
            "{} {:?}",
            receipt.status,
            receipt.reason
        );
        let observation = receipt.observation.unwrap();
        assert!(observation.jpeg_width > 0 && observation.jpeg_height > 0);
        eprintln!(
            "step {}: {}, {} ms, {} UIA nodes, {} DPI",
            index + 1,
            receipt.status,
            started.elapsed().as_millis(),
            observation.nodes.len(),
            observation.surface.dpi
        );
        frame = Some(observation.version);
    }
    assert_eq!(
        std::fs::read_to_string(&path).unwrap().trim(),
        "PresenceKit computer use"
    );
    assert_eq!(run(4, frame, Action::Observe {}).status, "stale");
    executor.finish(&session_id, "smoke");
    assert_eq!(run(1, None, Action::Observe {}).status, "stale");
    executor.stop();
    assert_eq!(run(5, frame, Action::Observe {}).status, "canceled");
    std::fs::remove_file(path).unwrap();
}

#[cfg(windows)]
#[test]
#[ignore = "requires the local browser fixture in the foreground"]
fn browser_smoke() {
    let choice = native::windows()
        .unwrap()
        .into_iter()
        .find(|choice| choice.title.contains("PresenceKit CU browser fixture"))
        .unwrap();
    let scope = Scope::Window { window: choice.id };
    assert!(native::surface(scope).is_ok(), "fixture must be foreground");
    let executor = Executor::default();
    let session = executor.open(scope, 60, None).unwrap();
    let run = |seq, frame, action| {
        let started = Instant::now();
        let receipt = executor.step(
            Step {
                device_id: session.device_id.clone().unwrap(),
                session_id: session.session_id.clone().unwrap(),
                task_id: "browser-smoke".into(),
                seq,
                frame,
                action,
            },
            None,
            started + Duration::from_secs(20),
        );
        assert!(
            matches!(receipt.status, "ok" | "changed"),
            "{} {:?}",
            receipt.status,
            receipt.reason
        );
        eprintln!(
            "browser step {seq}: {}, {} ms",
            receipt.status,
            started.elapsed().as_millis()
        );
        (receipt.status, receipt.observation.unwrap())
    };
    let (_, before) = run(1, None, Action::Observe {});
    let id = before
        .nodes
        .iter()
        .find(|node| node.name == "CU fixture button")
        .unwrap()
        .id;
    let (status, scrolled) = run(
        2,
        Some(before.version),
        Action::Scroll {
            target: Target::Element { id },
            ticks: -4,
        },
    );
    assert_eq!(status, "changed");
    let id = scrolled
        .nodes
        .iter()
        .find(|node| node.name == "CU fixture button")
        .unwrap()
        .id;
    let (status, clicked) = run(
        3,
        Some(scrolled.version),
        Action::Click {
            target: Target::Element { id },
            button: Button::Left,
        },
    );
    assert_eq!(status, "changed");
    assert!(clicked
        .nodes
        .iter()
        .any(|node| node.name == "CU fixture clicked"));
    executor.stop();
    assert_eq!(executor.status().unwrap().state, "closed");
}

#[cfg(windows)]
#[test]
#[ignore = "requires the foreground browser fixture and an isolated real backend with cloud vision"]
fn cloud_browser_chat_smoke() {
    use crate::client_config::ClientConfig;
    use serde_json::{json, Value};

    let config = ClientConfig {
        backend_base: std::env::var("CU05_SMOKE_BACKEND").unwrap(),
        admin_token: std::env::var("CU05_SMOKE_TOKEN").unwrap(),
        ..Default::default()
    };
    let char_id = std::env::var("CU05_SMOKE_CHARACTER").unwrap();
    let backend = reqwest::Url::parse(&config.backend_base).unwrap();
    assert_eq!(backend.host_str(), Some("127.0.0.1"));
    assert_ne!(backend.port(), Some(8080));
    let window = native::windows()
        .unwrap()
        .into_iter()
        .find(|choice| choice.title.contains("PresenceKit CU browser fixture"))
        .unwrap()
        .id;
    let scope = Scope::Window { window };
    assert!(native::surface(scope).is_ok(), "fixture must be foreground");
    let executor = Executor::default();
    let grant = executor.open(scope, 300, Some(true)).unwrap();
    tauri::async_runtime::block_on(async {
        let client = reqwest::Client::builder()
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(100))
            .build()
            .unwrap();
        let status = || async {
            crate::authorized_request(
                &config,
                client.get(crate::backend_url(&config, "/computer-use/status")),
            )
            .send()
            .await
            .unwrap()
            .error_for_status()
            .unwrap()
            .json::<Value>()
            .await
            .unwrap()
        };
        let chat = |message: String| {
            crate::authorized_request(
                &config,
                client.post(crate::backend_url(&config, "/desktop/chat")),
            )
            .json(&json!({ "message": message }))
        };
        let exercise = async {
            for _ in 0..40 {
                if status().await["device_online"] == true {
                    break;
                }
                tokio::time::sleep(Duration::from_millis(250)).await;
            }
            let initial = status().await;
            assert_eq!(initial["device_online"], true);
            assert_eq!(initial["transport_mode"], "cloud_proxy");
            assert_eq!(initial["vision_state"], "");
            assert_eq!(executor.control(Control::Pause).unwrap().state, "paused");
            tokio::time::sleep(Duration::from_millis(900)).await;
            assert_eq!(status().await["vision_state"], "paused");
            assert_eq!(executor.control(Control::Resume).unwrap().state, "ready");
            tokio::time::sleep(Duration::from_millis(900)).await;

            let mut previous_task = Value::Null;
            for (goal, expect_cloud) in [
                ("请使用 computer_use_start 操作当前已授权的测试窗口。点击标准按钮 CU fixture button，点击后它会变成 CU fixture clicked。只操作这个测试按钮。", false),
                ("请使用 computer_use_start 操作当前已授权的测试窗口。点击右侧白色方框中的蓝色放大镜纯图标（该图标没有 UIA 名称，需 visual target）。点击后出现 CU visual fixture clicked。只操作这个图标。", true),
            ] {
                let request = chat(goal.into());
                let chat_job = tauri::async_runtime::spawn(async move {
                    request.send().await.unwrap().error_for_status().unwrap()
                        .json::<Value>().await.unwrap()
                });
                let deadline = Instant::now() + Duration::from_secs(100);
                let result = loop {
                    let state = status().await;
                    if !state["task_id"].is_null() && state["task_id"] != previous_task
                        && state["state"] != "running" && state["state"] != "paused" {
                        break state;
                    }
                    assert!(Instant::now() < deadline, "chat did not complete a new desktop task: {state}");
                    tokio::time::sleep(Duration::from_millis(300)).await;
                };
                let _ = chat_job.await.unwrap();
                eprintln!("cloud={expect_cloud}: {result}");
                assert_eq!(result["state"], "succeeded");
                if expect_cloud {
                    assert_eq!(result["last_vision"]["status"], "found");
                } else {
                    assert!(result["last_vision"].is_null());
                }
                previous_task = result["task_id"].clone();
            }
            let _ = chat("请用 computer_use_status 查询刚才桌面任务的真实结果并汇报。".into())
                .send()
                .await
                .unwrap()
                .error_for_status()
                .unwrap();
            executor.stop();
        };
        let transport = transport::run(&config, &executor, &grant, &char_id);
        tokio::pin!(transport);
        tokio::select! {
            result = &mut transport => {
                panic!("desktop transport ended during acceptance: {result:?}");
            }
            _ = exercise => {}
        }
        tokio::time::timeout(Duration::from_secs(3), &mut transport)
            .await
            .unwrap()
            .unwrap();
        assert_eq!(executor.status().unwrap().state, "closed");
        assert_eq!(status().await["device_online"], false);
    });
}
