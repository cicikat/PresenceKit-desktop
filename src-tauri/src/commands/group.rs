//! Group chat and meta-mode commands (split from lib.rs, Phase 1).
use crate::*;

#[tauri::command]
pub async fn group_list(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.get(backend_url(&cfg, "/group/list")))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() { return Err(safe_http_error(resp).await); }
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn group_create(
    app: tauri::AppHandle,
    roster: Vec<String>,
    domain: String,
    settings: Option<serde_json::Value>,
    group_id: Option<String>,
) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let mut body = serde_json::Map::new();
    body.insert("roster".into(), serde_json::json!(roster));
    body.insert("domain".into(), domain.into());
    if let Some(v) = settings { body.insert("settings".into(), v); }
    if let Some(v) = group_id { body.insert("group_id".into(), v.into()); }
    let resp = authorized_request(&cfg, client.post(backend_url(&cfg, "/group/create")))
        .json(&serde_json::Value::Object(body))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() { return Err(safe_http_error(resp).await); }
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn group_get(app: tauri::AppHandle, id: String) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let url = backend_url(&cfg, &format!("/group/{}", id));
    let resp = authorized_request(&cfg, client.get(&url))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() { return Err(safe_http_error(resp).await); }
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn group_send(app: tauri::AppHandle, id: String, message: String) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let url = backend_url(&cfg, &format!("/group/{}/send", id));
    let resp = authorized_request(&cfg, client.post(&url))
        .json(&serde_json::json!({ "message": message }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() { return Err(safe_http_error(resp).await); }
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn group_history(app: tauri::AppHandle, id: String, before: Option<f64>) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let path = if let Some(ts) = before {
        format!("/group/{}/history?before={}", id, ts)
    } else {
        format!("/group/{}/history", id)
    };
    let resp = authorized_request(&cfg, client.get(backend_url(&cfg, &path)))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() { return Err(safe_http_error(resp).await); }
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn group_settings_get(app: tauri::AppHandle, id: String) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let url = backend_url(&cfg, &format!("/group/{}/settings", id));
    let resp = authorized_request(&cfg, client.get(&url))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() { return Err(safe_http_error(resp).await); }
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn group_settings_patch(app: tauri::AppHandle, id: String, settings: serde_json::Value) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let url = backend_url(&cfg, &format!("/group/{}/settings", id));
    let resp = authorized_request(&cfg, client.patch(&url))
        .json(&settings)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() { return Err(safe_http_error(resp).await); }
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn group_delete(app: tauri::AppHandle, id: String) -> Result<(), String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let url = backend_url(&cfg, &format!("/group/{}", id));
    let resp = authorized_request(&cfg, client.delete(&url))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() { return Err(safe_http_error(resp).await); }
    Ok(())
}

#[tauri::command]
pub async fn group_patch_roster(app: tauri::AppHandle, id: String, roster: Vec<String>) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let url = backend_url(&cfg, &format!("/group/{}/roster", id));
    let resp = authorized_request(&cfg, client.patch(&url))
        .json(&serde_json::json!({ "roster": roster }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() { return Err(safe_http_error(resp).await); }
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_meta_mode(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.get(backend_url(&cfg, "/system/meta-mode")))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn patch_meta_mode(
    app: tauri::AppHandle,
    mode: String,
    ttl_seconds: Option<u64>,
) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let mut body = serde_json::Map::new();
    body.insert("mode".into(), mode.into());
    if let Some(ttl) = ttl_seconds {
        body.insert("ttl_seconds".into(), ttl.into());
    }
    let resp = authorized_request(&cfg, client.patch(backend_url(&cfg, "/system/meta-mode")))
        .json(&serde_json::Value::Object(body))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn patch_presence_nag(
    app: tauri::AppHandle,
    enabled: bool,
) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.put(backend_url(&cfg, "/scheduler/config")))
        .json(&serde_json::json!({ "presence_nag": enabled }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn patch_proactive_gap(app: tauri::AppHandle, hours: f64) -> Result<(), String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.put(backend_url(&cfg, "/scheduler/config")))
        .json(&serde_json::json!({ "global_proactive_min_gap_hours": hours }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    require_success(resp).await.map(|_| ())
}

#[tauri::command]
pub async fn get_proactive_gap_hours(app: tauri::AppHandle) -> Result<f64, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.get(backend_url(&cfg, "/scheduler/config")))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let resp = require_success(resp).await?;
    let body: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
    let secs = body.get("global_proactive_min_gap_seconds")
        .and_then(|v| v.as_f64())
        .unwrap_or(2700.0);
    Ok(secs / 3600.0)
}
