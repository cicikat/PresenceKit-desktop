//! Desktop v5 capability / Muse Studio commands (work order Phase 2.3 + 3B).
//! Thin authenticated proxies to the backend's desktop-profile endpoints:
//! GET /capabilities/mcp, /spaces CRUD + items, GET /studio/library and
//! GET /studio/self-item. All requests go through http_client() (reqwest
//! no_proxy) with the configured bearer token; response and error mapping
//! reuse http_client::require_success / safe_http_error. No admin scope is
//! requested from here — the backend enforces state.read / chat /
//! memory.read on these routes (see backend contract
//! docs/contracts/three-repo/desktop-v5-studio-and-capabilities.md).
use crate::*;

fn studio_url(cfg: &crate::client_config::ClientConfig, path: &str) -> String {
    backend_url(cfg, path)
}

async fn studio_send(
    app: tauri::AppHandle,
    build: impl FnOnce(&crate::client_config::ClientConfig, reqwest::Client) -> reqwest::RequestBuilder,
) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, build(&cfg, client))
        .send()
        .await
        .map_err(|_| "CHAT_CONNECT_FAILED".to_string())?;
    let resp = require_success(resp).await?;
    let text = resp.text().await.map_err(|_| "CHAT_RESPONSE_UNREADABLE".to_string())?;
    if text.trim().is_empty() {
        return Ok(serde_json::json!({}));
    }
    serde_json::from_str(&text).map_err(|_| "CHAT_RESPONSE_UNREADABLE".to_string())
}

fn with_char_id(
    request: reqwest::RequestBuilder,
    char_id: Option<String>,
) -> reqwest::RequestBuilder {
    match char_id.as_deref() {
        Some(cid) if !cid.is_empty() => request.query(&[("char_id", cid)]),
        _ => request,
    }
}

#[tauri::command]
pub async fn load_mcp_capabilities(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    studio_send(app, |cfg, client| client.get(studio_url(cfg, "/capabilities/mcp"))).await
}

#[tauri::command]
pub async fn list_studio_spaces(
    app: tauri::AppHandle,
    char_id: Option<String>,
) -> Result<serde_json::Value, String> {
    studio_send(app, |cfg, client| {
        with_char_id(client.get(studio_url(cfg, "/spaces")), char_id)
    })
    .await
}

#[tauri::command]
pub async fn get_studio_space(
    app: tauri::AppHandle,
    space_id: String,
    char_id: Option<String>,
) -> Result<serde_json::Value, String> {
    studio_send(app, |cfg, client| {
        with_char_id(client.get(studio_url(cfg, &format!("/spaces/{space_id}")))
            .query(&[("include_view_project", "true")]), char_id)
    })
    .await
}

#[tauri::command]
pub async fn update_studio_space(
    app: tauri::AppHandle,
    space_id: String,
    payload: serde_json::Value,
    char_id: Option<String>,
) -> Result<serde_json::Value, String> {
    studio_send(app, |cfg, client| {
        with_char_id(
            client.patch(studio_url(cfg, &format!("/spaces/{space_id}"))).json(&payload),
            char_id,
        )
    })
    .await
}

#[tauri::command]
pub async fn delete_studio_space(
    app: tauri::AppHandle,
    space_id: String,
    char_id: Option<String>,
) -> Result<serde_json::Value, String> {
    studio_send(app, |cfg, client| {
        with_char_id(client.delete(studio_url(cfg, &format!("/spaces/{space_id}"))), char_id)
    })
    .await
}

#[tauri::command]
pub async fn add_studio_item(
    app: tauri::AppHandle,
    space_id: String,
    payload: serde_json::Value,
    char_id: Option<String>,
) -> Result<serde_json::Value, String> {
    studio_send(app, |cfg, client| {
        with_char_id(
            client.post(studio_url(cfg, &format!("/spaces/{space_id}/items"))).json(&payload),
            char_id,
        )
    })
    .await
}

#[tauri::command]
pub async fn update_studio_item(
    app: tauri::AppHandle,
    space_id: String,
    item_id: String,
    payload: serde_json::Value,
    char_id: Option<String>,
) -> Result<serde_json::Value, String> {
    studio_send(app, |cfg, client| {
        with_char_id(
            client
                .patch(studio_url(cfg, &format!("/spaces/{space_id}/items/{item_id}")))
                .json(&payload),
            char_id,
        )
    })
    .await
}

#[tauri::command]
pub async fn delete_studio_item(
    app: tauri::AppHandle,
    space_id: String,
    item_id: String,
    char_id: Option<String>,
) -> Result<serde_json::Value, String> {
    studio_send(app, |cfg, client| {
        with_char_id(
            client.delete(studio_url(cfg, &format!("/spaces/{space_id}/items/{item_id}"))),
            char_id,
        )
    })
    .await
}

#[tauri::command]
pub async fn load_studio_library(
    app: tauri::AppHandle,
    char_id: Option<String>,
    limit: Option<u32>,
) -> Result<serde_json::Value, String> {
    studio_send(app, |cfg, client| {
        let request = with_char_id(client.get(studio_url(cfg, "/studio/library")), char_id);
        match limit {
            Some(limit) => request.query(&[("limit", limit)]),
            None => request,
        }
    })
    .await
}

#[tauri::command]
pub async fn load_studio_self_item(
    app: tauri::AppHandle,
    path: String,
    offset: Option<usize>,
    char_id: Option<String>,
) -> Result<serde_json::Value, String> {
    studio_send(app, |cfg, client| {
        let request = client
            .get(studio_url(cfg, "/studio/self-item"))
            .query(&[("path", path.as_str())]);
        let request = if let Some(offset) = offset {request.query(&[("offset",offset)])} else {request};
        with_char_id(request, char_id)
    })
    .await
}

#[tauri::command]
pub async fn read_studio_space_file(
    app: tauri::AppHandle,
    space_id: String,
    item_id: String,
    offset: Option<usize>,
    char_id: Option<String>,
) -> Result<serde_json::Value, String> {
    studio_send(app, |cfg, client| {
        let request = client.get(studio_url(
            cfg,
            &format!("/spaces/{space_id}/items/{item_id}/file"),
        ));
        let request = match offset {
            Some(offset) if offset > 0 => request.query(&[("offset", offset)]),
            _ => request,
        };
        with_char_id(request, char_id)
    })
    .await
}
