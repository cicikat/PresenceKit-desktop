//! Activity commands: reading / gomoku / chess / dream-seed.
//! The thin #[tauri::command] wrappers stay in lib.rs because the backend
//! repo scans lib.rs for `async fn activity_*` (cross-repo contract).
use crate::*;

pub async fn activity_get(app: &tauri::AppHandle, path: &str) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(app);
    let client = http_client()?;
    let resp = client
        .get(backend_url(&cfg, path))
        .bearer_auth(&cfg.admin_token)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = resp.status();
    if !status.is_success() {
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("HTTP {}: {}", status.as_u16(), body));
    }
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

pub async fn activity_post(app: &tauri::AppHandle, path: &str, body: serde_json::Value) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(app);
    let client = http_client()?;
    let resp = client
        .post(backend_url(&cfg, path))
        .bearer_auth(&cfg.admin_token)
        .json(&body)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = resp.status();
    if !status.is_success() {
        let body = resp.text().await.unwrap_or_default();
        return Err(format!("HTTP {}: {}", status.as_u16(), body));
    }
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

/// Activity chat, comments, and close summaries can invoke the backend LLM.
/// Keep their longer timeout separate from ordinary state and move requests.
pub async fn activity_llm_post(
    app: &tauri::AppHandle,
    path: &str,
    body: serde_json::Value,
) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(app);
    let client = llm_http_client()?;
    let resp = authorized_request(&cfg, client.post(backend_url(&cfg, path)))
        .json(&body)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(safe_http_error(resp).await);
    }
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[derive(serde::Deserialize)]
pub(crate) struct ActivitySessionPayload {
    session_id: String,
    uid: Option<String>,
}

#[derive(serde::Deserialize, Debug)]
pub(crate) struct GomokuMovePayload {
    session_id: String,
    x: i64,
    y: i64,
}

#[derive(serde::Deserialize, Debug)]
pub(crate) struct GomokuChatPayload {
    session_id: String,
    message: String,
    request_id: Option<String>,
    uid: Option<String>,
}

#[derive(serde::Deserialize, Debug)]
pub(crate) struct DreamSeedChatPayload {
    session_id: String,
    message: String,
}

#[derive(serde::Deserialize)]
pub(crate) struct ChessMovePayload {
    session_id: String,
    uci: String,
}

#[derive(serde::Deserialize)]
pub(crate) struct ReadingPagePayload {
    session_id: String,
    page: i64,
    uid: Option<String>,
}

#[derive(serde::Deserialize)]
pub(crate) struct ReadingTurnPagePayload {
    session_id: String,
    direction: String,
    uid: Option<String>,
}

#[tauri::command]
pub async fn activity_reading_start(app: tauri::AppHandle, file_path: String) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);

    let bytes = std::fs::read(&file_path).map_err(|e| format!("读文件失败: {}", e))?;

    let filename = std::path::Path::new(&file_path)
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or_else(|| "无法解析文件名".to_string())?
        .to_string();

    let part = reqwest::multipart::Part::bytes(bytes)
        .file_name(filename);
    let form = reqwest::multipart::Form::new()
        .part("file", part)
        .text("start_page", "1");

    let client = llm_http_client()?;
    let resp = authorized_request(&cfg, client.post(backend_url(&cfg, "/activity/reading/start")))
        .multipart(form)
        .send()
        .await
        .map_err(|_| "上传请求失败".to_string())?;

    let status = resp.status();
    if !status.is_success() {
        return Err(safe_http_error(resp).await);
    }

    resp.json::<serde_json::Value>()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn activity_reading_state(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    activity_get(&app, "/activity/reading/state").await
}

#[tauri::command]
pub async fn activity_reading_page(app: tauri::AppHandle, payload: ReadingPagePayload) -> Result<serde_json::Value, String> {
    let path = format!(
        "/activity/reading/page?session_id={}&page={}&uid={}",
        payload.session_id,
        payload.page,
        payload.uid.unwrap_or_default()
    );
    activity_get(&app, &path).await
}

#[tauri::command]
pub async fn activity_reading_turn_page(app: tauri::AppHandle, payload: ReadingTurnPagePayload) -> Result<serde_json::Value, String> {
    activity_post(
        &app,
        "/activity/reading/turn_page",
        serde_json::json!({
            "session_id": payload.session_id,
            "direction": payload.direction,
            "uid": payload.uid.unwrap_or_default(),
        }),
    )
    .await
}

#[tauri::command]
pub async fn activity_reading_close(app: tauri::AppHandle, payload: ActivitySessionPayload) -> Result<serde_json::Value, String> {
    activity_llm_post(
        &app,
        "/activity/reading/close",
        serde_json::json!({ "session_id": payload.session_id, "uid": payload.uid.unwrap_or_default() }),
    )
    .await
}

