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
        .as_millis();
    let filename = format!("{}_{}.png", role, ts);
    let path = dir.join(&filename);
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(&image_b64)
        .map_err(|e| e.to_string())?;
    fs::write(&path, &bytes).map_err(|e| e.to_string())?;
    if role != "private_cover" {
        if let Err(error) = cleanup_old_generated_avatars(&dir, &role, &path) {
            eprintln!("[avatar] 无法扫描同用途旧头像: {error}");
        }
    }
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
pub async fn load_avatar(path: String) -> Result<String, String> {
    let bytes = fs::read(&path).map_err(|e| e.to_string())?;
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
    let json_path = dir.join("avatars.json");
    fs::write(&json_path, &json).map_err(|e| e.to_string())?;
    // Keep the previous cover intact until the new metadata is committed.
    if let Ok(value) = serde_json::from_str::<serde_json::Value>(&json) {
        if let Some(path) = value["private_cover"]["path"].as_str() {
            let keep = Path::new(path);
            let images = avatar_dir(&app)?;
            if keep.parent() == Some(images.as_path()) && keep.file_name().and_then(|name| name.to_str()).is_some_and(|name| is_generated_avatar_for_role(name, "private_cover")) {
                let _ = cleanup_old_generated_avatars(&images, "private_cover", keep);
            }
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
