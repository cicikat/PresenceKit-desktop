//! Chat send / media / artifact / avatar / video-call commands
//! (split from lib.rs, Phase 1).
use crate::*;

// cc-tasks/36：右键引用回复。与后端 Emerald-presence Brief 98 §2 的 reply_to 契约对齐，
// ts 为 epoch 秒；旧后端忽略未知字段，不需要单独降级处理。
#[derive(serde::Deserialize, serde::Serialize)]
pub(crate) struct ReplyToPayload {
    text: String,
    ts: f64,
    #[serde(default)]
    message_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    focus_text: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    segment_index: Option<u64>,
}

#[cfg(test)]
mod reply_focus_tests {
    use super::ReplyToPayload;

    #[test]
    fn ipc_quote_retains_focus_for_json_and_upload_serialization() {
        let value = serde_json::json!({"text": "preview", "ts": 1.0,
            "message_id": "turn:assistant", "focus_text": "second", "segment_index": 1});
        let payload: ReplyToPayload = serde_json::from_value(value.clone()).unwrap();
        assert_eq!(serde_json::json!(payload), value);
        let old: ReplyToPayload = serde_json::from_value(serde_json::json!({"text":"old", "ts":1.0})).unwrap();
        let wire = serde_json::json!(old);
        assert!(wire.get("focus_text").is_none());
        assert!(wire.get("segment_index").is_none());
    }
}

#[tauri::command]
pub async fn send_chat(session_id: String, connection_key: String,
    app: tauri::AppHandle,
    message: String,
    reply_to: Option<ReplyToPayload>,
    audio_perception_id: Option<String>,
    audio_perception_text: Option<String>,
    voice_receipt_ids: Option<Vec<String>>,
    voice_receipt_texts: Option<Vec<String>>,
    video_observation_id: Option<String>,
    video_call_camera_context: Option<bool>,
    request_id: Option<String>,
) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = chat_http_client()?;

    let mut body = serde_json::json!({ "message": message });
    if let Some(id) = audio_perception_id.filter(|value| value.len() <= 128) {
        body["audio_perception_id"] = serde_json::json!(id);
        if let Some(text) = audio_perception_text.filter(|value| value.len() <= 12_000) {
            body["audio_perception_text"] = serde_json::json!(text);
        }
    }
    // 多段语音回执（工单 A3）：最多 16 段，逐项长度受限；后端逐个校验并取最差置信度。
    if let Some(ids) = voice_receipt_ids.filter(|v| !v.is_empty() && v.len() <= 16 && v.iter().all(|i| i.len() <= 128)) {
        body["voice_receipt_ids"] = serde_json::json!(ids);
        if let Some(texts) = voice_receipt_texts.filter(|v| v.len() <= 16 && v.iter().all(|t| t.len() <= 12_000)) {
            body["voice_receipt_texts"] = serde_json::json!(texts);
        }
    }
    if video_call_camera_context == Some(true) {
        body["video_call_camera_context"] = serde_json::json!(true);
    }
    if let Some(id) = video_observation_id.filter(|value| value.len() <= 128) {
        body["video_observation_id"] = serde_json::json!(id);
    }
    if let Some(reply_to) = reply_to {
        body["reply_to"] = serde_json::json!(reply_to);
    }

    let request = session_request(&cfg, client.post(backend_url(&cfg, "/desktop/chat")), &session_id, &connection_key)?;
    let resp = with_chat_request_id(request, request_id)?
        .json(&body)
        .send()
        .await
        .map_err(|error| {
            let code = if error.is_connect() {
                "CHAT_CONNECT_FAILED"
            } else if error.is_timeout() {
                "CHAT_RESPONSE_TIMEOUT"
            } else {
                "CHAT_REQUEST_INTERRUPTED"
            };
            code.to_string()
        })?;

    let resp = require_chat_success(resp).await?;
    resp.json::<serde_json::Value>()
        .await
        .map_err(|_| "CHAT_RESPONSE_UNREADABLE".to_string())
}

