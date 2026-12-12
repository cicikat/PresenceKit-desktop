//! Session, perception and desktop state commands (split from lib.rs, Phase 1).
use crate::*;

#[tauri::command]
pub fn get_visual_perception_settings(
    state: tauri::State<'_, VisualRunnerState>,
) -> crate::sensor::visual::VisualPerceptionSettings {
    state.runtime.settings()
}

#[tauri::command]
pub fn update_visual_perception_settings(
    app: tauri::AppHandle,
    state: tauri::State<'_, VisualRunnerState>,
    enabled: bool,
    sample_interval_seconds: u64,
    on_demand_enabled: Option<bool>,
    camera_on_demand_enabled: Option<bool>,
) -> Result<crate::sensor::visual::VisualPerceptionSettings, String> {
    let mut next = VisualPerceptionConfig::validated(enabled, sample_interval_seconds)?;
    next.on_demand_enabled = on_demand_enabled.unwrap_or_else(|| state.runtime.config().on_demand_enabled);
    next.camera_on_demand_enabled = camera_on_demand_enabled.unwrap_or_else(|| state.runtime.config().camera_on_demand_enabled);
    crate::client_config::save_visual_perception_config(&app, &next)?;
    state.runtime.apply(&next);
    Ok(state.runtime.settings())
}

// Connection identity is opaque outside Rust; credentials never enter a grant.
#[tauri::command]
pub fn reality_connection_key(app: tauri::AppHandle) -> String {
    connection_key(&load_client_config(&app))
}

#[tauri::command]
pub async fn open_reality_session(app: tauri::AppHandle, char_id: String) -> Result<serde_json::Value, String> {
    // 附带工单 B：char_id 缺失时后端必然 fail-loud 返回 character_unavailable；
    // 客户端先本地拦下并回同一真因，不发注定失败的请求，也不吞成连接失败。
    let char_id = char_id.trim().to_string();
    if char_id.is_empty() { return Err("character_unavailable".into()); }
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let discovery = authorized_request(&cfg, client.get(backend_url(&cfg, "/auth/whoami")))
        .send().await.map_err(|_| "CHAT_CONNECT_FAILED")?;
    let discovery: serde_json::Value = require_success(discovery).await?.json().await.map_err(|_| "CHAT_RESPONSE_UNREADABLE")?;
    crate::background_auth::verified(&app, &cfg);
    if discovery["capabilities"]["session_scope"] != "v1" { return Err("session_scope_unsupported".into()); }
    let response = authorized_request(&cfg, client.post(backend_url(&cfg, "/v1/sessions")))
        .json(&serde_json::json!({"char_id": char_id, "domain": "reality"}))
        .send().await.map_err(|_| "CHAT_CONNECT_FAILED")?;
    let mut grant: serde_json::Value = require_success(response).await?.json().await.map_err(|_| "CHAT_RESPONSE_UNREADABLE")?;
    grant["connection_key"] = serde_json::json!(connection_key(&cfg));
    Ok(grant)
}

#[tauri::command]
pub fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

