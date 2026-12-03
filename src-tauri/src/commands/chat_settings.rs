//! Chat settings, model routing, TTS, tool-loop / thinking settings
//! and lorebook / jailbreak CRUD (split from lib.rs, Phase 1).
use crate::*;

#[tauri::command]
pub async fn get_chat_settings(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;

    let mode_resp = authorized_request(&cfg, client.get(backend_url(&cfg, "/chat-mode")))
        .send().await.map_err(|e| e.to_string())?;
    let mode_resp = require_success(mode_resp).await?;
    let mode_val: serde_json::Value = mode_resp.json().await.map_err(|e| e.to_string())?;

    let style_resp = authorized_request(&cfg, client.get(backend_url(&cfg, "/chat-style")))
        .send().await.map_err(|e| e.to_string())?;
    let style_resp = require_success(style_resp).await?;
    let style_val: serde_json::Value = style_resp.json().await.map_err(|e| e.to_string())?;

    let multi_resp = authorized_request(&cfg, client.get(backend_url(&cfg, "/chat-multi-message")))
        .send().await.map_err(|e| e.to_string())?;
    let multi_resp = require_success(multi_resp).await?;
    let multi_val: serde_json::Value = multi_resp.json().await.map_err(|e| e.to_string())?;

    Ok(serde_json::json!({
        "mode": mode_val.get("mode").and_then(|v| v.as_str()).unwrap_or("chat"),
        "style": style_val.get("style").and_then(|v| v.as_str()).unwrap_or("roleplay"),
        "multi_message": multi_val.get("multi_message").and_then(|v| v.as_bool()).unwrap_or(false),
    }))
}