#[tauri::command]
pub async fn activity_gomoku_start(app: tauri::AppHandle, opponent: Option<String>, ai_style: Option<String>, ai_response_mode: Option<String>) -> Result<serde_json::Value, String> {
    println!("[activity] rust command activity_gomoku_start opponent={:?} ai_style={:?} ai_response_mode={:?}", opponent, ai_style, ai_response_mode);
    let actual_opponent = opponent.as_deref().unwrap_or("human");
    let mut body = serde_json::json!({"opponent": actual_opponent});
    if let Some(style) = &ai_style {
        body["ai_style"] = serde_json::json!(style);
    }
    if let Some(mode) = &ai_response_mode {
        body["ai_response_mode"] = serde_json::json!(mode);
    }
    println!("[activity] POST /activity/gomoku/start body={}", body);
    activity_post(&app, "/activity/gomoku/start", body).await
}

#[tauri::command]
pub async fn activity_gomoku_state(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    activity_get(&app, "/activity/gomoku/state").await
}

#[tauri::command]
pub async fn activity_gomoku_move(app: tauri::AppHandle, payload: GomokuMovePayload) -> Result<serde_json::Value, String> {
    println!("[activity] rust command activity_gomoku_move {:?}", payload);
    activity_post(&app, "/activity/gomoku/move", serde_json::json!({ "session_id": payload.session_id, "x": payload.x, "y": payload.y })).await
}

#[tauri::command]
pub async fn activity_gomoku_close(app: tauri::AppHandle, payload: ActivitySessionPayload) -> Result<serde_json::Value, String> {
    activity_llm_post(
        &app,
        "/activity/gomoku/close",
        serde_json::json!({ "session_id": payload.session_id, "uid": payload.uid.unwrap_or_default() }),
    )
    .await
}

#[tauri::command]
pub async fn activity_gomoku_chat(app: tauri::AppHandle, payload: GomokuChatPayload) -> Result<serde_json::Value, String> {
    activity_llm_post(
        &app,
        "/activity/gomoku/chat",
        serde_json::json!({ "session_id": payload.session_id, "message": payload.message, "request_id": payload.request_id.unwrap_or_default(), "uid": payload.uid.unwrap_or_default() }),
    )
    .await
}

#[tauri::command]
pub async fn activity_gomoku_ai_move(app: tauri::AppHandle, payload: ActivitySessionPayload) -> Result<serde_json::Value, String> {
    activity_post(&app, "/activity/gomoku/ai_move", serde_json::json!({ "session_id": payload.session_id })).await
}

#[tauri::command]
pub async fn activity_gomoku_comment(app: tauri::AppHandle, payload: ActivitySessionPayload) -> Result<serde_json::Value, String> {
    activity_llm_post(
        &app,
        "/activity/gomoku/comment",
        serde_json::json!({ "session_id": payload.session_id, "uid": payload.uid.unwrap_or_default() }),
    )
    .await
}

#[tauri::command]
pub async fn activity_chess_start(
    app: tauri::AppHandle,
    opponent: Option<String>,
    ai_style: Option<String>,
) -> Result<serde_json::Value, String> {
    let actual_opponent = opponent.as_deref().unwrap_or("human");
    let body = if let Some(style) = &ai_style {
        serde_json::json!({"opponent": actual_opponent, "ai_style": style})
    } else {
        serde_json::json!({"opponent": actual_opponent})
    };
    activity_post(&app, "/activity/chess/start", body).await
}

#[tauri::command]
pub async fn activity_chess_state(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    activity_get(&app, "/activity/chess/state").await
}

#[tauri::command]
pub async fn activity_chess_move(app: tauri::AppHandle, payload: ChessMovePayload) -> Result<serde_json::Value, String> {
    // backend MoveRequest uses "move" not "uci"
    activity_post(&app, "/activity/chess/move", serde_json::json!({ "session_id": payload.session_id, "move": payload.uci })).await
}

#[tauri::command]
pub async fn activity_chess_legal_moves(app: tauri::AppHandle, payload: ActivitySessionPayload) -> Result<serde_json::Value, String> {
    let path = format!("/activity/chess/legal_moves?session_id={}", payload.session_id);
    activity_get(&app, &path).await
}

#[tauri::command]
pub async fn activity_chess_close(app: tauri::AppHandle, payload: ActivitySessionPayload) -> Result<serde_json::Value, String> {
    activity_llm_post(
        &app,
        "/activity/chess/close",
        serde_json::json!({ "session_id": payload.session_id, "uid": payload.uid.unwrap_or_default() }),
    )
    .await
}

#[tauri::command]
pub async fn activity_chess_chat(app: tauri::AppHandle, payload: GomokuChatPayload) -> Result<serde_json::Value, String> {
    activity_llm_post(
        &app,
        "/activity/chess/chat",
        serde_json::json!({ "session_id": payload.session_id, "message": payload.message, "request_id": payload.request_id.unwrap_or_default(), "uid": payload.uid.unwrap_or_default() }),
    )
    .await
}

#[tauri::command]
pub async fn activity_chess_ai_move(app: tauri::AppHandle, payload: ActivitySessionPayload) -> Result<serde_json::Value, String> {
    activity_post(&app, "/activity/chess/ai_move", serde_json::json!({ "session_id": payload.session_id })).await
}