pub fn valid_chat_request_id(id: &str) -> bool {
    let mut parts = id.split('-');
    parts.next() == Some("dc")
        && parts.next().is_some_and(|ts| ts.len() == 13 && ts.bytes().all(|b| b.is_ascii_digit()))
        && parts.next().is_some_and(|key| key.len() == 32 && key.bytes().all(|b| b.is_ascii_hexdigit()))
        && parts.next().is_none()
}

pub fn with_chat_request_id(request: reqwest::RequestBuilder, id: Option<String>) -> Result<reqwest::RequestBuilder, String> {
    match id {
        Some(id) if valid_chat_request_id(&id) => Ok(request.header("X-Presence-Chat-Request", id)),
        Some(_) => Err("CHAT_NOT_EXECUTED".into()),
        None => Ok(request),
    }
}

pub async fn require_chat_success(response: reqwest::Response) -> Result<reqwest::Response, String> {
    if response.headers().get("X-Presence-Chat-Rejected").is_some_and(|value| value == "1") {
        return Err("CHAT_NOT_EXECUTED".into());
    }
    require_success(response).await
}

#[tauri::command]
pub async fn get_chat_request(session_id: String, connection_key: String, app: tauri::AppHandle, request_id: String) -> Result<serde_json::Value, String> {
    if !valid_chat_request_id(&request_id) {
        return Err("HTTP 422".into());
    }
    let cfg = load_client_config(&app);
    let path = format!("/desktop/chat/requests/{request_id}");
    let response = session_request(&cfg, http_client()?.get(backend_url(&cfg, &path)), &session_id, &connection_key)?
        .send().await.map_err(|_| "CHAT_REQUEST_INTERRUPTED".to_string())?;
    require_success(response).await?.json().await.map_err(|_| "CHAT_RESPONSE_UNREADABLE".into())
}

#[derive(serde::Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct ChatDeliveryReceipt {
    v: u8,
    channel: String,
    char_id: String,
    turn_id: String,
    request_id: String,
    expires_at: u64,
    proof: String,
}

impl ChatDeliveryReceipt {
    fn valid(&self) -> bool {
        let safe_id = |s: &str| {
            !s.is_empty() && s.len() <= 128
                && s.bytes().all(|b| b.is_ascii_alphanumeric() || b"_-:".contains(&b))
        };
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(u64::MAX);
        self.v == 1 && self.channel == "desktop" && self.expires_at > now
            && safe_id(&self.turn_id) && !self.char_id.is_empty() && self.char_id.len() <= 512
            && valid_chat_request_id(&self.request_id)
            && self.proof.len() == 64
            && self.proof.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
    }
}

async fn post_chat_delivery_receipt(
    cfg: &crate::client_config::ClientConfig,
    session_id: &str,
    connection_key: &str,
    receipt: &ChatDeliveryReceipt,
) -> Result<(), String> {
    if !receipt.valid() {
        return Err("Invalid delivery receipt".into());
    }
    let client = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|_| "Delivery receipt unavailable".to_string())?;
    let response = session_request(
        cfg, client.post(backend_url(cfg, "/v1/chat/delivery-receipts")), session_id, connection_key,
    )?
    .json(receipt)
    .send()
    .await
    .map_err(|_| "Delivery receipt unavailable".to_string())?;
    if response.status() != reqwest::StatusCode::OK {
        return Err("Delivery receipt rejected".into());
    }
    let result: serde_json::Value = response.json().await
        .map_err(|_| "Invalid delivery receipt response".to_string())?;
    if result.get("ok").and_then(serde_json::Value::as_bool) != Some(true) {
        return Err("Delivery receipt rejected".into());
    }
    Ok(())
}

#[tauri::command]
pub async fn confirm_chat_delivery_receipt(
    session_id: String, connection_key: String, app: tauri::AppHandle, receipt: ChatDeliveryReceipt,
) -> Result<(), String> {
    let cfg = load_client_config(&app);
    post_chat_delivery_receipt(&cfg, &session_id, &connection_key, &receipt).await
}

#[cfg(test)]
mod delivery_receipt_tests {
    use super::*;
    use std::io::{BufRead, BufReader, Read, Write};
    use std::net::TcpListener;