#[tauri::command]
pub async fn load_garden_state(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;

    let resp = client
        .get(backend_url(&cfg, "/garden/state"))
        .bearer_auth(cfg.admin_token)
        .send()
        .await
        .map_err(|e| e.to_string())?;

    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status().as_u16()));
    }

    resp.json::<serde_json::Value>()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn coplay_state(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;

    let resp = authorized_request(&cfg, client.get(backend_url(&cfg, "/coplay/state")))
        .send()
        .await
        .map_err(|_| "陪玩状态请求失败".to_string())?;

    if !resp.status().is_success() {
        return Err(safe_http_error(resp).await);
    }

    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn coplay_arm(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;

    let resp = authorized_request(&cfg, client.post(backend_url(&cfg, "/coplay/arm")))
        .send()
        .await
        .map_err(|_| "开启陪玩模式请求失败".to_string())?;

    if !resp.status().is_success() {
        return Err(safe_http_error(resp).await);
    }

    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn coplay_disarm(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;

    let resp = authorized_request(&cfg, client.post(backend_url(&cfg, "/coplay/disarm")))
        .send()
        .await
        .map_err(|_| "关闭陪玩模式请求失败".to_string())?;

    if !resp.status().is_success() {
        return Err(safe_http_error(resp).await);
    }

    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn load_diary_list(app: tauri::AppHandle, char_id: Option<String>) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;

    let base = backend_url(&cfg, "/diary/list");
    let url = match char_id.as_deref() {
        Some(cid) if !cid.is_empty() => format!("{}?char_id={}", base, cid),
        _ => base,
    };
    let resp = client
        .get(&url)
        .bearer_auth(cfg.admin_token)
        .send()
        .await
        .map_err(|e| e.to_string())?;

    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status().as_u16()));
    }

    resp.json::<serde_json::Value>()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn load_diary_entry(app: tauri::AppHandle, date: String, char_id: Option<String>) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;

    let base = backend_url(&cfg, &format!("/diary/{}", date));
    let url = match char_id.as_deref() {
        Some(cid) if !cid.is_empty() => format!("{}?char_id={}", base, cid),
        _ => base,
    };
    let resp = client
        .get(&url)
        .bearer_auth(cfg.admin_token)
        .send()
        .await
        .map_err(|e| e.to_string())?;

    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status().as_u16()));
    }

    resp.json::<serde_json::Value>()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn load_chat_log_dates(session_id: String, connection_key: String, app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;

    let resp = session_request(&cfg, client.get(backend_url(&cfg, "/chat-log/dates")), &session_id, &connection_key)?
        .send()
        .await
        .map_err(|e| e.to_string())?;

    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status().as_u16()));
    }

    resp.json::<serde_json::Value>()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn load_chat_log_day(session_id: String, connection_key: String, app: tauri::AppHandle, date: String) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;

    let url = backend_url(&cfg, &format!("/chat-log/{}", date));
    let resp = session_request(&cfg, client.get(&url), &session_id, &connection_key)?
        .send()
        .await
        .map_err(|e| e.to_string())?;

    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status().as_u16()));
    }

    resp.json::<serde_json::Value>()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn load_mood_state(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;

    let resp = client
        .get(backend_url(&cfg, "/mood/state"))
        .bearer_auth(cfg.admin_token)
        .send()
        .await
        .map_err(|e| e.to_string())?;

    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status().as_u16()));
    }

    resp.json::<serde_json::Value>()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn load_activity_state(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;

    let resp = client
        .get(backend_url(&cfg, "/activity/current"))
        .bearer_auth(cfg.admin_token)
        .send()
        .await
        .map_err(|e| e.to_string())?;

    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status().as_u16()));
    }

    resp.json::<serde_json::Value>()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn load_sensor_realtime(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;

    let resp = client
        .get(backend_url(&cfg, "/sensor/realtime"))
        .bearer_auth(cfg.admin_token)
        .send()
        .await
        .map_err(|e| e.to_string())?;

    let status = resp.status();

    if status.as_u16() == 404 {
        return Ok(serde_json::json!({ "_no_data": true }));
    }

    if !status.is_success() {
        return Err(format!("HTTP {}", status.as_u16()));
    }

    let val = resp.json::<serde_json::Value>()
        .await
        .map_err(|e| e.to_string())?;

    Ok(normalize_sensor_realtime_value(val))
}

#[tauri::command]
pub async fn load_period_date(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = client
        .get(backend_url(&cfg, "/period"))
        .bearer_auth(cfg.admin_token)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status().as_u16()));
    }
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn set_period_date(app: tauri::AppHandle, last_period_date: String) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = client
        .put(backend_url(&cfg, "/period"))
        .bearer_auth(cfg.admin_token)
        .json(&serde_json::json!({ "last_period_date": last_period_date }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status().as_u16()));
    }
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn clear_period_date(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = client
        .delete(backend_url(&cfg, "/period"))
        .bearer_auth(cfg.admin_token)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status().as_u16()));
    }
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

pub fn normalize_sensor_realtime_value(val: serde_json::Value) -> serde_json::Value {
    let no_data = val.is_null()
        || matches!(val.as_object(), Some(map) if map.is_empty())
        || val.get("_no_data").and_then(|v| v.as_bool()) == Some(true)
        // Compatibility with older backends that returned HTTP 200 plus a
        // snapshot-shaped object whose nested fields were null on first run.
        || val.get("input").map_or(true, serde_json::Value::is_null)
        || val.get("focus").map_or(true, serde_json::Value::is_null)
        || val.get("window_seconds").map_or(true, serde_json::Value::is_null);
    if no_data {
        serde_json::json!({ "_no_data": true })
    } else {
        val
    }
}