#[tauri::command]
pub async fn activity_chess_comment(app: tauri::AppHandle, payload: ActivitySessionPayload) -> Result<serde_json::Value, String> {
    activity_llm_post(
        &app,
        "/activity/chess/comment",
        serde_json::json!({ "session_id": payload.session_id, "uid": payload.uid.unwrap_or_default() }),
    )
    .await
}

#[tauri::command]
pub async fn activity_reading_chat(app: tauri::AppHandle, payload: GomokuChatPayload) -> Result<serde_json::Value, String> {
    activity_llm_post(
        &app,
        "/activity/reading/chat",
        serde_json::json!({ "session_id": payload.session_id, "message": payload.message, "request_id": payload.request_id.unwrap_or_default(), "uid": payload.uid.unwrap_or_default() }),
    )
    .await
}

#[tauri::command]
pub async fn activity_reading_library(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    activity_get(&app, "/activity/reading/library").await
}

#[tauri::command]
pub async fn activity_reading_add_book(app: tauri::AppHandle, file_path: String) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);

    let bytes = std::fs::read(&file_path).map_err(|e| format!("读文件失败: {}", e))?;

    let filename = std::path::Path::new(&file_path)
        .file_name()
        .and_then(|s| s.to_str())
        .ok_or_else(|| "无法解析文件名".to_string())?
        .to_string();

    let part = reqwest::multipart::Part::bytes(bytes).file_name(filename);
    let form = reqwest::multipart::Form::new().part("file", part);

    let client = http_client()?;
    let resp = authorized_request(&cfg, client.post(backend_url(&cfg, "/activity/reading/library/add")))
        .multipart(form)
        .send()
        .await
        .map_err(|_| "上传请求失败".to_string())?;

    let status = resp.status();
    if !status.is_success() {
        return Err(safe_http_error(resp).await);
    }

    resp.json::<serde_json::Value>()
        .await
        .map_err(|e| e.to_string())
}

#[derive(serde::Deserialize)]
pub(crate) struct ReadingStartFromLibraryPayload {
    book_id: String,
    start_page: Option<i64>,
}

#[tauri::command]
pub async fn activity_reading_start_from_library(app: tauri::AppHandle, payload: ReadingStartFromLibraryPayload) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let body = serde_json::json!({
        "book_id": payload.book_id,
        "start_page": payload.start_page.unwrap_or(1),
    });
    let client = llm_http_client()?;
    let resp = client
        .post(backend_url(&cfg, "/activity/reading/start_from_library"))
        .bearer_auth(&cfg.admin_token)
        .json(&body)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = resp.status();
    if !status.is_success() {
        let body_text = resp.text().await.unwrap_or_default();
        return Err(format!("HTTP {}: {}", status.as_u16(), body_text));
    }
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[derive(serde::Deserialize)]
pub(crate) struct ReadingDeleteBookPayload {
    book_id: String,
    with_insights: Option<bool>,
}

#[tauri::command]
pub async fn activity_reading_delete_book(app: tauri::AppHandle, payload: ReadingDeleteBookPayload) -> Result<serde_json::Value, String> {
    let body = serde_json::json!({
        "book_id": payload.book_id,
        "with_insights": payload.with_insights.unwrap_or(false),
    });
    activity_post(&app, "/activity/reading/library/delete", body).await
}

#[derive(serde::Deserialize)]
pub(crate) struct ReadingRenameBookPayload {
    book_id: String,
    title: String,
}

#[tauri::command]
pub async fn activity_reading_rename_book(app: tauri::AppHandle, payload: ReadingRenameBookPayload) -> Result<serde_json::Value, String> {
    let body = serde_json::json!({
        "book_id": payload.book_id,
        "title": payload.title,
    });
    activity_post(&app, "/activity/reading/library/rename", body).await
}

#[derive(serde::Deserialize)]
pub(crate) struct ReadingCategorizeBookPayload {
    book_id: String,
    category: String,
}

#[tauri::command]
pub async fn activity_reading_categorize_book(app: tauri::AppHandle, payload: ReadingCategorizeBookPayload) -> Result<serde_json::Value, String> {
    let body = serde_json::json!({
        "book_id": payload.book_id,
        "category": payload.category,
    });
    activity_post(&app, "/activity/reading/library/categorize", body).await
}

#[tauri::command]
pub async fn activity_dream_seed_start(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    activity_post(&app, "/activity/dream_seed/start", serde_json::json!({})).await
}

#[tauri::command]
pub async fn activity_dream_seed_state(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    activity_get(&app, "/activity/dream_seed/state").await
}

#[tauri::command]
pub async fn activity_dream_seed_chat(app: tauri::AppHandle, payload: DreamSeedChatPayload) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = llm_http_client()?;
    let resp = authorized_request(&cfg, client.post(backend_url(&cfg, "/activity/dream_seed/chat")))
        .json(&serde_json::json!({ "session_id": payload.session_id, "message": payload.message }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn activity_dream_seed_close(app: tauri::AppHandle, payload: ActivitySessionPayload) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = llm_http_client()?;
    let resp = authorized_request(&cfg, client.post(backend_url(&cfg, "/activity/dream_seed/close")))
        .json(&serde_json::json!({ "session_id": payload.session_id }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}
