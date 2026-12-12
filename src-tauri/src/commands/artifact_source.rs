use crate::*;
use super::chat::{chat_artifact_url, is_chat_artifact_id};

/// Authenticated, bounded original UTF-8; the renderer cannot choose a URL.
#[tauri::command]
pub async fn read_chat_artifact_source(session_id: String, connection_key: String, app: tauri::AppHandle, artifact_id: String) -> Result<String,String> {
    if !is_chat_artifact_id(&artifact_id) {return Err("HTTP 422".into());}
    let cfg = load_client_config(&app);
    let client=reqwest::Client::builder().no_proxy().redirect(reqwest::redirect::Policy::none())
        .timeout(std::time::Duration::from_secs(30)).build().map_err(|_| "Cannot connect")?;
    let mut response=session_request(&cfg, client.get(chat_artifact_url(&cfg,&artifact_id,false)?), &session_id, &connection_key)?
        .send().await.map_err(|_| "Artifact read failed")?;
    if !response.status().is_success(){return Err(format!("HTTP {}",response.status().as_u16()));}
    let mime=response.headers().get(reqwest::header::CONTENT_TYPE).and_then(|v|v.to_str().ok()).unwrap_or("").split(';').next().unwrap_or("").trim().to_ascii_lowercase();
    if !(mime.starts_with("text/") || matches!(mime.as_str(),"application/json"|"application/xml"|"application/markdown"|"application/javascript"|"application/yaml"|"application/octet-stream"|"")) {return Err("HTTP 415".into());}
    const LIMIT:usize=2*1024*1024;
    if response.content_length().unwrap_or(0)>LIMIT as u64 {return Err("HTTP 413".into());}
    let mut bytes=Vec::new();
    while let Some(chunk)=response.chunk().await.map_err(|_| "Artifact read failed")? {
        if bytes.len()+chunk.len()>LIMIT {return Err("HTTP 413".into());} bytes.extend_from_slice(&chunk);
    }
    if bytes.contains(&0){return Err("HTTP 415".into());}
    String::from_utf8(bytes).map_err(|_| "Invalid UTF-8 document".into())
}