#[tauri::command]
pub async fn set_chat_mode(app: tauri::AppHandle, mode: String) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.put(backend_url(&cfg, "/chat-mode")))
        .json(&serde_json::json!({ "mode": mode }))
        .send().await.map_err(|e| e.to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn set_chat_style(app: tauri::AppHandle, style: String) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.put(backend_url(&cfg, "/chat-style")))
        .json(&serde_json::json!({ "style": style }))
        .send().await.map_err(|e| e.to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn set_chat_multi_message(app: tauri::AppHandle, enabled: bool) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.put(backend_url(&cfg, "/chat-multi-message")))
        .json(&serde_json::json!({ "enabled": enabled }))
        .send().await.map_err(|e| e.to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_model_routing(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let resp = authorized_request(&cfg, http_client()?.get(backend_url(&cfg, "/settings/model-routing")))
        .send().await.map_err(|e| e.to_string())?;
    require_success(resp).await?.json().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn set_model_routing(app: tauri::AppHandle, active_routing: String) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let resp = authorized_request(&cfg, http_client()?.put(backend_url(&cfg, "/settings/model-routing")))
        .json(&serde_json::json!({ "active_routing": active_routing })).send().await.map_err(|e| e.to_string())?;
    require_success(resp).await?.json().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn list_routing_profiles(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let resp = authorized_request(&cfg, http_client()?.get(backend_url(&cfg, "/model-presets/routing-profiles")))
        .send().await.map_err(|e| e.to_string())?;
    require_success(resp).await?.json().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn set_character_model_routing(app: tauri::AppHandle, char_id: String, model_routing: Option<String>) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let resp = authorized_request(&cfg, http_client()?.patch(backend_url(&cfg, &format!("/character/{}/model-routing", char_id))))
        .json(&serde_json::json!({ "model_routing": model_routing }))
        .send().await.map_err(|e| e.to_string())?;
    require_success(resp).await?.json().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_desktop_tts(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let resp = authorized_request(&cfg, http_client()?.get(backend_url(&cfg, "/settings/tts-desktop")))
        .send().await.map_err(|e| e.to_string())?;
    require_success(resp).await?.json().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn set_desktop_tts(app: tauri::AppHandle, enabled: bool) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let resp = authorized_request(&cfg, http_client()?.post(backend_url(&cfg, "/settings/tts-desktop")))
        .json(&serde_json::json!({ "enabled": enabled })).send().await.map_err(|e| e.to_string())?;
    require_success(resp).await?.json().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_tts_auto_play(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let resp = authorized_request(&cfg, http_client()?.get(backend_url(&cfg, "/settings/tts-auto-play")))
        .send().await.map_err(|e| e.to_string())?;
    require_success(resp).await?.json().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn set_tts_auto_play(
    app: tauri::AppHandle,
    chat: Option<bool>,
    dream: Option<bool>,
    video_call: Option<bool>,
    desktop_pet: Option<bool>,
    mobile: Option<bool>,
) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let mut payload = serde_json::Map::new();
    if let Some(value) = chat { payload.insert("chat".into(), value.into()); }
    if let Some(value) = dream { payload.insert("dream".into(), value.into()); }
    if let Some(value) = video_call { payload.insert("video_call".into(), value.into()); }
    if let Some(value) = desktop_pet { payload.insert("desktop_pet".into(), value.into()); }
    if let Some(value) = mobile { payload.insert("mobile".into(), value.into()); }
    let resp = authorized_request(&cfg, http_client()?.post(backend_url(&cfg, "/settings/tts-auto-play")))
        .json(&serde_json::Value::Object(payload)).send().await.map_err(|e| e.to_string())?;
    require_success(resp).await?.json().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn synthesize_desktop_voice(app: tauri::AppHandle, text: String, emotion: String, scene: Option<String>) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let resp = authorized_request(&cfg, llm_http_client()?.post(backend_url(&cfg, "/tts/synthesize")))
        .json(&serde_json::json!({ "text": text, "emotion": emotion, "scene": scene.unwrap_or_else(|| "desktop_pet".into()) })).send().await.map_err(|e| e.to_string())?;
    require_success(resp).await?.json().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_tool_loop_settings(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.get(backend_url(&cfg, "/settings/tool-loop")))
        .send().await.map_err(|e| e.to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn update_tool_loop_settings(
    app: tauri::AppHandle,
    enabled: Option<bool>,
    max_steps: Option<u32>,
    total_timeout_s: Option<u32>,
    categories: Option<Vec<String>>,
    exclude_tools: Option<Vec<String>>,
    nudge_hint: Option<String>,
) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let mut body = serde_json::Map::new();
    if let Some(v) = enabled {
        body.insert("enabled".into(), v.into());
    }
    if let Some(v) = max_steps { body.insert("max_steps".into(), v.into()); }
    if let Some(v) = total_timeout_s { body.insert("total_timeout_s".into(), v.into()); }
    if let Some(v) = categories { body.insert("categories".into(), serde_json::json!(v)); }
    if let Some(v) = exclude_tools { body.insert("exclude_tools".into(), serde_json::json!(v)); }
    if let Some(v) = nudge_hint { body.insert("nudge_hint".into(), v.into()); }
    let resp = authorized_request(&cfg, client.post(backend_url(&cfg, "/settings/tool-loop")))
        .json(&serde_json::Value::Object(body))
        .send().await.map_err(|e| e.to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_thinking_settings(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.get(backend_url(&cfg, "/settings/thinking")))
        .send().await.map_err(|e| e.to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn update_thinking_settings(
    app: tauri::AppHandle,
    enabled: Option<bool>,
    mode: Option<String>,
    apply_to_proactive: Option<bool>,
    monologue_max_tokens: Option<u32>,
) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let mut body = serde_json::Map::new();
    if let Some(v) = enabled {
        body.insert("enabled".into(), v.into());
    }
    if let Some(v) = mode {
        body.insert("mode".into(), v.into());
    }
    if let Some(v) = apply_to_proactive { body.insert("apply_to_proactive".into(), v.into()); }
    if let Some(v) = monologue_max_tokens { body.insert("monologue_max_tokens".into(), v.into()); }
    let resp = authorized_request(&cfg, client.post(backend_url(&cfg, "/settings/thinking")))
        .json(&serde_json::Value::Object(body))
        .send().await.map_err(|e| e.to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_output_segment_enforce_settings(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let resp = authorized_request(&cfg, http_client()?.get(backend_url(&cfg, "/output-segment-enforce")))
        .send().await.map_err(|e| e.to_string())?;
    require_success(resp).await?.json().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn update_output_segment_enforce_settings(
    app: tauri::AppHandle,
    enabled: bool,
) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let resp = authorized_request(&cfg, http_client()?.put(backend_url(&cfg, "/output-segment-enforce")))
        .json(&serde_json::json!({ "enabled": enabled }))
        .send().await.map_err(|e| e.to_string())?;
    require_success(resp).await?.json().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_lorebook_entries(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.get(backend_url(&cfg, "/lorebook")))
        .send().await.map_err(|e| e.to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn add_lorebook_entry(app: tauri::AppHandle, entry: serde_json::Value) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.post(backend_url(&cfg, "/lorebook")))
        .json(&entry).send().await.map_err(|e| e.to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn update_lorebook_entry(app: tauri::AppHandle, eid: String, entry: serde_json::Value) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let url = backend_url(&cfg, &format!("/lorebook/{}", eid));
    let resp = authorized_request(&cfg, client.put(&url))
        .json(&entry).send().await.map_err(|e| e.to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn delete_lorebook_entry(app: tauri::AppHandle, eid: String) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let url = backend_url(&cfg, &format!("/lorebook/{}", eid));
    let resp = authorized_request(&cfg, client.delete(&url))
        .send().await.map_err(|e| e.to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_jailbreak_entries(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.get(backend_url(&cfg, "/jailbreak-entries")))
        .send().await.map_err(|e| e.to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn add_jailbreak_entry(app: tauri::AppHandle, entry: serde_json::Value) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.post(backend_url(&cfg, "/jailbreak-entries")))
        .json(&entry).send().await.map_err(|e| e.to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn update_jailbreak_entry(app: tauri::AppHandle, eid: String, entry: serde_json::Value) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let url = backend_url(&cfg, &format!("/jailbreak-entries/{}", eid));
    let resp = authorized_request(&cfg, client.put(&url))
        .json(&entry).send().await.map_err(|e| e.to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn delete_jailbreak_entry(app: tauri::AppHandle, eid: String) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let url = backend_url(&cfg, &format!("/jailbreak-entries/{}", eid));
    let resp = authorized_request(&cfg, client.delete(&url))
        .send().await.map_err(|e| e.to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}
