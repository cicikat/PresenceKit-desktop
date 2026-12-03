//! Tauri commands for computer use (split from computer_use/mod.rs, Phase 1).
use super::*;

#[tauri::command]
pub fn computer_use_windows(window: WebviewWindow) -> Result<Vec<WindowChoice>, &'static str> {
    check_control_window(&window)?;
    native::windows()
}

#[tauri::command]
pub fn computer_use_open(
    window: WebviewWindow,
    scope: Option<Scope>,
    duration_seconds: u64,
    char_id: String,
    cloud_vision: Option<bool>,
    overlay_label: Option<String>,
) -> Result<Status, &'static str> {
    check_control_window(&window)?;
    if char_id.is_empty() || char_id.len() > 128 {
        return Err("invalid_character");
    }
    let scope = match scope {
        Some(scope) => scope,
        None => Scope::Window {
            window: native::foreground_window()?,
        },
    };
    let status = window
        .state::<Executor>()
        .open(scope, duration_seconds, cloud_vision)?;
    transport::start(window.app_handle().clone(), &status, char_id);
    #[cfg(windows)]
    if let Some(session_id) = status.session_id.clone() {
        let label = overlay_label
            .unwrap_or_default()
            .chars()
            .take(160)
            .collect();
        overlay::start(window.app_handle().clone(), session_id, label);
    }
    #[cfg(not(windows))]
    let _ = overlay_label;
    Ok(status)
}

#[tauri::command]
pub fn computer_use_status(window: WebviewWindow) -> Result<Status, &'static str> {
    if window.label() != "pet" {
        check_control_window(&window)?;
    }
    window.state::<Executor>().status()
}

#[tauri::command]
pub fn computer_use_control(
    window: WebviewWindow,
    control: Control,
) -> Result<Status, &'static str> {
    if window.label() != "pet" || !matches!(control, Control::Stop) {
        check_control_window(&window)?;
    }
    window.state::<Executor>().control(control)
}

#[tauri::command]
pub async fn computer_use_backend_status(
    window: WebviewWindow,
) -> Result<serde_json::Value, &'static str> {
    check_control_window(&window)?;
    backend_status(window, "/computer-use/status").await
}

#[tauri::command]
pub async fn computer_use_agent_status(
    window: WebviewWindow,
) -> Result<serde_json::Value, &'static str> {
    if window.label() != "pet" {
        check_control_window(&window)?;
    }
    backend_status(window, "/computer-use/agent-session").await
}

#[tauri::command]
pub async fn computer_use_agent_control(
    window: WebviewWindow,
    session_id: String,
    action: String,
) -> Result<serde_json::Value, &'static str> {
    if window.label() != "pet" {
        check_control_window(&window)?;
    }
    if !matches!(action.as_str(), "resume" | "pause" | "cancel") {
        return Err("invalid_control");
    }
    let cfg = crate::load_client_config(window.app_handle());
    let url = crate::backend_url(&cfg, "/computer-use/agent-session/control");
    let client = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(3))
        .build()
        .map_err(|_| "backend_unavailable")?;
    let response = crate::authorized_request(&cfg, client.post(url))
        .json(&serde_json::json!({"session_id": session_id, "action": action,
            "request_id": random_id()?}))
        .send()
        .await
        .map_err(|_| "backend_unavailable")?;
    if !response.status().is_success() {
        return Err("backend_denied");
    }
    response.json().await.map_err(|_| "backend_protocol_error")
}

async fn backend_status(
    window: WebviewWindow,
    path: &str,
) -> Result<serde_json::Value, &'static str> {
    let cfg = crate::load_client_config(window.app_handle());
    let url = crate::backend_url(&cfg, path);
    let client = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(3))
        .build()
        .map_err(|_| "backend_unavailable")?;
    let response = crate::authorized_request(&cfg, client.get(url))
        .send()
        .await
        .map_err(|_| "backend_unavailable")?;
    if !response.status().is_success() {
        return Err("backend_denied");
    }
    response.json().await.map_err(|_| "backend_protocol_error")
}