#[tauri::command]
pub async fn open_ambient_session(app: tauri::AppHandle, char_id: String) -> Result<String, String> {
    // 同 open_reality_session：缺 char_id 先本地拦下，回 character_unavailable 真因。
    let char_id = char_id.trim().to_string();
    if char_id.is_empty() { return Err("character_unavailable".into()); }
    let cfg = load_client_config(&app);
    let response = authorized_request(&cfg, http_client()?.post(backend_url(&cfg, "/v1/sessions")))
        .json(&serde_json::json!({"char_id": char_id, "domain": "reality"}))
        .send().await.map_err(|error| error.to_string())?;
    let body: serde_json::Value = require_success(response).await?.json().await.map_err(|error| error.to_string())?;
    body["session_id"].as_str().map(str::to_owned).ok_or_else(|| "Missing session".to_string())
}

#[tauri::command]
pub async fn publish_ambient(app: tauri::AppHandle, session_id: String, observation: serde_json::Value) -> Result<(), String> {
    let cfg = load_client_config(&app);
    let response = authorized_request(&cfg, http_client()?.post(backend_url(&cfg, "/sensor/ambient")))
        .header("X-Presence-Session", session_id)
        .json(&observation)
        .send().await.map_err(|error| error.to_string())?;
    require_success(response).await?;
    Ok(())
}

#[tauri::command]
pub async fn start_voice_hotkey_listener(app: tauri::AppHandle) -> Result<(), String> {
    use std::sync::atomic::Ordering;
    let state = app.state::<VoiceHotkeyState>();
    if state.running.compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst).is_err() {
        return Ok(());
    }
    std::thread::Builder::new()
        .name("voice-hotkey-poll".into())
        .spawn(move || {
            use device_query::{DeviceQuery, DeviceState, Keycode};
            let device = DeviceState::new();
            let mut was_active = false;
            loop {
                let keys = device.get_keys();
                let active = (keys.contains(&Keycode::LAlt) || keys.contains(&Keycode::RAlt))
                    && keys.contains(&Keycode::Key1);
                if active && !was_active {
                    let _ = app.emit("voice-hotkey", ());
                }
                was_active = active;
                std::thread::sleep(std::time::Duration::from_millis(20));
            }
        })
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub async fn desktop_wake(session_id: String, connection_key: String, app: tauri::AppHandle, last_seen: Option<f64>) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = llm_http_client()?;
    let body = if let Some(ts) = last_seen {
        serde_json::json!({ "last_seen": ts })
    } else {
        serde_json::json!({})
    };
    let resp = session_request(&cfg, client.post(backend_url(&cfg, "/desktop/wake")), &session_id, &connection_key)?
        .json(&body)
        .send()
        .await
        .map_err(|_| "Desktop wake 请求失败".to_string())?;
    if !resp.status().is_success() {
        return Err(safe_http_error(resp).await);
    }
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn load_hidden_state_debug(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;

    let resp = client
        .get(backend_url(&cfg, "/debug/user-hidden-state"))
        .bearer_auth(&cfg.admin_token)
        .send()
        .await
        .map_err(|e| e.to_string())?;

    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status().as_u16()));
    }

    let mut hidden_state = resp
        .json::<serde_json::Value>()
        .await
        .map_err(|e| e.to_string())?;

    // Keep the UI read-only: the panel still calls only load_hidden_state_debug,
    // and this command only performs GET requests. The display flag mirrors the
    // existing Dream developer-mode switch used by physiological_arousal.
    let show_hidden_fields = match client
        .get(backend_url(&cfg, "/dream/settings"))
        .bearer_auth(&cfg.admin_token)
        .send()
        .await
    {
        Ok(settings_resp) if settings_resp.status().is_success() => settings_resp
            .json::<serde_json::Value>()
            .await
            .ok()
            .and_then(|settings| {
                settings
                    .get("display")
                    .and_then(|display| display.get("physiological_arousal"))
                    .and_then(|value| value.as_bool())
            })
            .unwrap_or(false),
        _ => false,
    };

    if let Some(map) = hidden_state.as_object_mut() {
        map.insert(
            "display".into(),
            serde_json::json!({
                "physiological_arousal": show_hidden_fields,
            }),
        );
    }

    Ok(hidden_state)
}