    #[tokio::test]
    async fn delivery_receipt_posts_only_bound_metadata_to_loopback() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let mut cfg = crate::client_config::ClientConfig::default();
        cfg.backend_base = format!("http://{}", listener.local_addr().unwrap());
        cfg.admin_token = "desktop-fixture-token".into();
        let key = crate::http_client::connection_key(&cfg);
        let receipt = ChatDeliveryReceipt {
            v: 1, channel: "desktop".into(), char_id: "fixture-角色".into(),
            turn_id: "canonical-turn".into(),
            request_id: "dc-1797062400000-1234567890abcdef1234567890abcdef".into(),
            expires_at: std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH).unwrap().as_secs() + 60,
            proof: "a".repeat(64),
        };

        assert!(post_chat_delivery_receipt(&cfg, "original-grant", "different-configuration", &receipt).await.is_err());
        let server = std::thread::spawn(move || {
            let (stream, _) = listener.accept().unwrap();
            stream.set_read_timeout(Some(std::time::Duration::from_secs(3))).unwrap();
            let mut io = BufReader::new(stream);
            let mut line = String::new();
            io.read_line(&mut line).unwrap();
            assert_eq!(line.trim(), "POST /v1/chat/delivery-receipts HTTP/1.1");
            let mut headers = std::collections::HashMap::new();
            loop {
                line.clear();
                io.read_line(&mut line).unwrap();
                if line == "\r\n" { break; }
                let (key, value) = line.split_once(':').unwrap();
                headers.insert(key.to_ascii_lowercase(), value.trim().to_string());
            }
            assert_eq!(headers.get("authorization").map(String::as_str), Some("Bearer desktop-fixture-token"));
            assert_eq!(headers.get("x-presence-session").map(String::as_str), Some("original-grant"));
            let mut body = vec![0; headers["content-length"].parse().unwrap()];
            io.read_exact(&mut body).unwrap();
            io.get_mut().write_all(b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 11\r\nConnection: close\r\n\r\n{\"ok\":true}").unwrap();
            serde_json::from_slice::<serde_json::Value>(&body).unwrap()
        });
        assert!(post_chat_delivery_receipt(&cfg, "original-grant", &key, &receipt).await.is_ok());
        assert_eq!(server.join().unwrap(), serde_json::to_value(&receipt).unwrap());
    }
}

// Only this closed action list is available; never a general HTTP proxy.
#[tauri::command]
pub async fn conversation_request(session_id: String, connection_key: String, app: tauri::AppHandle,
    action: String, identifier: String, body: serde_json::Value) -> Result<serde_json::Value, String> {
    if identifier.len() > 128 || !identifier.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == ':') {
        return Err("HTTP 422".into());
    }
    let (path, post) = match action.as_str() {
        "state" => ("/conversation/state".to_string(), false),
        "mutations" => (body.get("after").and_then(|value| value.as_u64()).map(|after| format!("/conversation/mutations?after={after}&limit=200")).unwrap_or_else(|| "/conversation/mutations?limit=200".to_string()), false),
        "list" => (body.get("before").and_then(|value| value.as_f64()).filter(|value| value.is_finite()).map(|before| format!("/conversation/deletions?before={before}")).unwrap_or_else(|| "/conversation/deletions".to_string()), false),
        "detail" if !identifier.is_empty() => (format!("/conversation/deletions/{identifier}"), false),
        "delete" if !identifier.is_empty() => (format!("/conversation/turns/{identifier}/delete"), true),
        "restore" if !identifier.is_empty() => (format!("/conversation/deletions/{identifier}/restore"), true),
        "repair" if !identifier.is_empty() => (format!("/conversation/deletions/{identifier}/repair"), true),
        "stop" if !identifier.is_empty() => (format!("/conversation/executions/{identifier}/stop"), true),
        "stop_request" if !identifier.is_empty() => (format!("/conversation/requests/{identifier}/stop"), true),
        _ => return Err("HTTP 422".into()),
    };
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let url = backend_url(&cfg, &path);
    let request = if post { client.post(url).json(&body) } else { client.get(url) };
    let response = session_request(&cfg, request, &session_id, &connection_key)?.send().await
        .map_err(|_| "Conversation request failed".to_string())?;
    require_success(response).await?.json().await.map_err(|_| "Conversation response unreadable".into())
}

