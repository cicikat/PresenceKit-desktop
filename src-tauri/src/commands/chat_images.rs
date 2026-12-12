use super::chat::{bounded_artifact_bytes, chat_artifact_url, is_chat_artifact_id};
use crate::*;

#[tauri::command]
pub async fn preview_chat_image(
    session_id: String,
    connection_key: String,
    app: tauri::AppHandle,
    artifact_id: String,
) -> Result<String, String> {
    if !is_chat_artifact_id(&artifact_id) {
        return Err("HTTP 422".into());
    }
    render_image(app, session_id, connection_key, &artifact_id, false).await
}

#[tauri::command]
pub async fn preview_chat_media(
    session_id: String,
    connection_key: String,
    app: tauri::AppHandle,
    sha256: String,
) -> Result<String, String> {
    if sha256.len() != 64 || !sha256.bytes().all(|b| b.is_ascii_hexdigit()) {
        return Err("HTTP 422".into());
    }
    render_image(
        app,
        session_id,
        connection_key,
        &sha256.to_ascii_lowercase(),
        true,
    )
    .await
}

async fn render_image(
    app: tauri::AppHandle,
    session_id: String,
    connection_key: String,
    id: &str,
    upload: bool,
) -> Result<String, String> {
    let cfg = load_client_config(&app);
    let url = if upload {
        backend_url(&cfg, &format!("/chat/media/{id}"))
    } else {
        chat_artifact_url(&cfg, id, true)?.to_string()
    };
    let client = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(std::time::Duration::from_secs(8))
        .timeout(std::time::Duration::from_secs(60))
        .build()
        .map_err(|_| "Cannot connect")?;
    let response = session_request(&cfg, client.get(url), &session_id, &connection_key)?
        .send()
        .await
        .map_err(|_| "Image preview failed")?;
    let mime = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("")
        .split(';')
        .next()
        .unwrap_or("")
        .trim()
        .to_string();
    if !response.status().is_success() {
        return Err(safe_http_error(response).await);
    }
    if !(matches!(mime.as_str(), "image/png" | "image/jpeg" | "image/webp")
        || (upload && mime == "image/gif"))
    {
        return Err("HTTP 415".into());
    }
    let bytes = bounded_artifact_bytes(response).await?;
    if upload {
        use sha2::{Digest, Sha256};
        if format!("{:x}", Sha256::digest(&bytes)) != id {
            return Err("Image content mismatch".into());
        }
    }
    Ok(format!(
        "data:{};base64,{}",
        mime,
        base64::engine::general_purpose::STANDARD.encode(bytes)
    ))
}
