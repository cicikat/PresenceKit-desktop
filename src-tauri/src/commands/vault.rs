//! Credential Vault owner commands (PR-4 §1.2 desktop).
//! Thin authorized bridges to the backend vault REST API
//! (Emerald-presence admin/routers/vault.py). Secrets only ever transit
//! this layer inside a single request/response; nothing is logged or
//! persisted on the desktop side.
use crate::*;

fn valid_id(id: &str) -> Result<(), String> {
    if id.is_empty() || id.len() > 128 || id.chars().any(|c| c == '/' || c == '\\' || c.is_control()) {
        return Err("HTTP 422: invalid vault id".into());
    }
    Ok(())
}

#[tauri::command]
pub async fn vault_list_credentials(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.get(backend_url(&cfg, "/vault/credentials")))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() { return Err(safe_http_error(resp).await); }
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn vault_create_credential(app: tauri::AppHandle, body: serde_json::Value) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.post(backend_url(&cfg, "/vault/credentials")))
        .json(&body)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() { return Err(safe_http_error(resp).await); }
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn vault_reveal_credential(app: tauri::AppHandle, credential_id: String) -> Result<serde_json::Value, String> {
    valid_id(&credential_id)?;
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let url = backend_url(&cfg, &format!("/vault/credentials/{}/reveal", credential_id));
    let resp = authorized_request(&cfg, client.post(&url))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() { return Err(safe_http_error(resp).await); }
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn vault_patch_credential(app: tauri::AppHandle, credential_id: String, body: serde_json::Value) -> Result<serde_json::Value, String> {
    valid_id(&credential_id)?;
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let url = backend_url(&cfg, &format!("/vault/credentials/{}", credential_id));
    let resp = authorized_request(&cfg, client.patch(&url))
        .json(&body)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() { return Err(safe_http_error(resp).await); }
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn vault_delete_credential(app: tauri::AppHandle, credential_id: String) -> Result<(), String> {
    valid_id(&credential_id)?;
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let url = backend_url(&cfg, &format!("/vault/credentials/{}", credential_id));
    let resp = authorized_request(&cfg, client.delete(&url))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() { return Err(safe_http_error(resp).await); }
    Ok(())
}

#[tauri::command]
pub async fn vault_cancel_request(app: tauri::AppHandle, request_id: String) -> Result<serde_json::Value, String> {
    valid_id(&request_id)?;
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let url = backend_url(&cfg, &format!("/vault/requests/{}/cancel", request_id));
    let resp = authorized_request(&cfg, client.post(&url))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() { return Err(safe_http_error(resp).await); }
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}