#[tauri::command]
pub async fn load_turn_reasoning(session_id: String, connection_key: String, app: tauri::AppHandle, turn_id: String) -> Result<serde_json::Value, String> {
    if turn_id.trim().is_empty() || turn_id.chars().count() > 128 {
        return Err("HTTP 422".to_string());
    }
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let mut url = reqwest::Url::parse(&backend_url(&cfg, "/chat/turns/"))
        .map_err(|_| "Invalid backend URL".to_string())?;
    url.path_segments_mut().map_err(|_| "Invalid backend URL".to_string())?
        .pop_if_empty().push(&turn_id).push("reasoning");
    let response = session_request(&cfg, client.get(url), &session_id, &connection_key)?.send().await
        .map_err(|_| "Reasoning request failed".to_string())?;
    if !response.status().is_success() {
        // Only status crosses IPC; backend error bodies may contain private data.
        return Err(format!("HTTP {}", response.status().as_u16()));
    }
    response.json::<serde_json::Value>().await.map_err(|_| "Invalid reasoning response".to_string())
}

pub fn is_chat_artifact_id(artifact_id: &str) -> bool {
    artifact_id.len() == 32 && artifact_id.chars().all(|c| c.is_ascii_hexdigit())
}

pub fn chat_artifact_url(
    cfg: &crate::client_config::ClientConfig,
    artifact_id: &str,
    preview: bool,
) -> Result<reqwest::Url, String> {
    let mut url = reqwest::Url::parse(&backend_url(cfg, "/chat/artifacts/"))
        .map_err(|_| "Invalid backend URL".to_string())?;
    url.path_segments_mut()
        .map_err(|_| "Invalid backend URL".to_string())?
        .pop_if_empty()
        .push(artifact_id);
    if preview {
        url.path_segments_mut()
            .map_err(|_| "Invalid backend URL".to_string())?
            .push("preview");
    }
    Ok(url)
}

#[tauri::command]
pub async fn download_chat_artifact(session_id: String, connection_key: String,
    app: tauri::AppHandle,
    artifact_id: String,
    dest_path: String,
) -> Result<(), String> {
    if !is_chat_artifact_id(&artifact_id) {
        return Err("HTTP 422".to_string());
    }
    let dest = PathBuf::from(dest_path.trim());
    if dest_path.trim().is_empty()
        || dest.components().any(|c| matches!(c, Component::ParentDir))
        || dest.as_os_str().is_empty()
    {
        return Err("Invalid destination path".to_string());
    }
    let cfg = load_client_config(&app);
    let client = reqwest::Client::builder().no_proxy().redirect(reqwest::redirect::Policy::none()).timeout(std::time::Duration::from_secs(60)).build().map_err(|_| "Cannot connect")?;
    let url = chat_artifact_url(&cfg, &artifact_id, false)?;
    let response = session_request(&cfg, client.get(url), &session_id, &connection_key)?
        .send()
        .await
        .map_err(|_| "Artifact download failed".to_string())?;
    if !response.status().is_success() {
        return Err(format!("HTTP {}", response.status().as_u16()));
    }
    let bytes = bounded_artifact_bytes(response).await?;
    if let Some(parent) = dest.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|e| format!("无法创建保存目录: {e}"))?;
        }
    }
    fs::write(&dest, bytes).map_err(|e| format!("写入失败: {e}"))
}

pub(crate) const MAX_CHAT_IMAGE_BYTES: usize = 25 * 1024 * 1024;

