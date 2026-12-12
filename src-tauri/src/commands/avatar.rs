//! Avatar storage and character-avatar commands (split from commands/chat.rs, Phase 1).
use crate::*;

#[tauri::command]
pub async fn save_avatar(app: tauri::AppHandle, role: String, image_b64: String) -> Result<String, String> {
    if !is_known_avatar_role(&role) {
        return Err("不支持的头像用途".to_string());
    }
    let dir = avatar_dir(&app)?;
    let ts = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_nanos();
    let filename = format!("{}_{}.png", role, ts);
    let path = dir.join(&filename);
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(&image_b64)
        .map_err(|e| e.to_string())?;
    use std::io::Write;
    let mut output = fs::File::create_new(&path).map_err(|e| e.to_string())?;
    output.write_all(&bytes).map_err(|e| e.to_string())?;
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn load_avatar(app: tauri::AppHandle, path: String) -> Result<String, String> {
    let dir = avatar_dir(&app)?.canonicalize().map_err(|e| e.to_string())?;
    let file = Path::new(&path).canonicalize().map_err(|e| e.to_string())?;
    if file.parent() != Some(dir.as_path()) || !file.extension().is_some_and(|e| e.eq_ignore_ascii_case("png")) {
        return Err("无效的头像路径".into());
    }
    let bytes = fs::read(file).map_err(|e| e.to_string())?;
    let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
    Ok(format!("data:image/png;base64,{}", b64))
}

#[tauri::command]
pub async fn read_avatars_json(app: tauri::AppHandle) -> Result<String, String> {
    let json_path = app.path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("avatars.json");
    if !json_path.exists() {
        return Ok("{}".to_string());
    }
    fs::read_to_string(&json_path).map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn write_avatars_json(app: tauri::AppHandle, json: String) -> Result<(), String> {
    let dir = app.path()
        .app_data_dir()
        .map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    publish_metadata(&dir, &json)
}

pub(crate) fn publish_metadata(dir: &Path, json: &str) -> Result<(), String> {
    use std::io::Write;
    let value: serde_json::Value = serde_json::from_str(json).map_err(|e| e.to_string())?;
    let obj = value.as_object().ok_or_else(|| "Invalid avatar metadata".to_string())?;
    let path = dir.join("avatars.json");
    let images = dir.join("avatars");
    let previous = fs::read(&path).ok().and_then(|b| serde_json::from_slice::<serde_json::Value>(&b).ok());
    let mut pending = tempfile::NamedTempFile::new_in(dir).map_err(|e| e.to_string())?;
    pending.write_all(json.as_bytes()).map_err(|e| e.to_string())?;
    pending.as_file().sync_all().map_err(|e| e.to_string())?;
    pending.persist(&path).map_err(|e| e.error.to_string())?;

    // Only retire previously referenced generated images, after metadata is durable.
    // A second save may have staged an image in the same directory in the meantime.
    if let Some(old) = previous.as_ref().and_then(|v| v.as_object()) {
        for (role, entry) in old {
            if !is_known_avatar_role(role) || !obj.contains_key(role) { continue; }
            let Some(old_path) = entry["path"].as_str() else { continue };
            let old_file = Path::new(old_path);
            if old_file.parent() != Some(images.as_path())
                || !old_file.file_name().and_then(|n| n.to_str()).is_some_and(|n| is_generated_avatar_for_role(n, role))
                || obj.values().any(|v| v["path"].as_str() == Some(old_path)) { continue; }
            let _ = fs::remove_file(old_file);
        }
    }
    Ok(())
}

#[tauri::command]
pub fn write_text_file(path: String, contents: String) -> Result<(), String> {
    std::fs::write(&path, contents).map_err(|e| format!("写入失败 {path}: {e}"))
}

#[tauri::command]
pub async fn get_character_avatar(app: tauri::AppHandle, char_id: String) -> Result<Option<String>, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let url = backend_url(&cfg, &format!("/settings/character-avatar/{}", char_id));
    let resp = client
        .get(&url)
        .bearer_auth(&cfg.admin_token)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if resp.status().as_u16() == 404 {
        return Ok(None);
    }
    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status().as_u16()));
    }
    let content_type = resp
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("image/png")
        .split(';')
        .next()
        .unwrap_or("image/png")
        .trim()
        .to_string();
    let bytes = resp.bytes().await.map_err(|e| e.to_string())?;
    let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
    Ok(Some(format!("data:{};base64,{}", content_type, b64)))
}

#[tauri::command]
pub async fn upload_character_avatar(
    app: tauri::AppHandle,
    char_id: String,
    data: Vec<u8>,
    content_type: String,
) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;

    let part = reqwest::multipart::Part::bytes(data)
        .mime_str(&content_type)
        .map_err(|e| format!("invalid content-type: {}", e))?
        .file_name("avatar");

    let form = reqwest::multipart::Form::new().part("file", part);

    let url = backend_url(&cfg, &format!("/settings/characters/{}/avatar", char_id));
    let resp = client
        .post(&url)
        .bearer_auth(&cfg.admin_token)
        .multipart(form)
        .send()
        .await
        .map_err(|e| e.to_string())?;

    let status = resp.status();
    if !status.is_success() {
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("HTTP {} — {}", status.as_u16(), body));
    }
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn delete_character_avatar(
    app: tauri::AppHandle,
    char_id: String,
) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let url = backend_url(&cfg, &format!("/settings/characters/{}/avatar", char_id));
    let resp = client
        .delete(&url)
        .bearer_auth(&cfg.admin_token)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = resp.status();
    if !status.is_success() {
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("HTTP {} — {}", status.as_u16(), body));
    }
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}
