//! Dream, Dream RPG / group and prompt-asset commands
//! (split from lib.rs, Phase 1).
use crate::*;

#[tauri::command]
pub async fn dream_get_state(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.get(backend_url(&cfg, "/dream/state")))
        .send()
        .await
        .map_err(|_| "Dream state 请求失败".to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn dream_get_stats(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.get(backend_url(&cfg, "/dream/stats")))
        .send()
        .await
        .map_err(|_| "Dream stats 请求失败".to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

pub async fn dream_rpg_request(app: &tauri::AppHandle, method: reqwest::Method, path: &str, body: serde_json::Value) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(app);
    let client = llm_http_client()?;
    let builder = authorized_request(&cfg, client.request(method, backend_url(&cfg, path)));
    let resp = builder.json(&body).send().await.map_err(|_| "Dream RPG request failed".to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn dream_get_capabilities(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app); let resp = authorized_request(&cfg, http_client()?.get(backend_url(&cfg, "/dream/capabilities"))).send().await.map_err(|_| "Dream capabilities request failed".to_string())?; let resp = require_success(resp).await?; resp.json().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn dream_rpg_state(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app); let resp = authorized_request(&cfg, http_client()?.get(backend_url(&cfg, "/dream/rpg/state"))).send().await.map_err(|_| "Dream RPG state request failed".to_string())?; let resp = require_success(resp).await?; resp.json().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn dream_rpg_transcript(app: tauri::AppHandle, before: Option<String>, limit: Option<u32>, dream_id: Option<String>) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app); let mut url = url::Url::parse(&backend_url(&cfg, "/dream/rpg/transcript")).map_err(|e| e.to_string())?;
    { let mut q = url.query_pairs_mut(); if let Some(c) = before { q.append_pair("before", &c); } if let Some(id) = dream_id { q.append_pair("dream_id", &id); } q.append_pair("limit", &limit.unwrap_or(50).to_string()); }
    let resp = authorized_request(&cfg, http_client()?.get(url.to_string())).send().await.map_err(|_| "Dream RPG transcript request failed".to_string())?; let resp = require_success(resp).await?; resp.json().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn dream_rpg_turn(app: tauri::AppHandle, body: serde_json::Value) -> Result<serde_json::Value, String> { dream_rpg_request(&app, reqwest::Method::POST, "/dream/rpg/turn", body).await }

#[tauri::command]
pub async fn dream_rpg_correction(app: tauri::AppHandle, body: serde_json::Value) -> Result<serde_json::Value, String> { dream_rpg_request(&app, reqwest::Method::POST, "/dream/rpg/corrections", body).await }

pub fn validate_dream_archive_component(value: &str, label: &str) -> Result<(), String> {
    if value.is_empty()
        || value.len() > 160
        || !value
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'-')
    {
        return Err(format!("Dream {label} 不合法"));
    }
    Ok(())
}

pub fn dream_archive_url(
    cfg: &crate::client_config::ClientConfig,
    path: &str,
    offset: Option<u32>,
    limit: Option<u32>,
    char_id: Option<&str>,
) -> Result<String, String> {
    let mut url = url::Url::parse(&backend_url(cfg, path))
        .map_err(|_| "Dream archive 后端地址无效".to_string())?;
    {
        let mut query = url.query_pairs_mut();
        if let Some(offset) = offset {
            query.append_pair("offset", &offset.to_string());
        }
        if let Some(limit) = limit {
            query.append_pair("limit", &limit.to_string());
        }
        if let Some(char_id) = char_id {
            query.append_pair("char_id", char_id);
        }
    }
    Ok(url.into())
}

#[tauri::command]
pub async fn dream_list_archive(
    app: tauri::AppHandle,
    offset: Option<u32>,
    limit: Option<u32>,
    char_id: Option<String>,
) -> Result<serde_json::Value, String> {
    let offset = offset.unwrap_or(0);
    let limit = limit.unwrap_or(20);
    if offset > 10_000 || !(1..=100).contains(&limit) {
        return Err("Dream archive 分页范围无效".to_string());
    }
    if let Some(char_id) = char_id.as_deref() {
        validate_dream_archive_component(char_id, "char_id")?;
    }
    let cfg = load_client_config(&app);
    let url = dream_archive_url(&cfg, "/dream/archive", Some(offset), Some(limit), char_id.as_deref())?;
    let resp = authorized_request(&cfg, http_client()?.get(url))
        .send()
        .await
        .map_err(|_| "Dream archive 列表请求失败".to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn dream_get_archive(
    app: tauri::AppHandle,
    dream_id: String,
    char_id: Option<String>,
) -> Result<serde_json::Value, String> {
    validate_dream_archive_component(&dream_id, "dream_id")?;
    if let Some(char_id) = char_id.as_deref() {
        validate_dream_archive_component(char_id, "char_id")?;
    }
    let cfg = load_client_config(&app);
    let path = format!("/dream/archive/{dream_id}");
    let url = dream_archive_url(&cfg, &path, None, None, char_id.as_deref())?;
    let resp = authorized_request(&cfg, http_client()?.get(url))
        .send()
        .await
        .map_err(|_| "Dream archive 详情请求失败".to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn dream_recall_access(
    app: tauri::AppHandle,
    dream_id: String,
    char_id: String,
    enabled: Option<bool>,
    preview: Option<String>,
) -> Result<serde_json::Value, String> {
    validate_dream_archive_component(&dream_id, "dream_id")?;
    validate_dream_archive_component(&char_id, "char_id")?;
    let cfg = load_client_config(&app);
    let url = backend_url(&cfg, "/dream/recall-access");
    let client = http_client()?;
    let request = match enabled {
        None => client.get(url).query(&[("dream_id", dream_id), ("char_id", char_id)]),
        Some(value) => client.post(url).json(&serde_json::json!({
            "dream_id": dream_id, "char_id": char_id, "enabled": value, "preview": preview
        })),
    };
    let response = authorized_request(&cfg, request).send().await.map_err(|e| e.without_url().to_string())?;
    require_success(response).await?.json().await.map_err(|e| e.without_url().to_string())
}

#[tauri::command]
pub async fn dream_cast_world(app: tauri::AppHandle, body: Option<serde_json::Value>) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let url = backend_url(&cfg, "/dream/world-casts");
    let request = match body {
        Some(value) => client.post(url).json(&value),
        None => client.get(url),
    };
    let response = authorized_request(&cfg, request).send().await.map_err(|e| e.without_url().to_string())?;
    require_success(response).await?.json().await.map_err(|e| e.without_url().to_string())
}

#[tauri::command]
pub async fn dream_enter(
    app: tauri::AppHandle,
    entry_reason: Option<String>,
    dream_mode: Option<String>,
    script_id: Option<String>,
    cast: Option<serde_json::Value>,
) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = llm_http_client()?;
    let mut body = serde_json::Map::new();
    if let Some(v) = entry_reason { body.insert("entry_reason".into(), v.into()); }
    if let Some(v) = dream_mode { body.insert("dream_mode".into(), v.into()); }
    if let Some(v) = script_id { body.insert("script_id".into(), v.into()); }
    if let Some(v) = cast { body.insert("cast".into(), v); }
    let resp = authorized_request(&cfg, client.post(backend_url(&cfg, "/dream/enter")))
        .json(&serde_json::Value::Object(body))
        .send()
        .await
        .map_err(|_| "Dream enter 请求失败".to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn dream_scene_action(app: tauri::AppHandle, fork: bool, revise: Option<bool>, body: serde_json::Value) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let http = llm_http_client()?;
    let req = if revise.unwrap_or(false) {
        http.patch(backend_url(&cfg, "/dream/session"))
    } else {
        http.post(backend_url(&cfg, if fork { "/dream/enter" } else { "/dream/chat" }))
    };
    let resp = authorized_request(&cfg, req)
        .json(&body).send().await.map_err(|e| e.to_string())?;
    require_success(resp).await?.json().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn dream_chat(app: tauri::AppHandle, message: String) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = llm_http_client()?;
    let resp = authorized_request(&cfg, client.post(backend_url(&cfg, "/dream/chat")))
        .json(&serde_json::json!({ "message": message }))
        .send()
        .await
        .map_err(|_| "Dream chat 请求失败".to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn dream_exit(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = llm_http_client()?;
    let resp = authorized_request(&cfg, client.post(backend_url(&cfg, "/dream/exit")))
        .json(&serde_json::json!({}))
        .send()
        .await
        .map_err(|_| "Dream exit 请求失败".to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn dream_wake(
    app: tauri::AppHandle,
    dream_id: Option<String>,
) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = llm_http_client()?;
    let resp = authorized_request(&cfg, client.post(backend_url(&cfg, "/dream/wake")))
        .json(&serde_json::json!({ "dream_id": dream_id }))
        .send()
        .await
        .map_err(|_| "Dream wake 请求失败".to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn dream_resume(
    app: tauri::AppHandle,
    dream_id: Option<String>,
) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = llm_http_client()?;
    let resp = authorized_request(&cfg, client.post(backend_url(&cfg, "/dream/resume")))
        .json(&serde_json::json!({ "dream_id": dream_id }))
        .send()
        .await
        .map_err(|_| "Dream resume 请求失败".to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn dream_get_settings(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let url = backend_url(&cfg, "/dream/settings");
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.get(&url))
        .send()
        .await
        .map_err(|_| "Dream settings 请求失败".to_string())?;
    let status = resp.status();
    if !status.is_success() {
        return Err(safe_http_error(resp).await);
    }
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn dream_update_settings(
    app: tauri::AppHandle,
    char_id: Option<String>,
    etag: Option<String>,
    enable_dream_lorebook: Option<bool>,
    memory_access: Option<String>,
    boundary_level: Option<String>,
    world_layer: Option<String>,
    lucid_mode: Option<String>,
    jailbreak_presets: Option<Vec<String>>,
    display: Option<serde_json::Value>,
) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let url = backend_url(&cfg, "/dream/settings");
    let client = http_client()?;
    let mut body = serde_json::Map::new();
    if let Some(v) = enable_dream_lorebook { body.insert("enable_dream_lorebook".into(), v.into()); }
    if let Some(v) = memory_access   { body.insert("memory_access".into(), v.into()); }
    if let Some(v) = boundary_level  { body.insert("boundary_level".into(), v.into()); }
    if let Some(v) = world_layer     { body.insert("world_layer".into(), v.into()); }
    if let Some(v) = lucid_mode      { body.insert("lucid_mode".into(), v.into()); }
    if let Some(v) = jailbreak_presets { body.insert("jailbreak_presets".into(), serde_json::json!(v)); }
    if let Some(v) = display         { body.insert("display".into(), v); }
    if let Some(id) = char_id { body.insert("char_id".into(), id.into()); }
    let body_json = serde_json::Value::Object(body);
    let mut request = authorized_request(&cfg, client.patch(&url));
    if let Some(tag) = etag { request = request.header("If-Match", tag); }
    let resp = request
        .json(&body_json)
        .send()
        .await
        .map_err(|_| "Dream settings 更新失败".to_string())?;
    let status = resp.status();
    if !status.is_success() {
        return Err(safe_http_error(resp).await);
    }
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

pub fn group_dream_path(group_id: &str, suffix: &str) -> String {
    format!("/group/{}/dream/{}", group_id, suffix)
}

#[tauri::command]
pub async fn dream_group_get_state(app: tauri::AppHandle, group_id: String) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.get(backend_url(&cfg, &group_dream_path(&group_id, "state"))))
        .send().await.map_err(|_| "Group Dream state 请求失败".to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn dream_group_enter(app: tauri::AppHandle, group_id: String) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = llm_http_client()?;
    let resp = authorized_request(&cfg, client.post(backend_url(&cfg, &group_dream_path(&group_id, "enter"))))
        .json(&serde_json::json!({})).send().await.map_err(|_| "Group Dream enter 请求失败".to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn dream_group_chat(app: tauri::AppHandle, group_id: String, message: String) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = llm_http_client()?;
    let resp = authorized_request(&cfg, client.post(backend_url(&cfg, &group_dream_path(&group_id, "send"))))
        .json(&serde_json::json!({ "content": message })).send().await.map_err(|_| "Group Dream chat 请求失败".to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn dream_group_exit(app: tauri::AppHandle, group_id: String) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = llm_http_client()?;
    let resp = authorized_request(&cfg, client.post(backend_url(&cfg, &group_dream_path(&group_id, "exit"))))
        .json(&serde_json::json!({})).send().await.map_err(|_| "Group Dream exit 请求失败".to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn dream_group_get_settings(app: tauri::AppHandle, group_id: String) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.get(backend_url(&cfg, &group_dream_path(&group_id, "settings"))))
        .send().await.map_err(|_| "Group Dream settings 请求失败".to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn dream_group_update_settings(
    app: tauri::AppHandle,
    group_id: String,
    enable_dream_lorebook: Option<bool>,
    boundary_level: Option<String>,
    world_layer: Option<String>,
    jailbreak_presets: Option<Vec<String>>,
    per_char: Option<serde_json::Value>,
) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let mut body = serde_json::Map::new();
    if let Some(v) = enable_dream_lorebook { body.insert("enable_dream_lorebook".into(), v.into()); }
    if let Some(v) = boundary_level { body.insert("boundary_level".into(), v.into()); }
    if let Some(v) = world_layer { body.insert("world_layer".into(), v.into()); }
    if let Some(v) = jailbreak_presets { body.insert("jailbreak_presets".into(), serde_json::json!(v)); }
    if let Some(v) = per_char { body.insert("per_char".into(), v); }
    let resp = authorized_request(&cfg, client.patch(backend_url(&cfg, &group_dream_path(&group_id, "settings"))))
        .json(&serde_json::Value::Object(body)).send().await.map_err(|_| "Group Dream settings 更新失败".to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn dream_list_presets(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.get(backend_url(&cfg, "/dream/presets")))
        .send().await.map_err(|_| "Dream presets 请求失败".to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn dream_list_worlds(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.get(backend_url(&cfg, "/dream/worlds")))
        .send().await.map_err(|_| "Dream worlds 请求失败".to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn dream_list_scenarios(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.get(backend_url(&cfg, "/dream/scenarios")))
        .send().await.map_err(|_| "Dream scenarios 请求失败".to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_prompt_assets(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = client
        .get(backend_url(&cfg, "/settings/prompt-assets"))
        .bearer_auth(&cfg.admin_token)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(safe_http_error(resp).await);
    }
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn patch_prompt_assets(
    app: tauri::AppHandle,
    active_character: Option<String>,
    enabled_lorebooks: Option<Vec<String>>,
    enabled_jailbreaks: Option<Vec<String>>,
) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let mut body = serde_json::Map::new();
    if let Some(v) = active_character {
        body.insert("active_character".into(), v.into());
    }
    if let Some(v) = enabled_lorebooks {
        body.insert("enabled_lorebooks".into(), serde_json::Value::Array(v.into_iter().map(serde_json::Value::String).collect()));
    }
    if let Some(v) = enabled_jailbreaks {
        body.insert("enabled_jailbreaks".into(), serde_json::Value::Array(v.into_iter().map(serde_json::Value::String).collect()));
    }
    let body_json = serde_json::Value::Object(body);
    let resp = client
        .patch(backend_url(&cfg, "/settings/prompt-assets"))
        .bearer_auth(&cfg.admin_token)
        .json(&body_json)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = resp.status();
    if !status.is_success() {
        let body_text = resp.text().await.unwrap_or_default();
        return Err(format!("HTTP {} — {}", status.as_u16(), body_text));
    }
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}