pub async fn bounded_artifact_bytes(mut response: reqwest::Response) -> Result<Vec<u8>, String> {
    if !response.status().is_success() {
        return Err(format!("HTTP {}", response.status().as_u16()));
    }
    if response.content_length().unwrap_or(0) > MAX_CHAT_IMAGE_BYTES as u64 {
        return Err("HTTP 413".into());
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "Artifact read failed")? {
        if bytes.len() + chunk.len() > MAX_CHAT_IMAGE_BYTES { return Err("HTTP 413".into()); }
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

#[tauri::command]
pub async fn preview_chat_image(session_id: String, connection_key: String, app: tauri::AppHandle, artifact_id: String) -> Result<String, String> {
    if !is_chat_artifact_id(&artifact_id) { return Err("HTTP 422".into()); }
    let cfg = load_client_config(&app);
    let client = reqwest::Client::builder().no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .connect_timeout(std::time::Duration::from_secs(8))
        .timeout(std::time::Duration::from_secs(60)).build().map_err(|_| "Cannot connect")?;
    let response = session_request(&cfg, client.get(chat_artifact_url(&cfg, &artifact_id, true)?), &session_id, &connection_key)?
        .send().await.map_err(|_| "Image preview failed")?;
    let mime = response.headers().get(reqwest::header::CONTENT_TYPE).and_then(|v| v.to_str().ok())
        .unwrap_or("").split(';').next().unwrap_or("").trim().to_string();
    if !response.status().is_success() { return Err(format!("HTTP {}", response.status().as_u16())); }
    if !matches!(mime.as_str(), "image/png" | "image/jpeg" | "image/webp") { return Err("HTTP 415".into()); }
    let bytes = bounded_artifact_bytes(response).await?;
    Ok(format!("data:{};base64,{}", mime, base64::engine::general_purpose::STANDARD.encode(bytes)))
}

#[tauri::command]
pub async fn preview_chat_artifact(session_id: String, connection_key: String, app: tauri::AppHandle, artifact_id: String) -> Result<String, String> {
    if !is_chat_artifact_id(&artifact_id) {
        return Err("HTTP 422".to_string());
    }
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let url = chat_artifact_url(&cfg, &artifact_id, true)?;
    let response = session_request(&cfg, client.get(url), &session_id, &connection_key)?
        .send()
        .await
        .map_err(|_| "Artifact preview failed".to_string())?;
    if !response.status().is_success() {
        return Err(format!("HTTP {}", response.status().as_u16()));
    }
    response
        .text()
        .await
        .map_err(|_| "Invalid artifact preview".to_string())
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct ChatAttachment {
    pub(crate) file_path: Option<String>,
    pub(crate) filename: Option<String>,
    pub(crate) data_b64: Option<String>,
}

pub fn read_chat_attachment(item: ChatAttachment) -> Result<(String, Vec<u8>), String> {
    let filename = item.filename.or_else(|| item.file_path.as_ref().and_then(|p| Path::new(p).file_name()?.to_str().map(str::to_owned)))
        .ok_or("HTTP 422: missing filename")?;
    let filename = Path::new(&filename).file_name().and_then(|s| s.to_str())
        .ok_or("HTTP 422: invalid filename")?.to_owned();
    let suffix = Path::new(&filename).extension().and_then(|s| s.to_str()).unwrap_or("").to_lowercase();
    let max = match suffix.as_str() {
        "png" | "jpg" | "jpeg" | "gif" | "webp" => 10 * 1024 * 1024,
        "txt" | "md" | "docx" | "csv" | "tsv" | "xlsx" | "pdf" | "pptx" | "json" | "jsonl" | "yaml" | "yml" | "xml" | "log" | "py" | "js" | "ts" | "tsx" | "jsx" | "css" | "sql" | "sh" | "ps1" | "ini" | "toml" | "rst" | "html" | "htm" => 5 * 1024 * 1024,
        _ => return Err("HTTP 415: unsupported attachment".into()),
    };
    let bytes = match (item.file_path, item.data_b64) {
        (Some(path), None) => {
            if fs::metadata(&path).map_err(|_| "HTTP 422: cannot read attachment")?.len() > max {
                return Err("HTTP 413: attachment too large".into());
            }
            fs::read(path).map_err(|_| "HTTP 422: cannot read attachment")?
        },
        (None, Some(encoded)) => {
            if encoded.len() as u64 > (max + 2) / 3 * 4 { return Err("HTTP 413: attachment too large".into()); }
            base64::engine::general_purpose::STANDARD.decode(encoded).map_err(|_| "HTTP 422: invalid attachment data")?
        },
        _ => return Err("HTTP 422: invalid attachment source".into()),
    };
    if bytes.len() as u64 > max { return Err("HTTP 413: attachment too large".into()); }
    Ok((filename, bytes))
}

#[tauri::command]
pub async fn preview_chat_attachment(file_path: String) -> Result<String, String> {
    let (filename, bytes) = read_chat_attachment(ChatAttachment { file_path: Some(file_path), filename: None, data_b64: None })?;
    let suffix = Path::new(&filename).extension().and_then(|s| s.to_str()).unwrap_or("").to_lowercase();
    let mime = match suffix.as_str() { "png" => "image/png", "jpg" | "jpeg" => "image/jpeg", "gif" => "image/gif", "webp" => "image/webp", _ => return Err("HTTP 415: not an image".into()) };
    Ok(format!("data:{};base64,{}", mime, base64::engine::general_purpose::STANDARD.encode(bytes)))
}

#[tauri::command]
pub async fn upload_document(session_id: String, connection_key: String,
    app: tauri::AppHandle,
    file_path: Option<String>,
    message: String,
    attachments: Option<Vec<ChatAttachment>>,
    request_id: Option<String>,
    reply_to: Option<ReplyToPayload>,
) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let files = attachments.unwrap_or_else(|| vec![ChatAttachment { file_path, filename: None, data_b64: None }]);
    if files.is_empty() || files.len() > 10 { return Err("CHAT_NOT_EXECUTED".into()); }
    let mut form = reqwest::multipart::Form::new().text("message", message).text("channel", "desktop");
    // 引用回复彻底解法：引用走结构化 reply_to 表单字段（JSON），不再拼进 message 正文；
    // 与 send_chat 的 JSON body reply_to 同一契约形状 {text, ts, message_id}。
    if let Some(reply_to) = reply_to {
        let payload = serde_json::json!(reply_to);
        form = form.text("reply_to", payload.to_string());
    }
    for item in files {
        let (filename, bytes) = read_chat_attachment(item)?;
        form = form.part("files", reqwest::multipart::Part::bytes(bytes).file_name(filename));
    }

    // Upload ingest includes recognition and a complete chat turn.
    let client = chat_http_client()?;

    let request = session_request(&cfg, client.post(backend_url(&cfg, "/upload/ingest")), &session_id, &connection_key)?;
    let resp = with_chat_request_id(request, request_id)?
        .multipart(form)
        .send()
        .await
        .map_err(|_| "上传请求失败".to_string())?;

    let status = resp.status();
    if !status.is_success() {
        if resp.headers().get("X-Presence-Chat-Rejected").is_some_and(|value| value == "1") {
            return Err("CHAT_NOT_EXECUTED".into());
        }
        // 分类错误码,前端按 status 数字处理文案
        return Err(safe_http_error(resp).await);
    }

    resp.json::<serde_json::Value>()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn transcribe_audio(session_id: String, connection_key: String, app: tauri::AppHandle, audio_b64: String) -> Result<serde_json::Value, String> {
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(&audio_b64)
        .map_err(|_| "HTTP 422: base64 解码失败".to_string())?;

    let cfg = load_client_config(&app);
    let part = reqwest::multipart::Part::bytes(bytes)
        .file_name("recording.webm")
        .mime_str("audio/webm")
        .map_err(|e| e.to_string())?;
    let form = reqwest::multipart::Form::new()
        .part("file", part)
        .text("channel", "desktop");

    let client = llm_http_client()?;
    let resp = session_request(&cfg, client.post(backend_url(&cfg, "/transcribe")), &session_id, &connection_key)?
        .multipart(form)
        .send()
        .await
        .map_err(|_| "HTTP 0: 转写请求失败".to_string())?;

    let status = resp.status();
    if !status.is_success() {
        if status.as_u16() == 422 {
            let detail = resp.json::<serde_json::Value>().await.ok()
                .and_then(|body| body.get("detail").and_then(|value| value.as_str()).map(str::to_owned));
            if detail.as_deref().is_some_and(|value| value.contains("没有识别到语音")) {
                return Err("NO_SPEECH".to_string());
            }
            return Err(format!("HTTP 422: {}", detail.unwrap_or_else(|| "语音转写失败".to_string())));
        }
        return Err(safe_http_error(resp).await);
    }
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn get_video_call_state(session_id: String, connection_key: String, app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let resp = session_request(&cfg, http_client()?.get(backend_url(&cfg, "/video-call/state")), &session_id, &connection_key)?
        .send().await.map_err(|e| e.to_string())?;
    require_success(resp).await?.json().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn observe_video_call_frame(session_id: String, connection_key: String, app: tauri::AppHandle, frame_b64: String) -> Result<serde_json::Value, String> {
    if frame_b64.len() > 1_100_000 { return Err("HTTP 413: camera frame too large".into()); }
    let bytes = base64::engine::general_purpose::STANDARD.decode(&frame_b64)
        .map_err(|_| "HTTP 422: invalid camera frame".to_string())?;
    let part = reqwest::multipart::Part::bytes(bytes).file_name("camera.jpg")
        .mime_str("image/jpeg").map_err(|e| e.to_string())?;
    let form = reqwest::multipart::Form::new().part("file", part);
    let cfg = load_client_config(&app);
    let resp = session_request(&cfg, llm_http_client()?.post(backend_url(&cfg, "/video-call/observe")), &session_id, &connection_key)?
        .multipart(form).send().await.map_err(|_| "Camera observation request failed".to_string())?;
    require_success(resp).await?.json().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn poll_video_call_camera(session_id: String, connection_key: String, app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let resp = session_request(&cfg, http_client()?.post(backend_url(&cfg, "/video-call/camera/poll")), &session_id, &connection_key)?
        .send().await.map_err(|e| e.to_string())?;
    require_success(resp).await?.json().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn submit_video_call_camera_frame(session_id: String, connection_key: String, app: tauri::AppHandle, request_id: String, frame_b64: Option<String>) -> Result<(), String> {
    if request_id.len() > 128 || frame_b64.as_ref().is_some_and(|value| value.len() > 1_100_000) {
        return Err("HTTP 422: invalid camera request".into());
    }
    let cfg = load_client_config(&app);
    let resp = session_request(&cfg, http_client()?.post(backend_url(&cfg, "/video-call/camera/result")), &session_id, &connection_key)?
        .json(&serde_json::json!({"request_id": request_id, "frame_base64": frame_b64}))
        .send().await.map_err(|e| e.to_string())?;
    require_success(resp).await?;
    Ok(())
}

#[tauri::command]
pub async fn close_video_call_camera(session_id: String, connection_key: String, app: tauri::AppHandle) -> Result<(), String> {
    let cfg = load_client_config(&app);
    let resp = session_request(&cfg, http_client()?.post(backend_url(&cfg, "/video-call/close")), &session_id, &connection_key)?
        .send().await.map_err(|e| e.to_string())?;
    require_success(resp).await?;
    Ok(())
}

#[tauri::command]
pub async fn respond_video_call_invite(session_id: String, connection_key: String, app: tauri::AppHandle, invite_id: String, status: String) -> Result<(), String> {
    if invite_id.len() > 128 || !matches!(status.as_str(), "accepted" | "declined") {
        return Err("HTTP 422: invalid video call decision".into());
    }
    let cfg = load_client_config(&app);
    let resp = session_request(&cfg, http_client()?.post(backend_url(&cfg, "/video-call/invite/respond")), &session_id, &connection_key)?
        .json(&serde_json::json!({"invite_id": invite_id, "status": status}))
        .send().await.map_err(|e| e.to_string())?;
    require_success(resp).await?;
    Ok(())
}

#[tauri::command]
pub async fn hangup_video_call_invite(session_id: String, connection_key: String, app: tauri::AppHandle, invite_id: String) -> Result<(), String> {
    if invite_id.len() > 128 { return Err("HTTP 422: invalid video call id".into()); }
    let cfg = load_client_config(&app);
    let resp = session_request(&cfg, http_client()?.post(backend_url(&cfg, "/video-call/invite/hangup")), &session_id, &connection_key)?
        .json(&serde_json::json!({"invite_id": invite_id, "status": "owner_hung_up"}))
        .send().await.map_err(|e| e.to_string())?;
    require_success(resp).await?;
    Ok(())
}
