// NOTE(endpoint-literals): 本文件中的后端路径（/desktop/chat、/desktop/wake、/desktop/activate、
// /memory/…、/garden/state、/diary/…、/chat-log/…、/mood/state、/activity/current、
// /sensor/realtime、/upload/ingest、/transcribe、/dream/state|enter|chat|exit|settings、
// /settings/prompt-assets、/debug/user-hidden-state、/hardware/devices|connect、
// /growth/…、/perception/visual-trace、/spend/…、/group/{id}/arbiter-trace|relations、
// /memory/digest/{uid}、/debug/recall、
// /activity/reading/…(5)、/activity/gomoku/…(5)、/activity/chess/…(5)、
// /group/list|create|{id}|{id}/send|{id}/history|{id}/settings|{id}/roster(7)、
// /system/meta-mode、/lorebook(4)、/jailbreak-entries(4)、/settings/tool-loop、
// /settings/thinking、/dream/archive(2)、/chat/artifacts/{id}、/chat/artifacts/{id}/preview，
// 共 58 个不同路径）均为字面量硬编码。
// publisher.rs 另有 /sensor/realtime。后端路由变更时需手动同步这两个文件。
mod actions;
mod computer_use;
mod device_file_agent;
mod admin_bridge;
mod client_config;
mod diary_sync;
mod design_satellite;
mod ui_prefs;
mod ws_bridge;
mod window_lifecycle;
mod live2d_backgrounds;
pub mod sensor;

use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::{atomic::AtomicBool, Arc, Mutex};
use base64::Engine;
use crate::client_config::{backend_url, load_client_config};
use crate::sensor::runner::{spawn_sensor_runner, SensorRunnerConfig, SensorRunnerHandle};
use crate::sensor::visual::{spawn_visual_runner, VisualPerceptionConfig, VisualRunnerConfig, VisualRunnerHandle, VisualRuntime};
use tauri::{Emitter, Manager};

struct VoiceHotkeyState {
    running: AtomicBool,
}

struct VisualRunnerState {
    runtime: Arc<VisualRuntime>,
    handle: Mutex<Option<VisualRunnerHandle>>,
}

impl Default for VisualRunnerState {
    fn default() -> Self {
        Self {
            runtime: Arc::new(VisualRuntime::new(&VisualPerceptionConfig::default())),
            handle: Mutex::new(None),
        }
    }
}

#[tauri::command]
fn get_visual_perception_settings(
    state: tauri::State<'_, VisualRunnerState>,
) -> crate::sensor::visual::VisualPerceptionSettings {
    state.runtime.settings()
}

#[tauri::command]
fn update_visual_perception_settings(
    app: tauri::AppHandle,
    state: tauri::State<'_, VisualRunnerState>,
    enabled: bool,
    sample_interval_seconds: u64,
    on_demand_enabled: Option<bool>,
) -> Result<crate::sensor::visual::VisualPerceptionSettings, String> {
    let mut next = VisualPerceptionConfig::validated(enabled, sample_interval_seconds)?;
    next.on_demand_enabled = on_demand_enabled.unwrap_or_else(|| state.runtime.config().on_demand_enabled);
    crate::client_config::save_visual_perception_config(&app, &next)?;
    state.runtime.apply(&next);
    Ok(state.runtime.settings())
}

fn http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .no_proxy()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|_| "无法创建后端连接".to_string())
}

// LLM-backed endpoints (chat, wake, dream chat/enter/exit) may wait >10s for inference.
fn llm_http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .no_proxy()
        .timeout(std::time::Duration::from_secs(120))
        .build()
        .map_err(|_| "无法创建后端连接".to_string())
}

// Owner turns include OCR and multiple tool calls. Bound connection setup separately
// from the complete turn; ordinary polling and other LLM endpoints keep their budgets.
fn chat_http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .no_proxy()
        .connect_timeout(std::time::Duration::from_secs(15))
        .timeout(std::time::Duration::from_secs(600))
        .build()
        .map_err(|_| "无法创建后端连接".to_string())
}

fn authorized_request(
    cfg: &crate::client_config::ClientConfig,
    request: reqwest::RequestBuilder,
) -> reqwest::RequestBuilder {
    request.bearer_auth(&cfg.admin_token)
}

// Connection identity is opaque outside Rust; credentials never enter a grant.
#[tauri::command]
fn reality_connection_key(app: tauri::AppHandle) -> String {
    connection_key(&load_client_config(&app))
}

fn connection_key(cfg: &crate::client_config::ClientConfig) -> String {
    use std::hash::{Hash, Hasher};
    let mut hash = std::collections::hash_map::DefaultHasher::new();
    (&cfg.backend_base, &cfg.admin_token).hash(&mut hash);
    format!("{:016x}", hash.finish())
}

fn session_request(cfg: &crate::client_config::ClientConfig, request: reqwest::RequestBuilder,
    session_id: &str, key: &str) -> Result<reqwest::RequestBuilder, String> {
    if session_id.is_empty() || connection_key(cfg) != key {
        return Err("CHAT_NOT_EXECUTED".into());
    }
    Ok(authorized_request(cfg, request).header("X-Presence-Session", session_id))
}

#[tauri::command]
async fn open_reality_session(app: tauri::AppHandle, char_id: String) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let discovery = authorized_request(&cfg, client.get(backend_url(&cfg, "/auth/whoami")))
        .send().await.map_err(|_| "CHAT_CONNECT_FAILED")?;
    let discovery: serde_json::Value = require_success(discovery).await?.json().await.map_err(|_| "CHAT_RESPONSE_UNREADABLE")?;
    if discovery["capabilities"]["session_scope"] != "v1" { return Err("session_scope_unsupported".into()); }
    let response = authorized_request(&cfg, client.post(backend_url(&cfg, "/v1/sessions")))
        .json(&serde_json::json!({"char_id": char_id, "domain": "reality"}))
        .send().await.map_err(|_| "CHAT_CONNECT_FAILED")?;
    let mut grant: serde_json::Value = require_success(response).await?.json().await.map_err(|_| "CHAT_RESPONSE_UNREADABLE")?;
    grant["connection_key"] = serde_json::json!(connection_key(&cfg));
    Ok(grant)
}

// 401 = token 无效；403 = token 有效但 scope 不足（后端语义，见 docs/security.md）。
// 403 的 detail 里含所需 scope，可以展示给用户；401/403 文案均不得包含 token 值。
// 401 的 detail 现为结构化 {"message":..., "hint":...}（后端 Brief 93 §6），hint 指引去管理
// 面板「打开密钥本」取 token；旧后端仍可能只回纯字符串或缺失该字段，此时落回本地兜底文案
// （cc-tasks/34 §2）。429 响应可能带 Retry-After 头，前端指数退避优先遵守它（cc-tasks/35 §2）。
fn safe_http_error_message(
    status: reqwest::StatusCode,
    scope_detail: Option<&str>,
    unauthorized_hint: Option<&str>,
    retry_after_secs: Option<u64>,
) -> String {
    match status.as_u16() {
        401 => match unauthorized_hint {
            Some(hint) => format!("HTTP 401: {hint}"),
            None => "HTTP 401: 认证失败，请检查本地 token 配置".to_string(),
        },
        403 => format!(
            "HTTP 403: token 权限不足（缺少 scope，检查该 token 的 profile 是否为 desktop）：{}",
            scope_detail.unwrap_or("未知")
        ),
        429 => {
            let base = "HTTP 429: 认证失败次数过多，来源 IP 已被临时限制，稍后重试".to_string();
            match retry_after_secs {
                Some(secs) => format!("{base}|retry_after={secs}"),
                None => base,
            }
        }
        other => format!("HTTP {other}"),
    }
}

async fn safe_http_error(response: reqwest::Response) -> String {
    let status = response.status();
    let retry_after_secs = response
        .headers()
        .get(reqwest::header::RETRY_AFTER)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse::<u64>().ok());

    let mut scope_detail: Option<String> = None;
    let mut unauthorized_hint: Option<String> = None;
    if status.as_u16() == 404 {
        if let Ok(body) = response.json::<serde_json::Value>().await {
            if let Some(code @ ("session_not_found" | "character_unavailable")) = body["detail"].as_str() {
                return format!("HTTP 404: {code}");
            }
        }
    } else if status.as_u16() == 409 || status.as_u16() == 422 {
        if let Ok(body) = response.json::<serde_json::Value>().await {
            if let Some(detail) = body.get("detail") {
                if let Some(message) = detail.as_str() {
                    return format!("HTTP {}: {}", status.as_u16(), message);
                }
                let code = detail.get("code").and_then(|v| v.as_str());
                let message = detail.get("message").and_then(|v| v.as_str());
                let retryable = detail.get("retryable").and_then(|v| v.as_bool());
                if let (Some(code), Some(message), Some(retryable)) = (code, message, retryable) {
                    return format!("HTTP {}|code={}|retryable={}|message={}", status.as_u16(), code, retryable, message);
                }
            }
        }
    } else if status.as_u16() == 401 || status.as_u16() == 403 {
        if let Ok(body) = response.json::<serde_json::Value>().await {
            if let Some(detail) = body.get("detail") {
                if let Some(s) = detail.as_str() {
                    scope_detail = Some(s.to_string());
                } else {
                    unauthorized_hint = detail
                        .get("hint")
                        .and_then(|h| h.as_str())
                        .map(|s| s.to_string());
                }
            }
        }
    }
    safe_http_error_message(
        status,
        scope_detail.as_deref(),
        unauthorized_hint.as_deref(),
        retry_after_secs,
    )
}

async fn require_success(response: reqwest::Response) -> Result<reqwest::Response, String> {
    if response.status().is_success() {
        Ok(response)
    } else {
        Err(safe_http_error(response).await)
    }
}

fn avatar_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app.path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("avatars");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

fn is_known_avatar_role(role: &str) -> bool {
    matches!(
        role,
        "her" | "you" | "dream_background_day" | "dream_background_night" | "chat_background"
    )
}

fn is_generated_avatar_for_role(file_name: &str, role: &str) -> bool {
    let Some(timestamp) = file_name
        .strip_prefix(role)
        .and_then(|value| value.strip_prefix('_'))
        .and_then(|value| value.strip_suffix(".png"))
    else {
        return false;
    };
    !timestamp.is_empty() && timestamp.bytes().all(|byte| byte.is_ascii_digit())
}

fn cleanup_old_generated_avatars(dir: &Path, role: &str, keep_path: &Path) -> Result<(), String> {
    for entry in fs::read_dir(dir).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path();
        if path == keep_path || !path.is_file() {
            continue;
        }
        let Some(file_name) = path.file_name().and_then(|value| value.to_str()) else {
            continue;
        };
        if is_generated_avatar_for_role(file_name, role) {
            if let Err(error) = fs::remove_file(&path) {
                eprintln!(
                    "[avatar] 无法清理同用途旧头像 {}: {error}",
                    path.display()
                );
            }
        }
    }
    Ok(())
}

fn dream_fonts_dev_dir() -> Result<PathBuf, String> {
    Ok(PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .ok_or_else(|| "无法定位项目根目录".to_string())?
        .join("public")
        .join("fonts"))
}

fn dream_fonts_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let mut checked = Vec::new();

    match app.path().resource_dir() {
        Ok(resource_dir) => {
            let font_dir = resource_dir.join("fonts");
            if font_dir.is_dir() {
                return Ok(font_dir);
            }
            checked.push(font_dir);
        }
        Err(error) => {
            eprintln!("[dream_fonts] 无法定位运行期资源目录: {error}");
        }
    }

    if cfg!(debug_assertions) {
        let dev_dir = dream_fonts_dev_dir()?;
        if dev_dir.is_dir() {
            eprintln!(
                "[dream_fonts] 运行期字体资源不可用，使用开发环境 fallback: {}",
                dev_dir.display()
            );
            return Ok(dev_dir);
        }
        checked.push(dev_dir);
    }

    let checked_paths = checked
        .iter()
        .map(|path| path.display().to_string())
        .collect::<Vec<_>>()
        .join(", ");
    let message = format!("无法定位 Dream 字体目录，已检查: {checked_paths}");
    eprintln!("[dream_fonts] {message}");
    Err(message)
}

fn list_dream_fonts_in_dir(font_dir: &Path) -> Result<serde_json::Value, String> {
    let mut fonts = Vec::new();
    for entry in fs::read_dir(font_dir)
        .map_err(|e| format!("无法读取 Dream 字体目录 {}: {e}", font_dir.display()))?
    {
        let entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let Some(extension) = path.extension().and_then(|v| v.to_str()) else {
            continue;
        };
        if !matches!(extension.to_ascii_lowercase().as_str(), "ttf" | "otf" | "woff" | "woff2") {
            continue;
        }
        let Some(file_name) = path.file_name().and_then(|v| v.to_str()) else {
            continue;
        };
        let label = path.file_stem()
            .and_then(|v| v.to_str())
            .unwrap_or(file_name);
        fonts.push(serde_json::json!({
            "fileName": file_name,
            "label": label,
            "url": format!("/fonts/{}", file_name),
        }));
    }
    fonts.sort_by(|a, b| {
        a["fileName"].as_str().unwrap_or_default()
            .cmp(b["fileName"].as_str().unwrap_or_default())
    });
    Ok(serde_json::Value::Array(fonts))
}

#[tauri::command]
fn list_dream_fonts(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let font_dir = dream_fonts_dir(&app)?;
    list_dream_fonts_in_dir(&font_dir)
}

#[allow(dead_code)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ModBuildMode {
    Debug,
    Release,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ModResourceKind {
    Themes,
    Layouts,
    DesignMods,
}

impl ModResourceKind {
    fn directory_name(self) -> &'static str {
        match self {
            Self::Themes => "themes",
            Self::Layouts => "layouts",
            Self::DesignMods => "design-mods",
        }
    }

    fn label(self) -> &'static str {
        match self {
            Self::Themes => "主题",
            Self::Layouts => "布局",
            Self::DesignMods => "设计 Mod",
        }
    }
}

impl ModBuildMode {
    fn label(self) -> &'static str {
        match self {
            Self::Debug => "debug",
            Self::Release => "release",
        }
    }

    fn root_label(self) -> &'static str {
        match self {
            Self::Debug => "public",
            Self::Release => "resource_dir",
        }
    }
}

/// Selects the only allowed mod root for a build mode without inspecting the filesystem.
/// Keeping this decision independent from Tauri makes the debug/release boundary testable
/// even when a previous build has left stale resources under `target/`.
fn select_mod_resource_root(
    mode: ModBuildMode,
    project_root: Option<&Path>,
    resource_dir: Option<&Path>,
    kind: ModResourceKind,
) -> Result<PathBuf, String> {
    let base = match mode {
        ModBuildMode::Debug => project_root,
        ModBuildMode::Release => resource_dir,
    }
    .ok_or_else(|| {
        format!(
            "无法定位{}目录：{} 模式缺少 {} 路径",
            kind.label(),
            mode.label(),
            mode.root_label()
        )
    })?;

    Ok(match mode {
        ModBuildMode::Debug => base.join("public").join(kind.directory_name()),
        ModBuildMode::Release => base.join(kind.directory_name()),
    })
}

fn resolve_mod_resource_dir(
    mode: ModBuildMode,
    project_root: Option<&Path>,
    resource_dir: Option<&Path>,
    kind: ModResourceKind,
) -> Result<PathBuf, String> {
    let candidate = select_mod_resource_root(mode, project_root, resource_dir, kind)?;
    if candidate.is_dir() {
        return Ok(candidate);
    }

    Err(format!(
        "无法定位{}目录：{} 模式只允许读取 {}，目录不存在: {}",
        kind.label(),
        mode.label(),
        mode.root_label(),
        candidate.display()
    ))
}

fn mod_resource_dir(_app: &tauri::AppHandle, kind: ModResourceKind) -> Result<PathBuf, String> {
    #[cfg(debug_assertions)]
    {
        let project_root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .ok_or_else(|| "无法定位项目根目录".to_string())?
            .to_path_buf();
        return resolve_mod_resource_dir(
            ModBuildMode::Debug,
            Some(&project_root),
            None,
            kind,
        );
    }

    #[cfg(not(debug_assertions))]
    {
        let resource_dir = _app
            .path()
            .resource_dir()
            .map_err(|error| format!("无法定位运行期资源目录: {error}"))?;
        resolve_mod_resource_dir(
            ModBuildMode::Release,
            None,
            Some(&resource_dir),
            kind,
        )
    }
}

fn themes_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    mod_resource_dir(app, ModResourceKind::Themes)
}

fn list_themes_in_dir(theme_dir: &Path) -> Result<serde_json::Value, String> {
    let mut themes = Vec::new();
    for entry in fs::read_dir(theme_dir)
        .map_err(|e| format!("无法读取主题目录 {}: {e}", theme_dir.display()))?
    {
        let entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let manifest_path = path.join("theme.json");
        if !manifest_path.is_file() {
            continue;
        }
        match fs::read_to_string(&manifest_path)
            .map_err(|e| e.to_string())
            .and_then(|raw| {
                serde_json::from_str::<serde_json::Value>(&raw).map_err(|e| e.to_string())
            }) {
            Ok(value) if value.is_object() => themes.push(value),
            Ok(_) => eprintln!("[themes] 忽略非对象 manifest: {}", manifest_path.display()),
            Err(error) => eprintln!(
                "[themes] 忽略无法解析的 manifest {}: {error}",
                manifest_path.display()
            ),
        }
    }
    themes.sort_by(|a, b| {
        a["id"]
            .as_str()
            .unwrap_or_default()
            .cmp(b["id"].as_str().unwrap_or_default())
    });
    Ok(serde_json::Value::Array(themes))
}

#[tauri::command]
fn list_themes(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let theme_dir = themes_dir(&app)?;
    list_themes_in_dir(&theme_dir)
}

fn is_safe_theme_path_part(value: &str) -> bool {
    if value.is_empty() || value.contains('/') || value.contains('\\') || Path::new(value).is_absolute() {
        return false;
    }
    let mut components = Path::new(value).components();
    matches!(components.next(), Some(Component::Normal(_))) && components.next().is_none()
}

fn read_theme_css_in_dir(theme_dir: &Path, id: &str, file: &str) -> Result<String, String> {
    if !is_safe_theme_path_part(id) {
        return Err("主题 id 必须是单一目录名".to_string());
    }
    if !is_safe_theme_path_part(file)
        || Path::new(file).extension().and_then(|ext| ext.to_str()) != Some("css")
    {
        return Err("主题 CSS 文件必须是同目录下的 .css 文件".to_string());
    }

    let canonical_root =
        fs::canonicalize(theme_dir).map_err(|e| format!("无法定位主题目录: {e}"))?;
    let canonical_file = fs::canonicalize(theme_dir.join(id).join(file))
        .map_err(|_| "主题 CSS 文件不存在或无法读取".to_string())?;
    if !canonical_file.starts_with(&canonical_root) || !canonical_file.is_file() {
        return Err("主题 CSS 文件不在允许的主题目录内".to_string());
    }

    fs::read_to_string(canonical_file).map_err(|_| "主题 CSS 文件无法按 UTF-8 读取".to_string())
}

#[tauri::command]
fn read_theme_css(app: tauri::AppHandle, id: String, file: String) -> Result<String, String> {
    read_theme_css_in_dir(&themes_dir(&app)?, &id, &file)
}

fn layouts_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    mod_resource_dir(app, ModResourceKind::Layouts)
}

fn list_layouts_in_dir(layout_dir: &Path) -> Result<serde_json::Value, String> {
    let mut layouts = Vec::new();
    for entry in fs::read_dir(layout_dir)
        .map_err(|e| format!("无法读取布局目录 {}: {e}", layout_dir.display()))?
    {
        let entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let manifest_path = path.join("layout.json");
        if !manifest_path.is_file() {
            continue;
        }
        match fs::read_to_string(&manifest_path)
            .map_err(|e| e.to_string())
            .and_then(|raw| serde_json::from_str::<serde_json::Value>(&raw).map_err(|e| e.to_string()))
        {
            Ok(value) if value.is_object() => layouts.push(value),
            Ok(_) => eprintln!("[layouts] 忽略非对象 manifest: {}", manifest_path.display()),
            Err(error) => eprintln!("[layouts] 忽略无法解析的 manifest {}: {error}", manifest_path.display()),
        }
    }
    layouts.sort_by(|a, b| a["id"].as_str().unwrap_or_default().cmp(b["id"].as_str().unwrap_or_default()));
    Ok(serde_json::Value::Array(layouts))
}

#[tauri::command]
fn list_layouts(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    list_layouts_in_dir(&layouts_dir(&app)?)
}

fn read_layout_css_in_dir(layout_dir: &Path, id: &str, file: &str) -> Result<String, String> {
    if !is_safe_theme_path_part(id) {
        return Err("布局 id 必须是单一目录名".to_string());
    }
    if !is_safe_theme_path_part(file)
        || Path::new(file).extension().and_then(|ext| ext.to_str()) != Some("css")
    {
        return Err("布局 CSS 文件必须是同目录下的 .css 文件".to_string());
    }
    let canonical_root = fs::canonicalize(layout_dir).map_err(|e| format!("无法定位布局目录: {e}"))?;
    let canonical_file = fs::canonicalize(layout_dir.join(id).join(file))
        .map_err(|_| "布局 CSS 文件不存在或无法读取".to_string())?;
    if !canonical_file.starts_with(&canonical_root) || !canonical_file.is_file() {
        return Err("布局 CSS 文件不在允许的布局目录内".to_string());
    }
    fs::read_to_string(canonical_file).map_err(|_| "布局 CSS 文件无法按 UTF-8 读取".to_string())
}

#[tauri::command]
fn read_layout_css(app: tauri::AppHandle, id: String, file: String) -> Result<String, String> {
    read_layout_css_in_dir(&layouts_dir(&app)?, &id, &file)
}

fn design_mods_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    mod_resource_dir(app, ModResourceKind::DesignMods)
}

fn list_design_mods_in_dir(design_mod_dir: &Path) -> Result<serde_json::Value, String> {
    let mut manifests = Vec::new();
    for entry in fs::read_dir(design_mod_dir)
        .map_err(|error| format!("无法读取设计 Mod 目录 {}: {error}", design_mod_dir.display()))?
    {
        let entry = entry.map_err(|error| error.to_string())?;
        let path = entry.path();
        if !path.is_dir() { continue; }
        let manifest_path = path.join("mod.json");
        if !manifest_path.is_file() { continue; }
        match fs::read_to_string(&manifest_path)
            .map_err(|error| error.to_string())
            .and_then(|raw| serde_json::from_str::<serde_json::Value>(&raw).map_err(|error| error.to_string()))
        {
            Ok(value) if value.is_object() => manifests.push(value),
            Ok(_) => eprintln!("[design-mods] 忽略非对象 manifest: {}", manifest_path.display()),
            Err(error) => eprintln!("[design-mods] 忽略无法解析的 manifest {}: {error}", manifest_path.display()),
        }
    }
    manifests.sort_by(|a, b| a["id"].as_str().unwrap_or_default().cmp(b["id"].as_str().unwrap_or_default()));
    Ok(serde_json::Value::Array(manifests))
}

#[tauri::command]
fn list_design_mods(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    list_design_mods_in_dir(&design_mods_dir(&app)?)
}

fn is_safe_design_mod_file(value: &str) -> bool {
    if value.is_empty() || value.contains('\\') || Path::new(value).is_absolute() { return false; }
    let components: Vec<Component<'_>> = Path::new(value).components().collect();
    !components.is_empty() && components.iter().all(|component| matches!(component, Component::Normal(_)))
}

fn canonical_design_mod_file(design_mod_dir: &Path, id: &str, file: &str) -> Result<PathBuf, String> {
    if !is_safe_theme_path_part(id) || !is_safe_design_mod_file(file) {
        return Err("设计 Mod 路径必须是安全的相对路径".to_string());
    }
    let canonical_root = fs::canonicalize(design_mod_dir).map_err(|error| format!("无法定位设计 Mod 目录: {error}"))?;
    let mod_root = fs::canonicalize(design_mod_dir.join(id)).map_err(|_| "设计 Mod 不存在或无法读取".to_string())?;
    if !mod_root.starts_with(&canonical_root) || !mod_root.is_dir() {
        return Err("设计 Mod 不在允许的资源目录内".to_string());
    }
    let canonical_file = fs::canonicalize(mod_root.join(file)).map_err(|_| "设计 Mod 文件不存在或无法读取".to_string())?;
    if !canonical_file.starts_with(&mod_root) || !canonical_file.is_file() {
        return Err("设计 Mod 文件不在该 Mod 目录内".to_string());
    }
    Ok(canonical_file)
}

fn read_design_mod_file_in_dir(design_mod_dir: &Path, id: &str, file: &str) -> Result<String, String> {
    let path = canonical_design_mod_file(design_mod_dir, id, file)?;
    let metadata = fs::metadata(&path).map_err(|error| error.to_string())?;
    if metadata.len() > 10 * 1024 * 1024 { return Err("设计 Mod 文件超过 10MB 限制".to_string()); }
    fs::read_to_string(path).map_err(|_| "设计 Mod 文本文件无法按 UTF-8 读取".to_string())
}

#[tauri::command]
fn read_design_mod_file(app: tauri::AppHandle, id: String, file: String) -> Result<String, String> {
    read_design_mod_file_in_dir(&design_mods_dir(&app)?, &id, &file)
}

fn design_mod_mime(file: &str) -> &'static str {
    match Path::new(file).extension().and_then(|value| value.to_str()).unwrap_or_default().to_ascii_lowercase().as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" => "image/jpeg",
        "webp" => "image/webp",
        "gif" => "image/gif",
        "svg" => "image/svg+xml",
        "woff" => "font/woff",
        "woff2" => "font/woff2",
        "ttf" => "font/ttf",
        "json" => "application/json",
        "css" => "text/css",
        "js" => "text/javascript",
        "glsl" | "txt" => "text/plain",
        _ => "application/octet-stream",
    }
}

#[tauri::command]
fn read_design_mod_asset(app: tauri::AppHandle, id: String, file: String) -> Result<serde_json::Value, String> {
    let path = canonical_design_mod_file(&design_mods_dir(&app)?, &id, &file)?;
    let bytes = fs::read(&path).map_err(|error| format!("无法读取设计 Mod 资源: {error}"))?;
    if bytes.len() > 10 * 1024 * 1024 { return Err("设计 Mod 资源超过 10MB 限制".to_string()); }
    Ok(serde_json::json!({
        "mime": design_mod_mime(&file),
        "base64": base64::engine::general_purpose::STANDARD.encode(bytes),
    }))
}

fn room_assets_dir(app: &tauri::AppHandle, kind: &str) -> Result<PathBuf, String> {
    let mut checked = Vec::new();

    // In dev, public/ is the live source. A prior bundle may also exist in
    // resource_dir, but it must not hide files added to public/room/ later.
    if cfg!(debug_assertions) {
        let dev_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .ok_or_else(|| "无法定位项目根目录".to_string())?
            .join("public")
            .join("room")
            .join(kind);
        if dev_dir.is_dir() {
            return Ok(dev_dir);
        }
        checked.push(dev_dir);
    }

    match app.path().resource_dir() {
        Ok(resource_dir) => {
            let dir = resource_dir.join("room").join(kind);
            if dir.is_dir() {
                return Ok(dir);
            }
            checked.push(dir);
        }
        Err(error) => eprintln!("[room_assets] 无法定位运行期资源目录: {error}"),
    }

    let checked_paths = checked
        .iter()
        .map(|p| p.display().to_string())
        .collect::<Vec<_>>()
        .join(", ");
    Err(format!("无法定位 room/{kind} 资源目录，已检查: {checked_paths}"))
}

// Writable assets take precedence over bundled defaults in release builds.
// Keep the same source as Vite's public directory in development.
// ───── CA-07 character package (.ptchar ZIP) ─────

const PKG_MAX_FILES: usize = 128;
const PKG_MAX_ENTRY: u64 = 64 * 1024 * 1024;
const PKG_MAX_TOTAL: u64 = 256 * 1024 * 1024;
const PKG_MAX_MANIFEST: u64 = 256 * 1024;

/// Entry names must be plain relative paths: no absolute/drive/backslash/`..`/hidden components.
fn pkg_safe_name(name: &str) -> bool {
    if name.is_empty() || name.contains('\\') || name.starts_with('/') || name.contains(':') || name.contains('\0') {
        return false;
    }
    name.split('/').all(|part| !part.is_empty() && part != "." && part != ".." && !part.starts_with('.'))
}

struct PkgEntry { index: usize, name: String, size: u64 }

/// Validate the archive shape (count, sizes, names, symlinks, duplicates) without extracting anything.
fn pkg_scan(archive: &mut zip::ZipArchive<fs::File>) -> Result<Vec<PkgEntry>, String> {
    if archive.len() > PKG_MAX_FILES { return Err(format!("包内文件超过 {PKG_MAX_FILES} 个")); }
    let mut entries = Vec::new();
    let mut seen = std::collections::HashSet::new();
    let mut total = 0u64;
    for i in 0..archive.len() {
        let file = archive.by_index(i).map_err(|e| format!("无法读取包条目: {e}"))?;
        if file.is_dir() { continue; }
        let name = file.name().to_string();
        if !pkg_safe_name(&name) { return Err(format!("包内路径不安全: {name}")); }
        if let Some(mode) = file.unix_mode() {
            if mode & 0o170000 == 0o120000 { return Err(format!("包内含符号链接: {name}")); }
        }
        if !seen.insert(name.to_ascii_lowercase()) { return Err(format!("包内路径重复: {name}")); }
        if file.size() > PKG_MAX_ENTRY { return Err(format!("包内文件过大: {name}")); }
        total = total.saturating_add(file.size());
        if total > PKG_MAX_TOTAL { return Err("包解压后总量超过 256MB".to_string()); }
        entries.push(PkgEntry { index: i, name, size: file.size() });
    }
    Ok(entries)
}

fn pkg_read_bounded(archive: &mut zip::ZipArchive<fs::File>, index: usize, limit: u64) -> Result<Vec<u8>, String> {
    use std::io::Read;
    let file = archive.by_index(index).map_err(|e| e.to_string())?;
    let mut buf = Vec::new();
    // Take limit+1 so an entry whose header lied about its size is still rejected.
    file.take(limit + 1).read_to_end(&mut buf).map_err(|e| e.to_string())?;
    if buf.len() as u64 > limit { return Err("包内文件超过限制".to_string()); }
    Ok(buf)
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct PackageInspection { entries: Vec<String>, manifest: String, model_sha256_actual: Option<String> }

/// Read-only look inside a `.ptchar`: returns the safe entry list, the manifest text and the real
/// SHA-256 of the file the manifest names as the model. Nothing is written; the client validates the manifest.
#[tauri::command]
fn inspect_character_package(path: String) -> Result<PackageInspection, String> {
    let file = fs::File::open(&path).map_err(|e| format!("无法打开角色包: {e}"))?;
    let mut archive = zip::ZipArchive::new(file).map_err(|e| format!("不是有效的 ZIP: {e}"))?;
    let entries = pkg_scan(&mut archive)?;
    let manifest_entry = entries.iter().find(|e| e.name == "manifest.json").ok_or("缺少 manifest.json")?;
    if manifest_entry.size > PKG_MAX_MANIFEST { return Err("manifest.json 过大".to_string()); }
    let manifest_bytes = pkg_read_bounded(&mut archive, manifest_entry.index, PKG_MAX_MANIFEST)?;
    let manifest = String::from_utf8(manifest_bytes).map_err(|_| "manifest.json 不是 UTF-8".to_string())?;
    let model_uri = serde_json::from_str::<serde_json::Value>(&manifest).ok()
        .and_then(|v| v["model"]["uri"].as_str().map(str::to_string));
    let mut digest = None;
    if let Some(uri) = model_uri {
        if let Some(e) = entries.iter().find(|e| e.name == uri) {
            use sha2::{Digest, Sha256};
            let bytes = pkg_read_bounded(&mut archive, e.index, PKG_MAX_ENTRY)?;
            digest = Some(format!("{:x}", Sha256::digest(&bytes)));
        }
    }
    Ok(PackageInspection { entries: entries.into_iter().map(|e| e.name).collect(), manifest, model_sha256_actual: digest })
}

/// Where each package entry lands in the flat character directory the existing loaders read.
/// Returns None for entries that are not installed (manifest, preview, planned rig/calibration files).
fn pkg_target_name(asset_id: &str, manifest: &serde_json::Value, entry: &str) -> Option<String> {
    let res = |key: &str| manifest["resources"][key].as_str();
    if manifest["model"]["uri"].as_str() == Some(entry) { return Some(format!("{asset_id}.glb")); }
    if res("materials") == Some(entry) { return Some(format!("{asset_id}.materials.json")); }
    if res("expressions") == Some(entry) { return Some(format!("{asset_id}.expressions.json")); }
    if res("motions") == Some(entry) { return Some(format!("{asset_id}.motions.json")); }
    if res("screen") == Some(entry) { return Some(format!("{asset_id}.screen.json")); }
    if let Some(rest) = entry.strip_prefix("motions/") {
        if !rest.contains('/') && rest.to_ascii_lowercase().ends_with(".glb") { return Some(format!("motions/{rest}")); }
    }
    if let Some(rest) = entry.strip_prefix("textures/") {
        if !rest.contains('/') && rest.to_ascii_lowercase().ends_with(".png") { return Some(rest.to_string()); }
    }
    None
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct PackageInstallResult { file_name: String, installed: Vec<String>, replaced: bool }

/// Install a validated package into the writable character directory. The model digest is
/// re-checked here against the manifest, files are staged first and only moved into place when
/// every one extracted, and an existing install of the same asset needs `replace` (its files
/// are kept under `.prev/<assetId>/` for rollback).
#[tauri::command]
fn install_character_package(app: tauri::AppHandle, path: String, replace: bool) -> Result<PackageInstallResult, String> {
    use sha2::{Digest, Sha256};
    let file = fs::File::open(&path).map_err(|e| format!("无法打开角色包: {e}"))?;
    let mut archive = zip::ZipArchive::new(file).map_err(|e| format!("不是有效的 ZIP: {e}"))?;
    let entries = pkg_scan(&mut archive)?;
    let m = entries.iter().find(|e| e.name == "manifest.json").ok_or("缺少 manifest.json".to_string())?;
    let manifest_text = String::from_utf8(pkg_read_bounded(&mut archive, m.index, PKG_MAX_MANIFEST)?)
        .map_err(|_| "manifest.json 不是 UTF-8".to_string())?;
    let manifest: serde_json::Value = serde_json::from_str(&manifest_text).map_err(|e| format!("manifest.json 无效: {e}"))?;
    let asset_id = manifest["assetId"].as_str().ok_or("manifest 缺少 assetId".to_string())?.to_string();
    if asset_id.len() < 3 || asset_id.len() > 64
        || !asset_id.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || matches!(c, '.' | '_' | '-'))
        || asset_id.starts_with('.') {
        return Err("assetId 不合法".to_string());
    }
    if let Some(screen) = manifest["resources"].get("screen") {
        let name = screen.as_str().ok_or("screen resource must be a path")?;
        if !pkg_safe_name(name) || !name.ends_with(".json") { return Err("invalid screen resource reference".into()); }
        let entry = entries.iter().find(|e| e.name == name).ok_or("missing screen resource")?;
        let bytes = pkg_read_bounded(&mut archive, entry.index, PKG_MAX_MANIFEST)?;
        let _: serde_json::Value = serde_json::from_slice(&bytes).map_err(|_| "invalid screen JSON")?;
    }
    let expected = manifest["model"]["sha256"].as_str().ok_or("manifest 缺少 model.sha256".to_string())?.to_ascii_lowercase();

    let live = room_live_dir(&app, "character")?;
    fs::create_dir_all(&live).map_err(|e| format!("无法创建角色目录: {e}"))?;
    let staging = live.join(format!(".staging-{asset_id}"));
    let _ = fs::remove_dir_all(&staging);
    fs::create_dir_all(staging.join("motions")).map_err(|e| e.to_string())?;
    let model_name = format!("{asset_id}.glb");
    let result = (|| -> Result<Vec<String>, String> {
        let mut planned = Vec::new();
        for e in &entries {
            let Some(target) = pkg_target_name(&asset_id, &manifest, &e.name) else { continue };
            let bytes = pkg_read_bounded(&mut archive, e.index, PKG_MAX_ENTRY)?;
            if target == model_name {
                let actual = format!("{:x}", Sha256::digest(&bytes));
                if actual != expected { return Err("模型文件摘要与 manifest 不一致".to_string()); }
            }
            fs::write(staging.join(&target), &bytes).map_err(|e| format!("写入失败: {e}"))?;
            planned.push(target);
        }
        if !planned.contains(&model_name) { return Err("包内没有模型文件".to_string()); }
        Ok(planned)
    })();
    let planned = match result { Ok(p) => p, Err(e) => { let _ = fs::remove_dir_all(&staging); return Err(e); } };

    let replaced = live.join(&model_name).exists();
    if replaced && !replace {
        let _ = fs::remove_dir_all(&staging);
        return Err("已安装同一 assetId，需要确认替换".to_string());
    }
    if replaced {
        let prev = live.join(".prev").join(&asset_id);
        let _ = fs::remove_dir_all(&prev);
        fs::create_dir_all(prev.join("motions")).map_err(|e| e.to_string())?;
        let mut old_names = planned.clone();
        for stale in [".materials.json", ".expressions.json", ".motions.json", ".screen.json"] {
            let n = format!("{asset_id}{stale}");
            if !old_names.contains(&n) { old_names.push(n); }
        }
        for t in &old_names {
            let old = live.join(t);
            if old.is_file() { let _ = fs::rename(&old, prev.join(t)); }
        }
    }
    fs::create_dir_all(live.join("motions")).map_err(|e| e.to_string())?;
    // Model last so a half-moved install is never listed as a character.
    let mut order = planned.clone();
    order.sort_by_key(|t| *t == model_name);
    for t in &order {
        fs::rename(staging.join(t), live.join(t)).map_err(|e| format!("安装失败: {e}"))?;
    }
    let _ = fs::remove_dir_all(&staging);
    Ok(PackageInstallResult { file_name: model_name, installed: planned, replaced })
}

fn room_live_dir(app: &tauri::AppHandle, kind: &str) -> Result<PathBuf, String> {
    if cfg!(debug_assertions) {
        return Ok(PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .parent().ok_or_else(|| "无法定位项目根目录".to_string())?
            .join("public").join("room").join(kind));
    }
    app.path().app_local_data_dir()
        .map(|dir| dir.join("room").join(kind))
        .map_err(|e| format!("无法定位本机 room 目录: {e}"))
}

#[tauri::command]
fn room_assets_location(app: tauri::AppHandle) -> Result<String, String> {
    room_live_dir(&app, "character")?
        .parent().map(|path| path.display().to_string())
        .ok_or_else(|| "无法定位 room 目录".to_string())
}

#[tauri::command]
fn read_room_asset(app: tauri::AppHandle, kind: String, file_name: String) -> Result<String, String> {
    if kind != "character" && kind != "scene" {
        return Err("无效的 room 资源类型".to_string());
    }
    if Path::new(&file_name).components().count() != 1
        || file_name.starts_with('.')
        || !file_name.to_ascii_lowercase().ends_with(".glb") {
        return Err("无效的 GLB 文件名".to_string());
    }
    let live_dir = room_live_dir(&app, &kind)?;
    let live = live_dir.join(&file_name);
    let (path, base_dir) = if live.is_file() {
        (live, live_dir)
    } else {
        let dir = room_assets_dir(&app, &kind)?;
        (dir.join(&file_name), dir)
    };
    let real_dir = base_dir.canonicalize().map_err(|e| e.to_string())?;
    let real = path.canonicalize().map_err(|e| format!("读取 {} 失败: {e}", path.display()))?;
    if real.parent() != Some(real_dir.as_path()) {
        return Err("GLB 必须位于模型目录内".to_string());
    }
    if fs::metadata(&real).map_err(|e| e.to_string())?.len() > 200 * 1024 * 1024 {
        return Err("GLB 文件超过 200MB 上限".to_string());
    }
    Ok(real.display().to_string())
}

/// Sidecar JSON next to a room GLB (`<model>.<kind>.json`), same live-then-bundled order.
/// Returns None when absent. The file is data only; the client validates it before use.
fn read_character_sidecar(app: &tauri::AppHandle, file_name: &str, kind: &str) -> Result<Option<String>, String> {
    read_sidecar_for(app, "character", file_name, kind)
}

/// Generic sidecar lookup for `character` or `scene` room assets.
fn read_sidecar_for(app: &tauri::AppHandle, asset_kind: &str, file_name: &str, kind: &str) -> Result<Option<String>, String> {
    if asset_kind != "character" && asset_kind != "scene" {
        return Err("无效的 room 资源类型".to_string());
    }
    if Path::new(file_name).components().count() != 1
        || file_name.starts_with('.')
        || !file_name.to_ascii_lowercase().ends_with(".glb") {
        return Err("无效的 GLB 文件名".to_string());
    }
    let side_name = format!("{}.{kind}.json", &file_name[..file_name.len() - 4]);
    let live = room_live_dir(app, asset_kind)?.join(&side_name);
    let path = if live.is_file() { live } else {
        match room_assets_dir(app, asset_kind) {
            Ok(dir) => dir.join(&side_name),
            Err(_) => return Ok(None),
        }
    };
    if !path.is_file() {
        return Ok(None);
    }
    let meta = fs::metadata(&path).map_err(|e| format!("读取 {} 失败: {e}", path.display()))?;
    if meta.len() > 256 * 1024 {
        return Err("侧车配置超过 256KB".to_string());
    }
    fs::read_to_string(&path).map(Some).map_err(|e| format!("读取 {} 失败: {e}", path.display()))
}

/// CA-06 sidecar: `<model>.materials.json`.
#[tauri::command]
fn read_room_material_config(app: tauri::AppHandle, file_name: String) -> Result<Option<String>, String> {
    read_character_sidecar(&app, &file_name, "materials")
}

/// Scene sidecar: `<model>.materials.json` next to a scene GLB.
#[tauri::command]
fn read_room_scene_material_config(app: tauri::AppHandle, file_name: String) -> Result<Option<String>, String> {
    read_sidecar_for(&app, "scene", &file_name, "materials")
}


// TV screen assets are resolved from the selected model's origin, never mixed across installs.
fn screen_asset_dir(app: &tauri::AppHandle, file_name: &str) -> Result<PathBuf, String> {
    if !plain_screen_name(file_name, ".glb") { return Err("invalid screen model name".into()); }
    let live = room_live_dir(app, "character")?;
    let dir = if live.join(file_name).is_file() { live } else { room_assets_dir(app, "character")? };
    let real_dir = dir.canonicalize().map_err(|e| e.to_string())?;
    let model = dir.join(file_name).canonicalize().map_err(|e| e.to_string())?;
    if model.parent() != Some(real_dir.as_path()) { return Err("screen model path escape".into()); }
    Ok(real_dir)
}
fn plain_screen_name(name: &str, extension: &str) -> bool {
    !name.starts_with('.') && name.len() <= 128 && name.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-')) && name.to_ascii_lowercase().ends_with(extension)
}
fn bounded_screen_file(dir: &Path, name: &str, limit: u64) -> Result<Option<Vec<u8>>, String> {
    let path = dir.join(name);
    if !path.exists() { return Ok(None); }
    let real = path.canonicalize().map_err(|e| e.to_string())?;
    if real.parent() != Some(dir) { return Err("screen resource path escape".into()); }
    if fs::metadata(&real).map_err(|e| e.to_string())?.len() > limit { return Err("screen resource limit".into()); }
    let data = fs::read(real).map_err(|e| e.to_string())?;
    if data.len() as u64 > limit { return Err("screen resource limit".into()); }
    Ok(Some(data))
}
#[tauri::command]
fn read_room_screen_config(app: tauri::AppHandle, file_name: String) -> Result<Option<String>, String> {
    let dir = screen_asset_dir(&app, &file_name)?;
    let name = format!("{}.screen.json", &file_name[..file_name.len()-4]);
    bounded_screen_file(&dir, &name, 256*1024)?.map(|b| String::from_utf8(b).map_err(|e| e.to_string())).transpose()
}
#[tauri::command]
fn read_room_screen_map(app: tauri::AppHandle, file_name: String, map_name: String) -> Result<Option<String>, String> {
    if !plain_screen_name(&map_name, ".png") { return Err("invalid screen image name".into()); }
    let dir = screen_asset_dir(&app, &file_name)?;
    let Some(bytes) = bounded_screen_file(&dir, &map_name, 12*1024*1024)? else { return Ok(None); };
    if !bytes.starts_with(b"\x89PNG\r\n\x1a\n") || bytes.len() < 24 || &bytes[12..16] != b"IHDR" { return Err("invalid screen PNG".into()); }
    Ok(Some(format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes))))
}

/// CA-04 sidecar: `<model>.expressions.json`.
#[tauri::command]
fn read_room_expression_config(app: tauri::AppHandle, file_name: String) -> Result<Option<String>, String> {
    read_character_sidecar(&app, &file_name, "expressions")
}

/// CA-06 Toon maps: a PNG beside the character GLB (same live-then-bundled order), returned as a
/// data URL. Both names must be a single plain component; the resolved file must stay inside the
/// character directory (no symlink escape) and is capped at 12MB.
#[tauri::command]
fn read_room_material_map(app: tauri::AppHandle, file_name: String, map_name: String) -> Result<Option<String>, String> {
    read_room_material_map_for(app, "character", file_name, map_name)
}

/// Scene variant of `read_room_material_map` (scene directory lookup).
#[tauri::command]
fn read_room_scene_material_map(app: tauri::AppHandle, file_name: String, map_name: String) -> Result<Option<String>, String> {
    read_room_material_map_for(app, "scene", file_name, map_name)
}

fn read_room_material_map_for(app: tauri::AppHandle, asset_kind: &str, file_name: String, map_name: String) -> Result<Option<String>, String> {
    let plain = |name: &str, ext: &str| {
        Path::new(name).components().count() == 1
            && !name.starts_with('.')
            && name.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
            && name.to_ascii_lowercase().ends_with(ext)
    };
    if !plain(&file_name, ".glb") { return Err("无效的 GLB 文件名".to_string()); }
    if !plain(&map_name, ".png") { return Err("无效的材质贴图文件名".to_string()); }
    let live_dir = room_live_dir(&app, asset_kind)?;
    let mut candidates = vec![live_dir];
    if let Ok(dir) = room_assets_dir(&app, asset_kind) { candidates.push(dir); }
    for dir in candidates {
        let path = dir.join(&map_name);
        if !path.is_file() { continue; }
        let (Ok(real), Ok(real_dir)) = (path.canonicalize(), dir.canonicalize()) else { continue };
        if real.parent() != Some(real_dir.as_path()) {
            return Err("材质贴图必须位于模型同级目录".to_string());
        }
        let meta = fs::metadata(&real).map_err(|e| format!("读取材质贴图失败: {e}"))?;
        if meta.len() > 12 * 1024 * 1024 {
            return Err("材质贴图超过 12MB".to_string());
        }
        let bytes = fs::read(&real).map_err(|e| format!("读取材质贴图失败: {e}"))?;
        return Ok(Some(format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes))));
    }
    Ok(None)
}

/// CA-05 motion clip file: `<character dir>/motions/<name>.glb`, live-then-bundled. Single plain
/// component, resolved path must stay inside the motions directory, 20MB cap. Not listed as a character.
#[tauri::command]
fn read_room_motion_file(app: tauri::AppHandle, motion_name: String) -> Result<Option<String>, String> {
    let ok = Path::new(&motion_name).components().count() == 1
        && !motion_name.starts_with('.')
        && motion_name.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
        && motion_name.to_ascii_lowercase().ends_with(".glb");
    if !ok { return Err("无效的动作文件名".to_string()); }
    let mut dirs = vec![room_live_dir(&app, "character")?.join("motions")];
    if let Ok(dir) = room_assets_dir(&app, "character") { dirs.push(dir.join("motions")); }
    for dir in dirs {
        let path = dir.join(&motion_name);
        if !path.is_file() { continue; }
        let (Ok(real), Ok(real_dir)) = (path.canonicalize(), dir.canonicalize()) else { continue };
        if real.parent() != Some(real_dir.as_path()) {
            return Err("动作文件必须位于 motions 目录内".to_string());
        }
        let meta = fs::metadata(&real).map_err(|e| format!("读取动作文件失败: {e}"))?;
        if meta.len() > 20 * 1024 * 1024 { return Err("动作文件超过 20MB".to_string()); }
        return Ok(Some(real.display().to_string()));
    }
    Ok(None)
}

/// CA-05 sidecar: `<model>.motions.json`.
#[tauri::command]
fn read_room_motion_config(app: tauri::AppHandle, file_name: String) -> Result<Option<String>, String> {
    read_character_sidecar(&app, &file_name, "motions")
}

/// Shared catalog; fixed name, canonical containment, bounded UTF-8 JSON. No backend request.
#[tauri::command]
fn read_shared_motion_config(app: tauri::AppHandle) -> Result<Option<String>, String> {
    let mut dirs = vec![room_live_dir(&app, "character")?.join("motions")];
    if let Ok(dir) = room_assets_dir(&app, "character") { dirs.push(dir.join("motions")); }
    for dir in dirs {
        let path = dir.join("library.json");
        if !path.is_file() { continue; }
        let real = path.canonicalize().map_err(|e| e.to_string())?;
        let real_dir = dir.canonicalize().map_err(|e| e.to_string())?;
        if real.parent() != Some(real_dir.as_path()) { return Err("Shared motion catalog escaped motions directory".into()); }
        if fs::metadata(&real).map_err(|e| e.to_string())?.len() > 256 * 1024 { return Err("Shared motion catalog exceeds 256KiB".into()); }
        return fs::read_to_string(real).map(Some).map_err(|e| e.to_string());
    }
    Ok(None)
}

#[tauri::command]
fn list_room_assets(app: tauri::AppHandle, kind: String) -> Result<serde_json::Value, String> {
    if kind != "character" && kind != "scene" {
        return Err(format!("无效的 kind 参数 '{kind}'，仅接受 character|scene"));
    }
    let dir = room_assets_dir(&app, &kind)?;
    let mut assets = Vec::new();
    let live_dir = room_live_dir(&app, &kind)?;
    let dirs = if live_dir == dir { vec![dir] } else { vec![dir, live_dir] };
    for dir in dirs.into_iter().filter(|dir| dir.is_dir()) {
        for entry in fs::read_dir(&dir).map_err(|e| format!("无法读取目录 {}: {e}", dir.display()))? {
            let entry = entry.map_err(|e| e.to_string())?;
            let path = entry.path();
            if !path.is_file() {
                continue;
            }
            let Some(ext) = path.extension().and_then(|v| v.to_str()) else {
                continue;
            };
            if !ext.eq_ignore_ascii_case("glb") {
                continue;
            }
            let Some(file_name) = path.file_name().and_then(|v| v.to_str()) else {
                continue;
            };
            let label = path.file_stem().and_then(|v| v.to_str()).unwrap_or(file_name);
            if !assets.iter().any(|a: &serde_json::Value| a["fileName"] == file_name) {
                assets.push(serde_json::json!({ "fileName": file_name, "label": label }));
            }
        }
    }
    assets.sort_by(|a, b| {
        a["fileName"].as_str().unwrap_or_default()
            .cmp(b["fileName"].as_str().unwrap_or_default())
    });
    Ok(serde_json::Value::Array(assets))
}

#[tauri::command]
fn list_room_props(app: tauri::AppHandle, category: Option<String>) -> Result<serde_json::Value, String> {
    let props_dir = match room_assets_dir(&app, "props") {
        Ok(dir) => dir,
        Err(_) => return Ok(serde_json::json!([])),
    };

    match category {
        None => {
            // List subdirectories as categories
            let mut categories = Vec::new();
            for entry in fs::read_dir(&props_dir).map_err(|e| e.to_string())? {
                let entry = entry.map_err(|e| e.to_string())?;
                let path = entry.path();
                if !path.is_dir() { continue; }
                let Some(name) = path.file_name().and_then(|v| v.to_str()) else { continue; };
                categories.push(serde_json::json!({ "category": name }));
            }
            categories.sort_by(|a, b| {
                a["category"].as_str().unwrap_or("").cmp(b["category"].as_str().unwrap_or(""))
            });
            Ok(serde_json::Value::Array(categories))
        }
        Some(cat) => {
            // Validate no path traversal
            if cat.contains('/') || cat.contains('\\') || cat.starts_with('.') {
                return Err(format!("无效的 category 名称: {cat}"));
            }
            let target = if cat.is_empty() {
                props_dir.clone()
            } else {
                props_dir.join(&cat)
            };
            if !target.is_dir() {
                return Ok(serde_json::json!([]));
            }
            let mut assets = Vec::new();
            for entry in fs::read_dir(&target).map_err(|e| e.to_string())? {
                let entry = entry.map_err(|e| e.to_string())?;
                let path = entry.path();
                if !path.is_file() { continue; }
                let Some(ext) = path.extension().and_then(|v| v.to_str()) else { continue; };
                if !matches!(ext.to_ascii_lowercase().as_str(), "glb" | "gltf") { continue; }
                let Some(file_name) = path.file_name().and_then(|v| v.to_str()) else { continue; };
                let label = path.file_stem().and_then(|v| v.to_str()).unwrap_or(file_name);
                let file = if cat.is_empty() {
                    file_name.to_string()
                } else {
                    format!("{}/{}", cat, file_name)
                };
                assets.push(serde_json::json!({ "file": file, "label": label, "category": cat }));
            }
            assets.sort_by(|a, b| {
                a["file"].as_str().unwrap_or("").cmp(b["file"].as_str().unwrap_or(""))
            });
            Ok(serde_json::Value::Array(assets))
        }
    }
}

fn live2d_models_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let mut checked = Vec::new();

    match app.path().resource_dir() {
        Ok(resource_dir) => {
            let dir = resource_dir.join("live2d").join("models");
            if dir.is_dir() {
                return Ok(dir);
            }
            checked.push(dir);
        }
        Err(error) => eprintln!("[live2d_assets] 无法定位运行期资源目录: {error}"),
    }

    if cfg!(debug_assertions) {
        let dev_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .ok_or_else(|| "无法定位项目根目录".to_string())?
            .join("public")
            .join("live2d")
            .join("models");
        if dev_dir.is_dir() {
            return Ok(dev_dir);
        }
        checked.push(dev_dir);
    }

    let checked_paths = checked
        .iter()
        .map(|p| p.display().to_string())
        .collect::<Vec<_>>()
        .join(", ");
    Err(format!("无法定位 live2d/models 资源目录，已检查: {checked_paths}"))
}

/// moc3 files store their format version at byte offset 4 (the 5th byte); v6 (Cubism Editor 5.2+)
/// introduced the offscreen-rendering feature that `pixi-live2d-display-lipsyncpatch` doesn't draw
/// (cc-tasks/31). Returns `None` if the file is missing/unreadable/too short.
fn read_moc_version(moc_path: &Path) -> Option<u8> {
    fs::read(moc_path).ok()?.get(4).copied()
}

#[tauri::command]
fn list_live2d_models(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let dir = match live2d_models_dir(&app) {
        Ok(dir) => dir,
        Err(message) => {
            // Missing `live2d/models/` is an expected fresh-install state, not a hard error —
            // degrade to an empty list so the settings UI can show a placement hint instead of
            // an error banner. The checked-paths detail still goes to the log for debugging.
            eprintln!("[live2d_assets] {message}");
            return Ok(serde_json::json!([]));
        }
    };

    let mut models = Vec::new();
    for entry in fs::read_dir(&dir).map_err(|e| format!("无法读取目录 {}: {e}", dir.display()))? {
        let entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let Some(dir_name) = path.file_name().and_then(|v| v.to_str()) else {
            continue;
        };

        let mut candidates: Vec<String> = Vec::new();
        if let Ok(sub_entries) = fs::read_dir(&path) {
            for sub in sub_entries.flatten() {
                let sub_path = sub.path();
                if !sub_path.is_file() {
                    continue;
                }
                let Some(name) = sub_path.file_name().and_then(|v| v.to_str()) else {
                    continue;
                };
                if name.ends_with(".model3.json") {
                    candidates.push(name.to_string());
                }
            }
        }
        candidates.sort();
        let Some(model_json) = candidates.into_iter().next() else {
            continue;
        };

        let moc_version = fs::read_to_string(path.join(&model_json))
            .ok()
            .and_then(|raw| serde_json::from_str::<serde_json::Value>(&raw).ok())
            .and_then(|v| v["FileReferences"]["Moc"].as_str().map(str::to_string))
            .and_then(|moc_name| read_moc_version(&path.join(moc_name)));

        models.push(serde_json::json!({
            "dirName": dir_name,
            "modelJson": model_json,
            "label": dir_name,
            "mocVersion": moc_version,
        }));
    }
    models.sort_by(|a, b| {
        a["dirName"].as_str().unwrap_or_default()
            .cmp(b["dirName"].as_str().unwrap_or_default())
    });
    Ok(serde_json::Value::Array(models))
}

#[tauri::command]
fn greet(name: &str) -> String {
    format!("Hello, {}! You've been greeted from Rust!", name)
}

// cc-tasks/36：右键引用回复。与后端 Emerald-presence Brief 98 §2 的 reply_to 契约对齐，
// ts 为 epoch 秒；旧后端忽略未知字段，不需要单独降级处理。
#[derive(serde::Deserialize)]
struct ReplyToPayload {
    text: String,
    ts: f64,
    #[serde(default)]
    message_id: Option<String>,
}

#[tauri::command]
async fn send_chat(session_id: String, connection_key: String,
    app: tauri::AppHandle,
    message: String,
    reply_to: Option<ReplyToPayload>,
    audio_perception_id: Option<String>,
    audio_perception_text: Option<String>,
    voice_receipt_ids: Option<Vec<String>>,
    voice_receipt_texts: Option<Vec<String>>,
    video_observation_id: Option<String>,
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
    if let Some(id) = video_observation_id.filter(|value| value.len() <= 128) {
        body["video_observation_id"] = serde_json::json!(id);
    }
    if let Some(reply_to) = reply_to {
        body["reply_to"] = serde_json::json!({ "text": reply_to.text, "ts": reply_to.ts, "message_id": reply_to.message_id });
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

fn valid_chat_request_id(id: &str) -> bool {
    let mut parts = id.split('-');
    parts.next() == Some("dc")
        && parts.next().is_some_and(|ts| ts.len() == 13 && ts.bytes().all(|b| b.is_ascii_digit()))
        && parts.next().is_some_and(|key| key.len() == 32 && key.bytes().all(|b| b.is_ascii_hexdigit()))
        && parts.next().is_none()
}

fn with_chat_request_id(request: reqwest::RequestBuilder, id: Option<String>) -> Result<reqwest::RequestBuilder, String> {
    match id {
        Some(id) if valid_chat_request_id(&id) => Ok(request.header("X-Presence-Chat-Request", id)),
        Some(_) => Err("CHAT_NOT_EXECUTED".into()),
        None => Ok(request),
    }
}

async fn require_chat_success(response: reqwest::Response) -> Result<reqwest::Response, String> {
    if response.headers().get("X-Presence-Chat-Rejected").is_some_and(|value| value == "1") {
        return Err("CHAT_NOT_EXECUTED".into());
    }
    require_success(response).await
}

#[tauri::command]
async fn get_chat_request(session_id: String, connection_key: String, app: tauri::AppHandle, request_id: String) -> Result<serde_json::Value, String> {
    if !valid_chat_request_id(&request_id) {
        return Err("HTTP 422".into());
    }
    let cfg = load_client_config(&app);
    let path = format!("/desktop/chat/requests/{request_id}");
    let response = session_request(&cfg, http_client()?.get(backend_url(&cfg, &path)), &session_id, &connection_key)?
        .send().await.map_err(|_| "CHAT_REQUEST_INTERRUPTED".to_string())?;
    require_success(response).await?.json().await.map_err(|_| "CHAT_RESPONSE_UNREADABLE".into())
}

// Only this closed action list is available; never a general HTTP proxy.
#[tauri::command]
async fn conversation_request(session_id: String, connection_key: String, app: tauri::AppHandle,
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
async fn load_turn_reasoning(session_id: String, connection_key: String, app: tauri::AppHandle, turn_id: String) -> Result<serde_json::Value, String> {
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

fn is_chat_artifact_id(artifact_id: &str) -> bool {
    artifact_id.len() == 32 && artifact_id.chars().all(|c| c.is_ascii_hexdigit())
}

fn chat_artifact_url(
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
async fn download_chat_artifact(session_id: String, connection_key: String,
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

const MAX_CHAT_IMAGE_BYTES: usize = 25 * 1024 * 1024;

async fn bounded_artifact_bytes(mut response: reqwest::Response) -> Result<Vec<u8>, String> {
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
async fn preview_chat_image(session_id: String, connection_key: String, app: tauri::AppHandle, artifact_id: String) -> Result<String, String> {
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
async fn preview_chat_artifact(session_id: String, connection_key: String, app: tauri::AppHandle, artifact_id: String) -> Result<String, String> {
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

#[tauri::command]
async fn load_garden_state(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;

    let resp = client
        .get(backend_url(&cfg, "/garden/state"))
        .bearer_auth(cfg.admin_token)
        .send()
        .await
        .map_err(|e| e.to_string())?;

    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status().as_u16()));
    }

    resp.json::<serde_json::Value>()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn coplay_state(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;

    let resp = authorized_request(&cfg, client.get(backend_url(&cfg, "/coplay/state")))
        .send()
        .await
        .map_err(|_| "陪玩状态请求失败".to_string())?;

    if !resp.status().is_success() {
        return Err(safe_http_error(resp).await);
    }

    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn coplay_arm(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;

    let resp = authorized_request(&cfg, client.post(backend_url(&cfg, "/coplay/arm")))
        .send()
        .await
        .map_err(|_| "开启陪玩模式请求失败".to_string())?;

    if !resp.status().is_success() {
        return Err(safe_http_error(resp).await);
    }

    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn coplay_disarm(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;

    let resp = authorized_request(&cfg, client.post(backend_url(&cfg, "/coplay/disarm")))
        .send()
        .await
        .map_err(|_| "关闭陪玩模式请求失败".to_string())?;

    if !resp.status().is_success() {
        return Err(safe_http_error(resp).await);
    }

    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn load_diary_list(app: tauri::AppHandle, char_id: Option<String>) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;

    let base = backend_url(&cfg, "/diary/list");
    let url = match char_id.as_deref() {
        Some(cid) if !cid.is_empty() => format!("{}?char_id={}", base, cid),
        _ => base,
    };
    let resp = client
        .get(&url)
        .bearer_auth(cfg.admin_token)
        .send()
        .await
        .map_err(|e| e.to_string())?;

    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status().as_u16()));
    }

    resp.json::<serde_json::Value>()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn load_diary_entry(app: tauri::AppHandle, date: String, char_id: Option<String>) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;

    let base = backend_url(&cfg, &format!("/diary/{}", date));
    let url = match char_id.as_deref() {
        Some(cid) if !cid.is_empty() => format!("{}?char_id={}", base, cid),
        _ => base,
    };
    let resp = client
        .get(&url)
        .bearer_auth(cfg.admin_token)
        .send()
        .await
        .map_err(|e| e.to_string())?;

    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status().as_u16()));
    }

    resp.json::<serde_json::Value>()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn load_chat_log_dates(session_id: String, connection_key: String, app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;

    let resp = session_request(&cfg, client.get(backend_url(&cfg, "/chat-log/dates")), &session_id, &connection_key)?
        .send()
        .await
        .map_err(|e| e.to_string())?;

    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status().as_u16()));
    }

    resp.json::<serde_json::Value>()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn load_chat_log_day(session_id: String, connection_key: String, app: tauri::AppHandle, date: String) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;

    let url = backend_url(&cfg, &format!("/chat-log/{}", date));
    let resp = session_request(&cfg, client.get(&url), &session_id, &connection_key)?
        .send()
        .await
        .map_err(|e| e.to_string())?;

    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status().as_u16()));
    }

    resp.json::<serde_json::Value>()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn load_mood_state(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;

    let resp = client
        .get(backend_url(&cfg, "/mood/state"))
        .bearer_auth(cfg.admin_token)
        .send()
        .await
        .map_err(|e| e.to_string())?;

    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status().as_u16()));
    }

    resp.json::<serde_json::Value>()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn load_activity_state(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;

    let resp = client
        .get(backend_url(&cfg, "/activity/current"))
        .bearer_auth(cfg.admin_token)
        .send()
        .await
        .map_err(|e| e.to_string())?;

    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status().as_u16()));
    }

    resp.json::<serde_json::Value>()
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
async fn load_sensor_realtime(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;

    let resp = client
        .get(backend_url(&cfg, "/sensor/realtime"))
        .bearer_auth(cfg.admin_token)
        .send()
        .await
        .map_err(|e| e.to_string())?;

    let status = resp.status();

    if status.as_u16() == 404 {
        return Ok(serde_json::json!({ "_no_data": true }));
    }

    if !status.is_success() {
        return Err(format!("HTTP {}", status.as_u16()));
    }

    let val = resp.json::<serde_json::Value>()
        .await
        .map_err(|e| e.to_string())?;

    Ok(normalize_sensor_realtime_value(val))
}

#[tauri::command]
async fn load_period_date(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = client
        .get(backend_url(&cfg, "/period"))
        .bearer_auth(cfg.admin_token)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status().as_u16()));
    }
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn set_period_date(app: tauri::AppHandle, last_period_date: String) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = client
        .put(backend_url(&cfg, "/period"))
        .bearer_auth(cfg.admin_token)
        .json(&serde_json::json!({ "last_period_date": last_period_date }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status().as_u16()));
    }
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn clear_period_date(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = client
        .delete(backend_url(&cfg, "/period"))
        .bearer_auth(cfg.admin_token)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status().as_u16()));
    }
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

fn normalize_sensor_realtime_value(val: serde_json::Value) -> serde_json::Value {
    let no_data = val.is_null()
        || matches!(val.as_object(), Some(map) if map.is_empty())
        || val.get("_no_data").and_then(|v| v.as_bool()) == Some(true)
        // Compatibility with older backends that returned HTTP 200 plus a
        // snapshot-shaped object whose nested fields were null on first run.
        || val.get("input").map_or(true, serde_json::Value::is_null)
        || val.get("focus").map_or(true, serde_json::Value::is_null)
        || val.get("window_seconds").map_or(true, serde_json::Value::is_null);
    if no_data {
        serde_json::json!({ "_no_data": true })
    } else {
        val
    }
}

#[derive(serde::Deserialize)]
#[serde(rename_all = "camelCase")]
struct ChatAttachment {
    file_path: Option<String>,
    filename: Option<String>,
    data_b64: Option<String>,
}

fn read_chat_attachment(item: ChatAttachment) -> Result<(String, Vec<u8>), String> {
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
async fn preview_chat_attachment(file_path: String) -> Result<String, String> {
    let (filename, bytes) = read_chat_attachment(ChatAttachment { file_path: Some(file_path), filename: None, data_b64: None })?;
    let suffix = Path::new(&filename).extension().and_then(|s| s.to_str()).unwrap_or("").to_lowercase();
    let mime = match suffix.as_str() { "png" => "image/png", "jpg" | "jpeg" => "image/jpeg", "gif" => "image/gif", "webp" => "image/webp", _ => return Err("HTTP 415: not an image".into()) };
    Ok(format!("data:{};base64,{}", mime, base64::engine::general_purpose::STANDARD.encode(bytes)))
}

#[tauri::command]
async fn upload_document(session_id: String, connection_key: String,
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
        let payload = serde_json::json!({ "text": reply_to.text, "ts": reply_to.ts, "message_id": reply_to.message_id });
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
async fn transcribe_audio(session_id: String, connection_key: String, app: tauri::AppHandle, audio_b64: String) -> Result<serde_json::Value, String> {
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
async fn open_ambient_session(app: tauri::AppHandle, char_id: String) -> Result<String, String> {
    let cfg = load_client_config(&app);
    let response = authorized_request(&cfg, http_client()?.post(backend_url(&cfg, "/v1/sessions")))
        .json(&serde_json::json!({"char_id": char_id, "domain": "reality"}))
        .send().await.map_err(|error| error.to_string())?;
    let body: serde_json::Value = require_success(response).await?.json().await.map_err(|error| error.to_string())?;
    body["session_id"].as_str().map(str::to_owned).ok_or_else(|| "Missing session".to_string())
}

#[tauri::command]
async fn publish_ambient(app: tauri::AppHandle, session_id: String, observation: serde_json::Value) -> Result<(), String> {
    let cfg = load_client_config(&app);
    let response = authorized_request(&cfg, http_client()?.post(backend_url(&cfg, "/sensor/ambient")))
        .header("X-Presence-Session", session_id)
        .json(&observation)
        .send().await.map_err(|error| error.to_string())?;
    require_success(response).await?;
    Ok(())
}

#[tauri::command]
async fn get_video_call_state(session_id: String, connection_key: String, app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let resp = session_request(&cfg, http_client()?.get(backend_url(&cfg, "/video-call/state")), &session_id, &connection_key)?
        .send().await.map_err(|e| e.to_string())?;
    require_success(resp).await?.json().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn observe_video_call_frame(session_id: String, connection_key: String, app: tauri::AppHandle, frame_b64: String) -> Result<serde_json::Value, String> {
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
async fn poll_video_call_camera(session_id: String, connection_key: String, app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let resp = session_request(&cfg, http_client()?.post(backend_url(&cfg, "/video-call/camera/poll")), &session_id, &connection_key)?
        .send().await.map_err(|e| e.to_string())?;
    require_success(resp).await?.json().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn submit_video_call_camera_frame(session_id: String, connection_key: String, app: tauri::AppHandle, request_id: String, frame_b64: Option<String>) -> Result<(), String> {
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
async fn close_video_call_camera(session_id: String, connection_key: String, app: tauri::AppHandle) -> Result<(), String> {
    let cfg = load_client_config(&app);
    let resp = session_request(&cfg, http_client()?.post(backend_url(&cfg, "/video-call/close")), &session_id, &connection_key)?
        .send().await.map_err(|e| e.to_string())?;
    require_success(resp).await?;
    Ok(())
}

#[tauri::command]
async fn respond_video_call_invite(session_id: String, connection_key: String, app: tauri::AppHandle, invite_id: String, status: String) -> Result<(), String> {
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
async fn hangup_video_call_invite(session_id: String, connection_key: String, app: tauri::AppHandle, invite_id: String) -> Result<(), String> {
    if invite_id.len() > 128 { return Err("HTTP 422: invalid video call id".into()); }
    let cfg = load_client_config(&app);
    let resp = session_request(&cfg, http_client()?.post(backend_url(&cfg, "/video-call/invite/hangup")), &session_id, &connection_key)?
        .json(&serde_json::json!({"invite_id": invite_id, "status": "owner_hung_up"}))
        .send().await.map_err(|e| e.to_string())?;
    require_success(resp).await?;
    Ok(())
}

#[tauri::command]
async fn start_voice_hotkey_listener(app: tauri::AppHandle) -> Result<(), String> {
    use std::sync::atomic::Ordering;
    let state = app.state::<VoiceHotkeyState>();
    if state.running.compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst).is_err() {
        return Ok(());
    }
    std::thread::Builder::new()
        .name("voice-hotkey-poll".into())
        .spawn(move || {
            use device_query::{DeviceQuery, DeviceState, Keycode};
            let device = DeviceState::new();
            let mut was_active = false;
            loop {
                let keys = device.get_keys();
                let active = (keys.contains(&Keycode::LAlt) || keys.contains(&Keycode::RAlt))
                    && keys.contains(&Keycode::Key1);
                if active && !was_active {
                    let _ = app.emit("voice-hotkey", ());
                }
                was_active = active;
                std::thread::sleep(std::time::Duration::from_millis(20));
            }
        })
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
async fn save_avatar(app: tauri::AppHandle, role: String, image_b64: String) -> Result<String, String> {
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
    if let Err(error) = cleanup_old_generated_avatars(&dir, &role, &path) {
        eprintln!("[avatar] 无法扫描同用途旧头像: {error}");
    }
    Ok(path.to_string_lossy().to_string())
}

#[tauri::command]
async fn load_avatar(path: String) -> Result<String, String> {
    let bytes = fs::read(&path).map_err(|e| e.to_string())?;
    let b64 = base64::engine::general_purpose::STANDARD.encode(&bytes);
    Ok(format!("data:image/png;base64,{}", b64))
}

#[tauri::command]
async fn read_avatars_json(app: tauri::AppHandle) -> Result<String, String> {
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
async fn write_avatars_json(app: tauri::AppHandle, json: String) -> Result<(), String> {
    let dir = app.path()
        .app_data_dir()
        .map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let json_path = dir.join("avatars.json");
    fs::write(&json_path, json).map_err(|e| e.to_string())
}

#[tauri::command]
fn write_text_file(path: String, contents: String) -> Result<(), String> {
    std::fs::write(&path, contents).map_err(|e| format!("写入失败 {path}: {e}"))
}

#[tauri::command]
async fn dream_get_state(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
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
async fn hardware_get_devices(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.get(backend_url(&cfg, "/hardware/devices")))
        .send()
        .await
        .map_err(|_| "Hardware devices 请求失败".to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn hardware_connect(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    // Intiface scan + connect can take a couple seconds; use the longer client.
    let client = llm_http_client()?;
    let resp = authorized_request(&cfg, client.post(backend_url(&cfg, "/hardware/connect")))
        .json(&serde_json::json!({}))
        .send()
        .await
        .map_err(|_| "Hardware connect 请求失败".to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn dream_get_stats(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.get(backend_url(&cfg, "/dream/stats")))
        .send()
        .await
        .map_err(|_| "Dream stats 请求失败".to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

async fn dream_rpg_request(app: &tauri::AppHandle, method: reqwest::Method, path: &str, body: serde_json::Value) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(app);
    let client = llm_http_client()?;
    let builder = authorized_request(&cfg, client.request(method, backend_url(&cfg, path)));
    let resp = builder.json(&body).send().await.map_err(|_| "Dream RPG request failed".to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn dream_get_capabilities(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app); let resp = authorized_request(&cfg, http_client()?.get(backend_url(&cfg, "/dream/capabilities"))).send().await.map_err(|_| "Dream capabilities request failed".to_string())?; let resp = require_success(resp).await?; resp.json().await.map_err(|e| e.to_string())
}
#[tauri::command]
async fn dream_rpg_state(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app); let resp = authorized_request(&cfg, http_client()?.get(backend_url(&cfg, "/dream/rpg/state"))).send().await.map_err(|_| "Dream RPG state request failed".to_string())?; let resp = require_success(resp).await?; resp.json().await.map_err(|e| e.to_string())
}
#[tauri::command]
async fn dream_rpg_transcript(app: tauri::AppHandle, before: Option<String>, limit: Option<u32>, dream_id: Option<String>) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app); let mut url = url::Url::parse(&backend_url(&cfg, "/dream/rpg/transcript")).map_err(|e| e.to_string())?;
    { let mut q = url.query_pairs_mut(); if let Some(c) = before { q.append_pair("before", &c); } if let Some(id) = dream_id { q.append_pair("dream_id", &id); } q.append_pair("limit", &limit.unwrap_or(50).to_string()); }
    let resp = authorized_request(&cfg, http_client()?.get(url.to_string())).send().await.map_err(|_| "Dream RPG transcript request failed".to_string())?; let resp = require_success(resp).await?; resp.json().await.map_err(|e| e.to_string())
}
#[tauri::command]
async fn dream_rpg_turn(app: tauri::AppHandle, body: serde_json::Value) -> Result<serde_json::Value, String> { dream_rpg_request(&app, reqwest::Method::POST, "/dream/rpg/turn", body).await }
#[tauri::command]
async fn dream_rpg_correction(app: tauri::AppHandle, body: serde_json::Value) -> Result<serde_json::Value, String> { dream_rpg_request(&app, reqwest::Method::POST, "/dream/rpg/corrections", body).await }

fn validate_dream_archive_component(value: &str, label: &str) -> Result<(), String> {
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

fn dream_archive_url(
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
async fn dream_list_archive(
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
async fn dream_get_archive(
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
async fn dream_enter(
    app: tauri::AppHandle,
    entry_reason: Option<String>,
    dream_mode: Option<String>,
    script_id: Option<String>,
) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = llm_http_client()?;
    let mut body = serde_json::Map::new();
    if let Some(v) = entry_reason { body.insert("entry_reason".into(), v.into()); }
    if let Some(v) = dream_mode { body.insert("dream_mode".into(), v.into()); }
    if let Some(v) = script_id { body.insert("script_id".into(), v.into()); }
    let resp = authorized_request(&cfg, client.post(backend_url(&cfg, "/dream/enter")))
        .json(&serde_json::Value::Object(body))
        .send()
        .await
        .map_err(|_| "Dream enter 请求失败".to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn dream_chat(app: tauri::AppHandle, message: String) -> Result<serde_json::Value, String> {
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
async fn dream_exit(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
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
async fn dream_wake(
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
async fn dream_resume(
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
async fn dream_get_settings(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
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
async fn dream_update_settings(
    app: tauri::AppHandle,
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
    let body_json = serde_json::Value::Object(body);
    let resp = authorized_request(&cfg, client.patch(&url))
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

fn group_dream_path(group_id: &str, suffix: &str) -> String {
    format!("/group/{}/dream/{}", group_id, suffix)
}

#[tauri::command]
async fn dream_group_get_state(app: tauri::AppHandle, group_id: String) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.get(backend_url(&cfg, &group_dream_path(&group_id, "state"))))
        .send().await.map_err(|_| "Group Dream state 请求失败".to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn dream_group_enter(app: tauri::AppHandle, group_id: String) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = llm_http_client()?;
    let resp = authorized_request(&cfg, client.post(backend_url(&cfg, &group_dream_path(&group_id, "enter"))))
        .json(&serde_json::json!({})).send().await.map_err(|_| "Group Dream enter 请求失败".to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn dream_group_chat(app: tauri::AppHandle, group_id: String, message: String) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = llm_http_client()?;
    let resp = authorized_request(&cfg, client.post(backend_url(&cfg, &group_dream_path(&group_id, "send"))))
        .json(&serde_json::json!({ "content": message })).send().await.map_err(|_| "Group Dream chat 请求失败".to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn dream_group_exit(app: tauri::AppHandle, group_id: String) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = llm_http_client()?;
    let resp = authorized_request(&cfg, client.post(backend_url(&cfg, &group_dream_path(&group_id, "exit"))))
        .json(&serde_json::json!({})).send().await.map_err(|_| "Group Dream exit 请求失败".to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn dream_group_get_settings(app: tauri::AppHandle, group_id: String) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.get(backend_url(&cfg, &group_dream_path(&group_id, "settings"))))
        .send().await.map_err(|_| "Group Dream settings 请求失败".to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn dream_group_update_settings(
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
async fn dream_list_presets(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.get(backend_url(&cfg, "/dream/presets")))
        .send().await.map_err(|_| "Dream presets 请求失败".to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn dream_list_worlds(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.get(backend_url(&cfg, "/dream/worlds")))
        .send().await.map_err(|_| "Dream worlds 请求失败".to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn dream_list_scenarios(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.get(backend_url(&cfg, "/dream/scenarios")))
        .send().await.map_err(|_| "Dream scenarios 请求失败".to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_prompt_assets(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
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
async fn patch_prompt_assets(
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

#[tauri::command]
async fn desktop_wake(session_id: String, connection_key: String, app: tauri::AppHandle, last_seen: Option<f64>) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = llm_http_client()?;
    let body = if let Some(ts) = last_seen {
        serde_json::json!({ "last_seen": ts })
    } else {
        serde_json::json!({})
    };
    let resp = session_request(&cfg, client.post(backend_url(&cfg, "/desktop/wake")), &session_id, &connection_key)?
        .json(&body)
        .send()
        .await
        .map_err(|_| "Desktop wake 请求失败".to_string())?;
    if !resp.status().is_success() {
        return Err(safe_http_error(resp).await);
    }
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn load_hidden_state_debug(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;

    let resp = client
        .get(backend_url(&cfg, "/debug/user-hidden-state"))
        .bearer_auth(&cfg.admin_token)
        .send()
        .await
        .map_err(|e| e.to_string())?;

    if !resp.status().is_success() {
        return Err(format!("HTTP {}", resp.status().as_u16()));
    }

    let mut hidden_state = resp
        .json::<serde_json::Value>()
        .await
        .map_err(|e| e.to_string())?;

    // Keep the UI read-only: the panel still calls only load_hidden_state_debug,
    // and this command only performs GET requests. The display flag mirrors the
    // existing Dream developer-mode switch used by physiological_arousal.
    let show_hidden_fields = match client
        .get(backend_url(&cfg, "/dream/settings"))
        .bearer_auth(&cfg.admin_token)
        .send()
        .await
    {
        Ok(settings_resp) if settings_resp.status().is_success() => settings_resp
            .json::<serde_json::Value>()
            .await
            .ok()
            .and_then(|settings| {
                settings
                    .get("display")
                    .and_then(|display| display.get("physiological_arousal"))
                    .and_then(|value| value.as_bool())
            })
            .unwrap_or(false),
        _ => false,
    };

    if let Some(map) = hidden_state.as_object_mut() {
        map.insert(
            "display".into(),
            serde_json::json!({
                "physiological_arousal": show_hidden_fields,
            }),
        );
    }

    Ok(hidden_state)
}

#[tauri::command]
async fn get_character_avatar(app: tauri::AppHandle, char_id: String) -> Result<Option<String>, String> {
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
async fn upload_character_avatar(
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
async fn delete_character_avatar(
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

// ── Activity helpers ──────────────────────────────────────────────────────────
// All activity HTTP calls go through Rust (same as every other API command),
// so they carry Bearer auth and avoid WebView CORS restrictions.

async fn activity_get(app: &tauri::AppHandle, path: &str) -> Result<serde_json::Value, String> {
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

async fn activity_post(app: &tauri::AppHandle, path: &str, body: serde_json::Value) -> Result<serde_json::Value, String> {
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
async fn activity_llm_post(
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

// ── Activity payload structs ──────────────────────────────────────────────────
// Use structs (not bare params) so serde deserializes field names as-is
// (snake_case), avoiding Tauri's automatic camelCase conversion for bare params.

#[derive(serde::Deserialize)]
struct ActivitySessionPayload {
    session_id: String,
    uid: Option<String>,
}

#[derive(serde::Deserialize, Debug)]
struct GomokuMovePayload {
    session_id: String,
    x: i64,
    y: i64,
}

#[derive(serde::Deserialize, Debug)]
struct GomokuChatPayload {
    session_id: String,
    message: String,
    request_id: Option<String>,
    uid: Option<String>,
}

#[derive(serde::Deserialize, Debug)]
struct DreamSeedChatPayload {
    session_id: String,
    message: String,
}

#[derive(serde::Deserialize)]
struct ChessMovePayload {
    session_id: String,
    uci: String,
}

#[derive(serde::Deserialize)]
struct ReadingPagePayload {
    session_id: String,
    page: i64,
    uid: Option<String>,
}

#[derive(serde::Deserialize)]
struct ReadingTurnPagePayload {
    session_id: String,
    direction: String,
    uid: Option<String>,
}

// ── Reading ───────────────────────────────────────────────────────────────────

#[tauri::command]
async fn activity_reading_start(app: tauri::AppHandle, file_path: String) -> Result<serde_json::Value, String> {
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
async fn activity_reading_state(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    activity_get(&app, "/activity/reading/state").await
}

#[tauri::command]
async fn activity_reading_page(app: tauri::AppHandle, payload: ReadingPagePayload) -> Result<serde_json::Value, String> {
    let path = format!(
        "/activity/reading/page?session_id={}&page={}&uid={}",
        payload.session_id,
        payload.page,
        payload.uid.unwrap_or_default()
    );
    activity_get(&app, &path).await
}

#[tauri::command]
async fn activity_reading_turn_page(app: tauri::AppHandle, payload: ReadingTurnPagePayload) -> Result<serde_json::Value, String> {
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
async fn activity_reading_close(app: tauri::AppHandle, payload: ActivitySessionPayload) -> Result<serde_json::Value, String> {
    activity_llm_post(
        &app,
        "/activity/reading/close",
        serde_json::json!({ "session_id": payload.session_id, "uid": payload.uid.unwrap_or_default() }),
    )
    .await
}

// ── Gomoku ────────────────────────────────────────────────────────────────────

#[tauri::command]
async fn activity_gomoku_start(app: tauri::AppHandle, opponent: Option<String>, ai_style: Option<String>, ai_response_mode: Option<String>) -> Result<serde_json::Value, String> {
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
async fn activity_gomoku_state(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    activity_get(&app, "/activity/gomoku/state").await
}

#[tauri::command]
async fn activity_gomoku_move(app: tauri::AppHandle, payload: GomokuMovePayload) -> Result<serde_json::Value, String> {
    println!("[activity] rust command activity_gomoku_move {:?}", payload);
    activity_post(&app, "/activity/gomoku/move", serde_json::json!({ "session_id": payload.session_id, "x": payload.x, "y": payload.y })).await
}

#[tauri::command]
async fn activity_gomoku_close(app: tauri::AppHandle, payload: ActivitySessionPayload) -> Result<serde_json::Value, String> {
    activity_llm_post(
        &app,
        "/activity/gomoku/close",
        serde_json::json!({ "session_id": payload.session_id, "uid": payload.uid.unwrap_or_default() }),
    )
    .await
}

#[tauri::command]
async fn activity_gomoku_chat(app: tauri::AppHandle, payload: GomokuChatPayload) -> Result<serde_json::Value, String> {
    activity_llm_post(
        &app,
        "/activity/gomoku/chat",
        serde_json::json!({ "session_id": payload.session_id, "message": payload.message, "request_id": payload.request_id.unwrap_or_default(), "uid": payload.uid.unwrap_or_default() }),
    )
    .await
}

#[tauri::command]
async fn activity_gomoku_ai_move(app: tauri::AppHandle, payload: ActivitySessionPayload) -> Result<serde_json::Value, String> {
    activity_post(&app, "/activity/gomoku/ai_move", serde_json::json!({ "session_id": payload.session_id })).await
}

#[tauri::command]
async fn activity_gomoku_comment(app: tauri::AppHandle, payload: ActivitySessionPayload) -> Result<serde_json::Value, String> {
    activity_llm_post(
        &app,
        "/activity/gomoku/comment",
        serde_json::json!({ "session_id": payload.session_id, "uid": payload.uid.unwrap_or_default() }),
    )
    .await
}

// ── Chess ─────────────────────────────────────────────────────────────────────

#[tauri::command]
async fn activity_chess_start(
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
async fn activity_chess_state(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    activity_get(&app, "/activity/chess/state").await
}

#[tauri::command]
async fn activity_chess_move(app: tauri::AppHandle, payload: ChessMovePayload) -> Result<serde_json::Value, String> {
    // backend MoveRequest uses "move" not "uci"
    activity_post(&app, "/activity/chess/move", serde_json::json!({ "session_id": payload.session_id, "move": payload.uci })).await
}

#[tauri::command]
async fn activity_chess_legal_moves(app: tauri::AppHandle, payload: ActivitySessionPayload) -> Result<serde_json::Value, String> {
    let path = format!("/activity/chess/legal_moves?session_id={}", payload.session_id);
    activity_get(&app, &path).await
}

#[tauri::command]
async fn activity_chess_close(app: tauri::AppHandle, payload: ActivitySessionPayload) -> Result<serde_json::Value, String> {
    activity_llm_post(
        &app,
        "/activity/chess/close",
        serde_json::json!({ "session_id": payload.session_id, "uid": payload.uid.unwrap_or_default() }),
    )
    .await
}

#[tauri::command]
async fn activity_chess_chat(app: tauri::AppHandle, payload: GomokuChatPayload) -> Result<serde_json::Value, String> {
    activity_llm_post(
        &app,
        "/activity/chess/chat",
        serde_json::json!({ "session_id": payload.session_id, "message": payload.message, "request_id": payload.request_id.unwrap_or_default(), "uid": payload.uid.unwrap_or_default() }),
    )
    .await
}

#[tauri::command]
async fn activity_chess_ai_move(app: tauri::AppHandle, payload: ActivitySessionPayload) -> Result<serde_json::Value, String> {
    activity_post(&app, "/activity/chess/ai_move", serde_json::json!({ "session_id": payload.session_id })).await
}

#[tauri::command]
async fn activity_chess_comment(app: tauri::AppHandle, payload: ActivitySessionPayload) -> Result<serde_json::Value, String> {
    activity_llm_post(
        &app,
        "/activity/chess/comment",
        serde_json::json!({ "session_id": payload.session_id, "uid": payload.uid.unwrap_or_default() }),
    )
    .await
}

#[tauri::command]
async fn activity_reading_chat(app: tauri::AppHandle, payload: GomokuChatPayload) -> Result<serde_json::Value, String> {
    activity_llm_post(
        &app,
        "/activity/reading/chat",
        serde_json::json!({ "session_id": payload.session_id, "message": payload.message, "request_id": payload.request_id.unwrap_or_default(), "uid": payload.uid.unwrap_or_default() }),
    )
    .await
}

#[tauri::command]
async fn activity_reading_library(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    activity_get(&app, "/activity/reading/library").await
}

#[tauri::command]
async fn activity_reading_add_book(app: tauri::AppHandle, file_path: String) -> Result<serde_json::Value, String> {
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
struct ReadingStartFromLibraryPayload {
    book_id: String,
    start_page: Option<i64>,
}

#[tauri::command]
async fn activity_reading_start_from_library(app: tauri::AppHandle, payload: ReadingStartFromLibraryPayload) -> Result<serde_json::Value, String> {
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
struct ReadingDeleteBookPayload {
    book_id: String,
    with_insights: Option<bool>,
}

#[tauri::command]
async fn activity_reading_delete_book(app: tauri::AppHandle, payload: ReadingDeleteBookPayload) -> Result<serde_json::Value, String> {
    let body = serde_json::json!({
        "book_id": payload.book_id,
        "with_insights": payload.with_insights.unwrap_or(false),
    });
    activity_post(&app, "/activity/reading/library/delete", body).await
}

#[derive(serde::Deserialize)]
struct ReadingRenameBookPayload {
    book_id: String,
    title: String,
}

#[tauri::command]
async fn activity_reading_rename_book(app: tauri::AppHandle, payload: ReadingRenameBookPayload) -> Result<serde_json::Value, String> {
    let body = serde_json::json!({
        "book_id": payload.book_id,
        "title": payload.title,
    });
    activity_post(&app, "/activity/reading/library/rename", body).await
}

#[derive(serde::Deserialize)]
struct ReadingCategorizeBookPayload {
    book_id: String,
    category: String,
}

#[tauri::command]
async fn activity_reading_categorize_book(app: tauri::AppHandle, payload: ReadingCategorizeBookPayload) -> Result<serde_json::Value, String> {
    let body = serde_json::json!({
        "book_id": payload.book_id,
        "category": payload.category,
    });
    activity_post(&app, "/activity/reading/library/categorize", body).await
}

// ── Group Chat ────────────────────────────────────────────────────────────────

#[tauri::command]
async fn group_list(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.get(backend_url(&cfg, "/group/list")))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() { return Err(safe_http_error(resp).await); }
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn group_create(
    app: tauri::AppHandle,
    roster: Vec<String>,
    domain: String,
    settings: Option<serde_json::Value>,
    group_id: Option<String>,
) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let mut body = serde_json::Map::new();
    body.insert("roster".into(), serde_json::json!(roster));
    body.insert("domain".into(), domain.into());
    if let Some(v) = settings { body.insert("settings".into(), v); }
    if let Some(v) = group_id { body.insert("group_id".into(), v.into()); }
    let resp = authorized_request(&cfg, client.post(backend_url(&cfg, "/group/create")))
        .json(&serde_json::Value::Object(body))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() { return Err(safe_http_error(resp).await); }
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn group_get(app: tauri::AppHandle, id: String) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let url = backend_url(&cfg, &format!("/group/{}", id));
    let resp = authorized_request(&cfg, client.get(&url))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() { return Err(safe_http_error(resp).await); }
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn group_send(app: tauri::AppHandle, id: String, message: String) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let url = backend_url(&cfg, &format!("/group/{}/send", id));
    let resp = authorized_request(&cfg, client.post(&url))
        .json(&serde_json::json!({ "message": message }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() { return Err(safe_http_error(resp).await); }
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn group_history(app: tauri::AppHandle, id: String, before: Option<f64>) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let path = if let Some(ts) = before {
        format!("/group/{}/history?before={}", id, ts)
    } else {
        format!("/group/{}/history", id)
    };
    let resp = authorized_request(&cfg, client.get(backend_url(&cfg, &path)))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() { return Err(safe_http_error(resp).await); }
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn group_settings_get(app: tauri::AppHandle, id: String) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let url = backend_url(&cfg, &format!("/group/{}/settings", id));
    let resp = authorized_request(&cfg, client.get(&url))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() { return Err(safe_http_error(resp).await); }
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn group_settings_patch(app: tauri::AppHandle, id: String, settings: serde_json::Value) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let url = backend_url(&cfg, &format!("/group/{}/settings", id));
    let resp = authorized_request(&cfg, client.patch(&url))
        .json(&settings)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() { return Err(safe_http_error(resp).await); }
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn group_delete(app: tauri::AppHandle, id: String) -> Result<(), String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let url = backend_url(&cfg, &format!("/group/{}", id));
    let resp = authorized_request(&cfg, client.delete(&url))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() { return Err(safe_http_error(resp).await); }
    Ok(())
}

#[tauri::command]
async fn group_patch_roster(app: tauri::AppHandle, id: String, roster: Vec<String>) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let url = backend_url(&cfg, &format!("/group/{}/roster", id));
    let resp = authorized_request(&cfg, client.patch(&url))
        .json(&serde_json::json!({ "roster": roster }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    if !resp.status().is_success() { return Err(safe_http_error(resp).await); }
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

// ── Meta Mode ────────────────────────────────────────────────────────────────

#[tauri::command]
async fn get_meta_mode(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.get(backend_url(&cfg, "/system/meta-mode")))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn patch_meta_mode(
    app: tauri::AppHandle,
    mode: String,
    ttl_seconds: Option<u64>,
) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let mut body = serde_json::Map::new();
    body.insert("mode".into(), mode.into());
    if let Some(ttl) = ttl_seconds {
        body.insert("ttl_seconds".into(), ttl.into());
    }
    let resp = authorized_request(&cfg, client.patch(backend_url(&cfg, "/system/meta-mode")))
        .json(&serde_json::Value::Object(body))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn patch_presence_nag(
    app: tauri::AppHandle,
    enabled: bool,
) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.put(backend_url(&cfg, "/scheduler/config")))
        .json(&serde_json::json!({ "presence_nag": enabled }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn patch_proactive_gap(app: tauri::AppHandle, hours: f64) -> Result<(), String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.put(backend_url(&cfg, "/scheduler/config")))
        .json(&serde_json::json!({ "global_proactive_min_gap_hours": hours }))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    require_success(resp).await.map(|_| ())
}

#[tauri::command]
async fn get_proactive_gap_hours(app: tauri::AppHandle) -> Result<f64, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.get(backend_url(&cfg, "/scheduler/config")))
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let resp = require_success(resp).await?;
    let body: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
    let secs = body.get("global_proactive_min_gap_seconds")
        .and_then(|v| v.as_f64())
        .unwrap_or(2700.0);
    Ok(secs / 3600.0)
}

// ── Chat Settings ────────────────────────────────────────────────────────────

#[tauri::command]
async fn get_chat_settings(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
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
async fn set_chat_mode(app: tauri::AppHandle, mode: String) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.put(backend_url(&cfg, "/chat-mode")))
        .json(&serde_json::json!({ "mode": mode }))
        .send().await.map_err(|e| e.to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn set_chat_style(app: tauri::AppHandle, style: String) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.put(backend_url(&cfg, "/chat-style")))
        .json(&serde_json::json!({ "style": style }))
        .send().await.map_err(|e| e.to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn set_chat_multi_message(app: tauri::AppHandle, enabled: bool) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.put(backend_url(&cfg, "/chat-multi-message")))
        .json(&serde_json::json!({ "enabled": enabled }))
        .send().await.map_err(|e| e.to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

// ── Runtime feature settings ─────────────────────────────────────────────────

#[tauri::command]
async fn get_model_routing(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let resp = authorized_request(&cfg, http_client()?.get(backend_url(&cfg, "/settings/model-routing")))
        .send().await.map_err(|e| e.to_string())?;
    require_success(resp).await?.json().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn set_model_routing(app: tauri::AppHandle, active_routing: String) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let resp = authorized_request(&cfg, http_client()?.put(backend_url(&cfg, "/settings/model-routing")))
        .json(&serde_json::json!({ "active_routing": active_routing })).send().await.map_err(|e| e.to_string())?;
    require_success(resp).await?.json().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn list_routing_profiles(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let resp = authorized_request(&cfg, http_client()?.get(backend_url(&cfg, "/model-presets/routing-profiles")))
        .send().await.map_err(|e| e.to_string())?;
    require_success(resp).await?.json().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn set_character_model_routing(app: tauri::AppHandle, char_id: String, model_routing: Option<String>) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let resp = authorized_request(&cfg, http_client()?.patch(backend_url(&cfg, &format!("/character/{}/model-routing", char_id))))
        .json(&serde_json::json!({ "model_routing": model_routing }))
        .send().await.map_err(|e| e.to_string())?;
    require_success(resp).await?.json().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_desktop_tts(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let resp = authorized_request(&cfg, http_client()?.get(backend_url(&cfg, "/settings/tts-desktop")))
        .send().await.map_err(|e| e.to_string())?;
    require_success(resp).await?.json().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn set_desktop_tts(app: tauri::AppHandle, enabled: bool) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let resp = authorized_request(&cfg, http_client()?.post(backend_url(&cfg, "/settings/tts-desktop")))
        .json(&serde_json::json!({ "enabled": enabled })).send().await.map_err(|e| e.to_string())?;
    require_success(resp).await?.json().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn get_tts_auto_play(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let resp = authorized_request(&cfg, http_client()?.get(backend_url(&cfg, "/settings/tts-auto-play")))
        .send().await.map_err(|e| e.to_string())?;
    require_success(resp).await?.json().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn set_tts_auto_play(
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
async fn synthesize_desktop_voice(app: tauri::AppHandle, text: String, emotion: String, scene: Option<String>) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let resp = authorized_request(&cfg, llm_http_client()?.post(backend_url(&cfg, "/tts/synthesize")))
        .json(&serde_json::json!({ "text": text, "emotion": emotion, "scene": scene.unwrap_or_else(|| "desktop_pet".into()) })).send().await.map_err(|e| e.to_string())?;
    require_success(resp).await?.json().await.map_err(|e| e.to_string())
}

// ── Tool Loop (cc-tasks/16) ────────────────────────────────────────────────────

#[tauri::command]
async fn get_tool_loop_settings(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.get(backend_url(&cfg, "/settings/tool-loop")))
        .send().await.map_err(|e| e.to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn update_tool_loop_settings(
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

// ── Thinking (cc-tasks/17) ──────────────────────────────────────────────────────

#[tauri::command]
async fn get_thinking_settings(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.get(backend_url(&cfg, "/settings/thinking")))
        .send().await.map_err(|e| e.to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn update_thinking_settings(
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

// ── Post-generation paragraph fallback (Brief 72) ─────────────────────────────

#[tauri::command]
async fn get_output_segment_enforce_settings(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let resp = authorized_request(&cfg, http_client()?.get(backend_url(&cfg, "/output-segment-enforce")))
        .send().await.map_err(|e| e.to_string())?;
    require_success(resp).await?.json().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn update_output_segment_enforce_settings(
    app: tauri::AppHandle,
    enabled: bool,
) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let resp = authorized_request(&cfg, http_client()?.put(backend_url(&cfg, "/output-segment-enforce")))
        .json(&serde_json::json!({ "enabled": enabled }))
        .send().await.map_err(|e| e.to_string())?;
    require_success(resp).await?.json().await.map_err(|e| e.to_string())
}

// ── Dream Seed ────────────────────────────────────────────────────────────────

#[tauri::command]
async fn activity_dream_seed_start(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    activity_post(&app, "/activity/dream_seed/start", serde_json::json!({})).await
}

#[tauri::command]
async fn activity_dream_seed_state(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    activity_get(&app, "/activity/dream_seed/state").await
}

#[tauri::command]
async fn activity_dream_seed_chat(app: tauri::AppHandle, payload: DreamSeedChatPayload) -> Result<serde_json::Value, String> {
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
async fn activity_dream_seed_close(app: tauri::AppHandle, payload: ActivitySessionPayload) -> Result<serde_json::Value, String> {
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

// ── Lorebook entry CRUD ───────────────────────────────────────────────────────

#[tauri::command]
async fn get_lorebook_entries(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.get(backend_url(&cfg, "/lorebook")))
        .send().await.map_err(|e| e.to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn add_lorebook_entry(app: tauri::AppHandle, entry: serde_json::Value) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.post(backend_url(&cfg, "/lorebook")))
        .json(&entry).send().await.map_err(|e| e.to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn update_lorebook_entry(app: tauri::AppHandle, eid: String, entry: serde_json::Value) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let url = backend_url(&cfg, &format!("/lorebook/{}", eid));
    let resp = authorized_request(&cfg, client.put(&url))
        .json(&entry).send().await.map_err(|e| e.to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn delete_lorebook_entry(app: tauri::AppHandle, eid: String) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let url = backend_url(&cfg, &format!("/lorebook/{}", eid));
    let resp = authorized_request(&cfg, client.delete(&url))
        .send().await.map_err(|e| e.to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

// ── Jailbreak entry CRUD ──────────────────────────────────────────────────────

#[tauri::command]
async fn get_jailbreak_entries(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.get(backend_url(&cfg, "/jailbreak-entries")))
        .send().await.map_err(|e| e.to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn add_jailbreak_entry(app: tauri::AppHandle, entry: serde_json::Value) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let resp = authorized_request(&cfg, client.post(backend_url(&cfg, "/jailbreak-entries")))
        .json(&entry).send().await.map_err(|e| e.to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn update_jailbreak_entry(app: tauri::AppHandle, eid: String, entry: serde_json::Value) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let url = backend_url(&cfg, &format!("/jailbreak-entries/{}", eid));
    let resp = authorized_request(&cfg, client.put(&url))
        .json(&entry).send().await.map_err(|e| e.to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[tauri::command]
async fn delete_jailbreak_entry(app: tauri::AppHandle, eid: String) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let url = backend_url(&cfg, &format!("/jailbreak-entries/{}", eid));
    let resp = authorized_request(&cfg, client.delete(&url))
        .send().await.map_err(|e| e.to_string())?;
    let resp = require_success(resp).await?;
    resp.json::<serde_json::Value>().await.map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .manage(VoiceHotkeyState { running: AtomicBool::new(false) })
        .manage(VisualRunnerState::default())
        .manage(actions::PresenceNagState::default())
        .manage(computer_use::Executor::default())
        .manage(device_file_agent::Executor::default())
        .manage(admin_bridge::AdminBridgeState::default())
        .manage(window_lifecycle::WindowLifecycleState::default())
        .manage(design_satellite::DesignSatelliteState::default())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            device_file_agent::start(app.handle().clone());
            if let Some(main_window) = app.get_webview_window(design_satellite::MAIN_WINDOW_LABEL) {
                let app_handle = app.handle().clone();
                main_window.on_window_event(move |event| {
                    design_satellite::sync_from_main_event(&app_handle, event);
                    if matches!(event, tauri::WindowEvent::CloseRequested { .. } | tauri::WindowEvent::Destroyed) {
                        app_handle.state::<computer_use::Executor>().stop();
                        design_satellite::destroy_for_main_close(&app_handle);
                    }
                });
            }
            ws_bridge::register(app);
            let cfg = load_client_config(app.handle());
            let visual_state = app.state::<VisualRunnerState>();
            visual_state.runtime.apply(&cfg.visual_perception_config);
            match spawn_visual_runner(VisualRunnerConfig {
                app: app.handle().clone(),
                backend_base_url: cfg.backend_base.clone(),
                admin_token: cfg.admin_token.clone(),
                runtime: Arc::clone(&visual_state.runtime),
            }) {
                Ok(handle) => {
                    if let Ok(mut slot) = visual_state.handle.lock() {
                        *slot = Some(handle);
                    }
                    eprintln!("[lib] visual observation sampler 已启动（默认关闭）");
                }
                Err(error) => eprintln!("[lib] visual observation sampler 启动失败: {error}"),
            }

            // Phase 3: 启动后激活 desktop 通道（fire-and-forget，失败只 warning）
            let activate_url = backend_url(&cfg, "/desktop/activate");
            let activate_cfg = cfg.clone();
            tauri::async_runtime::spawn(async move {
                if let Ok(client) = http_client() {
                    match authorized_request(&activate_cfg, client.post(&activate_url)).json(&serde_json::json!({})).send().await {
                        Ok(response) if response.status().is_success() => eprintln!("[lib] desktop_activate ok"),
                        Ok(response) => eprintln!("[lib] desktop_activate warning: {}", safe_http_error(response).await),
                        Err(_) => eprintln!("[lib] desktop_activate warning: request failed"),
                    }
                }
            });

            if cfg.sensor_config.enabled {
                match spawn_sensor_runner(SensorRunnerConfig {
                    backend_base_url: cfg.backend_base,
                    admin_token: cfg.admin_token,
                    window_seconds: cfg.sensor_config.window_seconds,
                    tick_seconds: cfg.sensor_config.tick_seconds,
                    sensor_version: cfg.sensor_config.sensor_version,
                }) {
                    Ok(handle) => {
                        app.manage(Mutex::<Option<SensorRunnerHandle>>::new(Some(handle)));
                        eprintln!("[lib] sensor runner 已启动");
                    }
                    Err(e) => {
                        eprintln!("[lib] sensor runner 启动失败: {e}");
                    }
                }
            } else {
                eprintln!("[lib] sensor runner 已被 config 禁用");
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            device_file_agent::device_file_status,
            device_file_agent::device_file_mode,
            device_file_agent::device_file_pick,
            device_file_agent::device_file_grant,
            device_file_agent::device_file_unrestricted,
            device_file_agent::device_file_undo_local,
            device_file_agent::device_file_undo_task,
            device_file_agent::device_file_clear,
            computer_use::computer_use_windows,
            computer_use::computer_use_open,
            computer_use::computer_use_status,
            computer_use::computer_use_control,
            computer_use::computer_use_backend_status,
            computer_use::computer_use_agent_status,
            computer_use::computer_use_agent_control,
            inspect_character_package,
            install_character_package,
            actions::action_minimize_window,
            actions::action_request_attention,
            actions::action_send_notification,
            actions::action_open_url,
            actions::action_show_notify,
            actions::action_media_play_pause,
            actions::action_play_netease,
            actions::presence_nag,
            actions::presence_nag_close_all,
            actions::presence_nag_ready,
            admin_bridge::open_admin_panel,
            admin_bridge::admin_bridge_status,
            admin_bridge::stop_admin_bridge,
            window_lifecycle::ensure_pet_window,
            window_lifecycle::destroy_pet_window,
            design_satellite::ensure_design_satellites,
            design_satellite::update_design_satellite_bounds,
            design_satellite::set_design_satellites_visible,
            design_satellite::destroy_design_satellites,
            design_satellite::destroy_current_design_satellites,
            design_satellite::design_satellite_ready,
            design_satellite::design_satellite_command,
            design_satellite::get_design_satellite_capabilities,
            client_config::load_public_client_config,
            client_config::get_token_status,
            client_config::test_backend_auth,
            client_config::save_client_config,
            diary_sync::get_diary_sync_status,
            diary_sync::set_diary_directory,
            diary_sync::clear_diary_directory,
            diary_sync::sync_diary,
            get_visual_perception_settings,
            update_visual_perception_settings,
            ui_prefs::load_ui_prefs,
            ui_prefs::save_ui_prefs,
            ws_bridge::native_ws_connect,
            ws_bridge::native_ws_send,
            ws_bridge::native_ws_disconnect,
            greet,
            list_dream_fonts,
            list_themes,
            read_theme_css,
            list_layouts,
            read_layout_css,
            list_design_mods,
            read_design_mod_file,
            read_design_mod_asset,
            list_room_assets,
            room_assets_location,
            read_room_asset,
            read_room_material_config,
            read_room_scene_material_config,
            read_room_expression_config,
            read_room_screen_config,
            read_room_screen_map,
            read_room_motion_config,
            read_room_motion_file,
            read_shared_motion_config,
            read_room_material_map,
            read_room_scene_material_map,
            list_room_props,
            list_live2d_models,
            live2d_backgrounds::list_live2d_backgrounds,
            live2d_backgrounds::read_live2d_background,
            send_chat,
            load_turn_reasoning,
            download_chat_artifact,
            preview_chat_artifact,
            preview_chat_image,
            load_garden_state,
            coplay_state,
            coplay_arm,
            coplay_disarm,
            load_diary_list,
            load_diary_entry,
            load_chat_log_dates,
            load_chat_log_day,
            load_mood_state,
            load_activity_state,
            load_sensor_realtime,
            load_period_date,
            set_period_date,
            clear_period_date,
            upload_document,
            get_chat_request,
            conversation_request,
            preview_chat_attachment,
            transcribe_audio,
            open_ambient_session,
            reality_connection_key,
            open_reality_session,
            publish_ambient,
            get_video_call_state,
            observe_video_call_frame,
            poll_video_call_camera,
            submit_video_call_camera_frame,
            close_video_call_camera,
            respond_video_call_invite,
            hangup_video_call_invite,
            start_voice_hotkey_listener,
            save_avatar,
            load_avatar,
            read_avatars_json,
            write_avatars_json,
            write_text_file,
            dream_get_state,
            hardware_get_devices,
            hardware_connect,
            dream_get_stats,
            dream_get_capabilities,
            dream_rpg_state,
            dream_rpg_transcript,
            dream_rpg_turn,
            dream_rpg_correction,
            dream_list_archive,
            dream_get_archive,
            dream_enter,
            dream_chat,
            dream_exit,
            dream_wake,
            dream_resume,
            dream_get_settings,
            dream_update_settings,
            dream_group_get_state,
            dream_group_enter,
            dream_group_chat,
            dream_group_exit,
            dream_group_get_settings,
            dream_group_update_settings,
            dream_list_presets,
            dream_list_worlds,
            dream_list_scenarios,
            get_prompt_assets,
            patch_prompt_assets,
            load_hidden_state_debug,
            desktop_wake,
            get_character_avatar,
            upload_character_avatar,
            delete_character_avatar,
            activity_reading_start,
            activity_reading_state,
            activity_reading_page,
            activity_reading_turn_page,
            activity_reading_close,
            activity_reading_chat,
            activity_reading_library,
            activity_reading_add_book,
            activity_reading_start_from_library,
            activity_reading_delete_book,
            activity_reading_rename_book,
            activity_reading_categorize_book,
            activity_gomoku_start,
            activity_gomoku_state,
            activity_gomoku_move,
            activity_gomoku_close,
            activity_gomoku_chat,
            activity_gomoku_ai_move,
            activity_gomoku_comment,
            activity_chess_start,
            activity_chess_state,
            activity_chess_move,
            activity_chess_legal_moves,
            activity_chess_close,
            activity_chess_chat,
            activity_chess_ai_move,
            activity_chess_comment,
            activity_dream_seed_start,
            activity_dream_seed_state,
            activity_dream_seed_chat,
            activity_dream_seed_close,
            group_list,
            group_create,
            group_get,
            group_send,
            group_history,
            group_settings_get,
            group_settings_patch,
            group_delete,
            group_patch_roster,
            get_meta_mode,
            patch_meta_mode,
            patch_presence_nag,
            patch_proactive_gap,
            get_proactive_gap_hours,
            get_chat_settings,
            set_chat_mode,
            set_chat_style,
            set_chat_multi_message,
            get_model_routing,
            set_model_routing,
            list_routing_profiles,
            set_character_model_routing,
            get_desktop_tts,
            set_desktop_tts,
            get_tts_auto_play,
            set_tts_auto_play,
            synthesize_desktop_voice,
            get_tool_loop_settings,
            update_tool_loop_settings,
            get_thinking_settings,
            update_thinking_settings,
            get_output_segment_enforce_settings,
            update_output_segment_enforce_settings,
            get_lorebook_entries,
            add_lorebook_entry,
            update_lorebook_entry,
            delete_lorebook_entry,
            get_jailbreak_entries,
            add_jailbreak_entry,
            update_jailbreak_entry,
            delete_jailbreak_entry,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|app, event| {
        if matches!(event, tauri::RunEvent::Exit | tauri::RunEvent::ExitRequested { .. }) {
            design_satellite::destroy_for_main_close(app);
            admin_bridge::stop_bridge(&app.state::<admin_bridge::AdminBridgeState>());
        }
    });
}

#[cfg(test)]
mod sensor_response_tests {
    use super::*;

    #[test]
    fn null_filled_legacy_snapshot_becomes_no_data() {
        let value = serde_json::json!({
            "ts": null,
            "window_seconds": null,
            "input": null,
            "focus": null,
        });

        assert_eq!(
            normalize_sensor_realtime_value(value),
            serde_json::json!({ "_no_data": true })
        );
    }

    #[test]
    fn complete_snapshot_passes_through() {
        let value = serde_json::json!({
            "ts": 123.0,
            "window_seconds": 30,
            "input": { "keystrokes": 1 },
            "focus": { "switch_count": 0 },
        });

        assert_eq!(normalize_sensor_realtime_value(value.clone()), value);
    }
}

#[cfg(test)]
mod auth_tests {
    use super::*;
    use crate::client_config::{ClientConfig, DiarySyncConfig, SensorConfig};
    use reqwest::header::AUTHORIZATION;

    fn test_config() -> ClientConfig {
        ClientConfig {
            backend_base: "http://127.0.0.1:8080".to_string(),
            websocket_base: "ws://127.0.0.1:8080/ws/desktop".to_string(),
            admin_token: "secret-value".to_string(),
            sensor_config: SensorConfig::default(),
            visual_perception_config: VisualPerceptionConfig::default(),
            diary_sync: DiarySyncConfig::default(),
        }
    }

    #[test]
    fn protected_http_requests_use_bearer_header_without_url_leakage() {
        let cfg = test_config();
        let client = http_client().unwrap();
        let endpoints = [
            ("POST", "/desktop/wake"),
            ("POST", "/desktop/activate"),
            ("POST", "/upload/ingest"),
            ("POST", "/dream/enter"),
            ("POST", "/dream/chat"),
            ("POST", "/dream/exit"),
            ("POST", "/dream/wake"),
            ("POST", "/dream/resume"),
            ("GET", "/dream/state"),
            ("GET", "/dream/settings"),
            ("PATCH", "/dream/settings"),
        ];

        for (method, path) in endpoints {
            let builder = match method {
                "GET" => client.get(backend_url(&cfg, path)),
                "PATCH" => client.patch(backend_url(&cfg, path)),
                _ => client.post(backend_url(&cfg, path)),
            };
            let request = authorized_request(&cfg, builder).build().unwrap();
            assert_eq!(
                request.headers().get(AUTHORIZATION).unwrap(),
                "Bearer secret-value"
            );
            assert!(!request.url().as_str().contains("secret-value"));
            assert!(!request.url().as_str().contains("token="));
        }
    }

    #[test]
    fn invalid_token_reports_401_without_leaking_token() {
        let message = safe_http_error_message(reqwest::StatusCode::UNAUTHORIZED, None, None, None);
        assert_eq!(message, "HTTP 401: 认证失败，请检查本地 token 配置");
        assert!(!message.contains("Bearer"));
        assert!(!message.contains("secret-value"));
    }

    #[test]
    fn invalid_token_passes_through_backend_hint_when_present() {
        let message = safe_http_error_message(
            reqwest::StatusCode::UNAUTHORIZED,
            None,
            Some("token 未配置或已失效，请到后端管理面板右下角『打开密钥本』获取对应 token"),
            None,
        );
        assert_eq!(
            message,
            "HTTP 401: token 未配置或已失效，请到后端管理面板右下角『打开密钥本』获取对应 token"
        );
    }

    #[test]
    fn scope_denied_reports_403_with_detail_but_no_token() {
        let message = safe_http_error_message(
            reqwest::StatusCode::FORBIDDEN,
            Some("need: hardware"),
            None,
            None,
        );
        assert!(message.contains("scope"));
        assert!(message.contains("desktop"));
        assert!(message.contains("need: hardware"));
        assert!(!message.contains("Bearer"));
        assert!(!message.contains("secret-value"));
    }

    #[test]
    fn rate_limited_reports_429_without_leaking_token() {
        let message = safe_http_error_message(reqwest::StatusCode::TOO_MANY_REQUESTS, None, None, None);
        assert!(message.contains("429"));
        assert!(message.contains("认证失败次数过多"));
        assert!(!message.contains("Bearer"));
        assert!(!message.contains("secret-value"));
    }

    #[test]
    fn rate_limited_appends_retry_after_when_backend_supplies_it() {
        let message = safe_http_error_message(
            reqwest::StatusCode::TOO_MANY_REQUESTS,
            None,
            None,
            Some(30),
        );
        assert!(message.ends_with("|retry_after=30"));
    }

    #[test]
    fn http_client_has_timeout() {
        // Verifies that http_client() builds successfully (timeout is set internally).
        assert!(http_client().is_ok());
        assert!(llm_http_client().is_ok());
    }

}

#[cfg(test)]
mod dream_font_tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn lists_supported_dream_fonts_with_compatible_shape() {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let font_dir = std::env::temp_dir().join(format!(
            "emerald-dream-font-test-{}-{unique}",
            std::process::id()
        ));
        fs::create_dir_all(font_dir.join("nested")).unwrap();
        fs::write(font_dir.join("Alpha.ttf"), []).unwrap();
        fs::write(font_dir.join("Beta.WOFF2"), []).unwrap();
        fs::write(font_dir.join("ignored.txt"), []).unwrap();

        let value = list_dream_fonts_in_dir(&font_dir).unwrap();
        fs::remove_dir_all(&font_dir).unwrap();

        assert_eq!(
            value,
            serde_json::json!([
                {
                    "fileName": "Alpha.ttf",
                    "label": "Alpha",
                    "url": "/fonts/Alpha.ttf",
                },
                {
                    "fileName": "Beta.WOFF2",
                    "label": "Beta",
                    "url": "/fonts/Beta.WOFF2",
                },
            ])
        );
    }
}

#[cfg(test)]
mod mod_resource_root_tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    struct TempModRoots {
        base: PathBuf,
        project_root: PathBuf,
        resource_dir: PathBuf,
    }

    impl TempModRoots {
        fn new() -> Self {
            let unique = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .unwrap()
                .as_nanos();
            let base = std::env::temp_dir().join(format!(
                "emerald-mod-resource-root-test-{}-{unique}",
                std::process::id()
            ));
            Self {
                project_root: base.join("project"),
                resource_dir: base.join("resource"),
                base,
            }
        }
    }

    impl Drop for TempModRoots {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.base);
        }
    }

    fn write_theme(root: &Path, id: &str, css: &str) {
        let directory = root.join("themes").join(id);
        fs::create_dir_all(&directory).unwrap();
        fs::write(
            directory.join("theme.json"),
            format!(r#"{{"id":"{id}","name":"{id}"}}"#),
        )
        .unwrap();
        fs::write(directory.join("theme.css"), css).unwrap();
    }

    fn write_layout(root: &Path, id: &str, css: &str) {
        let directory = root.join("layouts").join(id);
        fs::create_dir_all(&directory).unwrap();
        fs::write(
            directory.join("layout.json"),
            format!(r#"{{"id":"{id}","name":"{id}"}}"#),
        )
        .unwrap();
        fs::write(directory.join("layout.css"), css).unwrap();
    }

    #[test]
    fn debug_uses_public_roots_even_when_resource_dir_contains_stale_mods() {
        let roots = TempModRoots::new();
        let public_root = roots.project_root.join("public");
        write_theme(&public_root, "current-theme", "public theme");
        write_theme(&roots.resource_dir, "stale-theme", "resource theme");
        write_layout(&public_root, "current-layout", "public layout");
        write_layout(&roots.resource_dir, "stale-layout", "resource layout");

        let theme_dir = resolve_mod_resource_dir(
            ModBuildMode::Debug,
            Some(&roots.project_root),
            Some(&roots.resource_dir),
            ModResourceKind::Themes,
        )
        .unwrap();
        assert_eq!(theme_dir, public_root.join("themes"));
        assert_eq!(
            list_themes_in_dir(&theme_dir).unwrap(),
            serde_json::json!([{"id":"current-theme","name":"current-theme"}])
        );
        assert_eq!(
            read_theme_css_in_dir(&theme_dir, "current-theme", "theme.css").unwrap(),
            "public theme"
        );

        let layout_dir = resolve_mod_resource_dir(
            ModBuildMode::Debug,
            Some(&roots.project_root),
            Some(&roots.resource_dir),
            ModResourceKind::Layouts,
        )
        .unwrap();
        assert_eq!(layout_dir, public_root.join("layouts"));
        assert_eq!(
            list_layouts_in_dir(&layout_dir).unwrap(),
            serde_json::json!([{"id":"current-layout","name":"current-layout"}])
        );
        assert_eq!(
            read_layout_css_in_dir(&layout_dir, "current-layout", "layout.css").unwrap(),
            "public layout"
        );
    }

    #[test]
    fn release_uses_resource_roots_even_when_public_roots_exist() {
        let roots = TempModRoots::new();
        let public_root = roots.project_root.join("public");
        write_theme(&public_root, "stale-theme", "public theme");
        write_theme(&roots.resource_dir, "packaged-theme", "resource theme");
        write_layout(&public_root, "stale-layout", "public layout");
        write_layout(&roots.resource_dir, "packaged-layout", "resource layout");

        let theme_dir = resolve_mod_resource_dir(
            ModBuildMode::Release,
            Some(&roots.project_root),
            Some(&roots.resource_dir),
            ModResourceKind::Themes,
        )
        .unwrap();
        assert_eq!(theme_dir, roots.resource_dir.join("themes"));
        assert_eq!(
            list_themes_in_dir(&theme_dir).unwrap(),
            serde_json::json!([{"id":"packaged-theme","name":"packaged-theme"}])
        );
        assert_eq!(
            read_theme_css_in_dir(&theme_dir, "packaged-theme", "theme.css").unwrap(),
            "resource theme"
        );

        let layout_dir = resolve_mod_resource_dir(
            ModBuildMode::Release,
            Some(&roots.project_root),
            Some(&roots.resource_dir),
            ModResourceKind::Layouts,
        )
        .unwrap();
        assert_eq!(layout_dir, roots.resource_dir.join("layouts"));
        assert_eq!(
            list_layouts_in_dir(&layout_dir).unwrap(),
            serde_json::json!([{"id":"packaged-layout","name":"packaged-layout"}])
        );
        assert_eq!(
            read_layout_css_in_dir(&layout_dir, "packaged-layout", "layout.css").unwrap(),
            "resource layout"
        );
    }

    #[test]
    fn missing_active_root_errors_without_cross_mode_fallback() {
        let roots = TempModRoots::new();
        fs::create_dir_all(roots.resource_dir.join("themes")).unwrap();
        let debug_error = resolve_mod_resource_dir(
            ModBuildMode::Debug,
            Some(&roots.project_root),
            Some(&roots.resource_dir),
            ModResourceKind::Themes,
        )
        .unwrap_err();
        assert!(debug_error.contains("public"), "{debug_error}");
        assert!(debug_error.contains("不存在"), "{debug_error}");

        fs::create_dir_all(roots.project_root.join("public/layouts")).unwrap();
        let release_error = resolve_mod_resource_dir(
            ModBuildMode::Release,
            Some(&roots.project_root),
            Some(&roots.resource_dir),
            ModResourceKind::Layouts,
        )
        .unwrap_err();
        assert!(release_error.contains("resource_dir"), "{release_error}");
        assert!(release_error.contains("不存在"), "{release_error}");
    }

    #[test]
    fn design_mod_root_obeys_the_same_debug_release_boundary() {
        let roots = TempModRoots::new();
        let public_root = roots.project_root.join("public");
        fs::create_dir_all(public_root.join("design-mods").join("fixture")).unwrap();
        fs::write(
            public_root.join("design-mods").join("fixture").join("mod.json"),
            r#"{"schemaVersion":1,"id":"fixture","name":"Fixture"}"#,
        ).unwrap();
        fs::create_dir_all(roots.resource_dir.join("design-mods").join("stale")).unwrap();
        fs::write(
            roots.resource_dir.join("design-mods").join("stale").join("mod.json"),
            r#"{"id":"stale"}"#,
        ).unwrap();

        let debug_dir = resolve_mod_resource_dir(
            ModBuildMode::Debug,
            Some(&roots.project_root),
            Some(&roots.resource_dir),
            ModResourceKind::DesignMods,
        ).unwrap();
        assert_eq!(debug_dir, public_root.join("design-mods"));
        assert_eq!(list_design_mods_in_dir(&debug_dir).unwrap(), serde_json::json!([{"schemaVersion":1,"id":"fixture","name":"Fixture"}]));

        let release_dir = resolve_mod_resource_dir(
            ModBuildMode::Release,
            Some(&roots.project_root),
            Some(&roots.resource_dir),
            ModResourceKind::DesignMods,
        ).unwrap();
        assert_eq!(release_dir, roots.resource_dir.join("design-mods"));
        assert_eq!(list_design_mods_in_dir(&release_dir).unwrap(), serde_json::json!([{"id":"stale"}]));
    }

    #[test]
    fn design_mod_file_reader_allows_nested_assets_but_rejects_escape() {
        let roots = TempModRoots::new();
        let design_dir = roots.project_root.join("public").join("design-mods");
        fs::create_dir_all(design_dir.join("fixture").join("assets")).unwrap();
        fs::write(design_dir.join("fixture").join("entry.js"), "export function activate() {}").unwrap();
        fs::write(design_dir.join("fixture").join("assets").join("shader.glsl"), "void main() {}").unwrap();
        assert_eq!(read_design_mod_file_in_dir(&design_dir, "fixture", "entry.js").unwrap(), "export function activate() {}");
        assert_eq!(read_design_mod_file_in_dir(&design_dir, "fixture", "assets/shader.glsl").unwrap(), "void main() {}");
        for file in ["../entry.js", "assets/../entry.js", "C:/escape.js", "assets\\escape.js"] {
            assert!(read_design_mod_file_in_dir(&design_dir, "fixture", file).is_err(), "file={file}");
        }
    }
}

#[cfg(test)]
mod theme_css_reader_tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_theme_dir() -> PathBuf {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        std::env::temp_dir().join(format!(
            "emerald-theme-css-test-{}-{unique}",
            std::process::id()
        ))
    }

    #[test]
    fn reads_css_only_from_the_requested_theme_directory() {
        let theme_dir = temp_theme_dir();
        fs::create_dir_all(theme_dir.join("plum-mist")).unwrap();
        fs::write(
            theme_dir.join("plum-mist").join("theme.css"),
            ".chat-ui { opacity: .9; }",
        )
        .unwrap();

        assert_eq!(
            read_theme_css_in_dir(&theme_dir, "plum-mist", "theme.css").unwrap(),
            ".chat-ui { opacity: .9; }"
        );

        fs::remove_dir_all(&theme_dir).unwrap();
    }

    #[test]
    fn rejects_traversal_absolute_paths_and_non_css_files() {
        let theme_dir = temp_theme_dir();
        fs::create_dir_all(theme_dir.join("plum-mist")).unwrap();
        fs::write(theme_dir.join("plum-mist").join("theme.css"), "body {}").unwrap();

        for id in [".", "..", "../escape", "..\\escape", "/escape", "C:\\escape"] {
            assert!(
                read_theme_css_in_dir(&theme_dir, id, "theme.css").is_err(),
                "id={id}"
            );
        }
        for file in [
            "../theme.css",
            "nested/theme.css",
            "theme.json",
            "theme.css.txt",
        ] {
            assert!(
                read_theme_css_in_dir(&theme_dir, "plum-mist", file).is_err(),
                "file={file}"
            );
        }

        fs::remove_dir_all(&theme_dir).unwrap();
    }
}

#[cfg(test)]
mod layout_css_reader_tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    fn temp_layout_dir() -> PathBuf {
        let unique = SystemTime::now().duration_since(UNIX_EPOCH).unwrap().as_nanos();
        std::env::temp_dir().join(format!("emerald-layout-css-test-{}-{unique}", std::process::id()))
    }

    #[test]
    fn reads_css_only_from_the_requested_layout_directory() {
        let layout_dir = temp_layout_dir();
        fs::create_dir_all(layout_dir.join("right-sidebar")).unwrap();
        fs::write(layout_dir.join("right-sidebar").join("layout.css"), ".chat-ui { opacity: .9; }").unwrap();
        assert_eq!(
            read_layout_css_in_dir(&layout_dir, "right-sidebar", "layout.css").unwrap(),
            ".chat-ui { opacity: .9; }"
        );
        fs::remove_dir_all(&layout_dir).unwrap();
    }

    #[test]
    fn lists_layout_manifests_from_layout_directories() {
        let layout_dir = temp_layout_dir();
        fs::create_dir_all(layout_dir.join("sidebar-right")).unwrap();
        fs::write(
            layout_dir.join("sidebar-right").join("layout.json"),
            r#"{"id":"sidebar-right","name":"侧栏在右"}"#,
        )
        .unwrap();
        assert_eq!(
            list_layouts_in_dir(&layout_dir).unwrap(),
            serde_json::json!([{"id":"sidebar-right","name":"侧栏在右"}]),
        );
        fs::remove_dir_all(&layout_dir).unwrap();
    }

    #[test]
    fn rejects_traversal_absolute_paths_and_non_css_files() {
        let layout_dir = temp_layout_dir();
        fs::create_dir_all(layout_dir.join("right-sidebar")).unwrap();
        fs::write(layout_dir.join("right-sidebar").join("layout.css"), "body {}").unwrap();
        for id in [".", "..", "../escape", "..\\escape", "/escape", "C:\\escape"] {
            assert!(read_layout_css_in_dir(&layout_dir, id, "layout.css").is_err(), "id={id}");
        }
        for file in ["../layout.css", "nested/layout.css", "layout.json", "layout.css.txt"] {
            assert!(read_layout_css_in_dir(&layout_dir, "right-sidebar", file).is_err(), "file={file}");
        }
        fs::remove_dir_all(&layout_dir).unwrap();
    }
}

#[cfg(test)]
mod avatar_file_tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn cleanup_removes_only_old_generated_files_for_same_role() {
        let unique = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!(
            "emerald-avatar-cleanup-test-{}-{unique}",
            std::process::id()
        ));
        fs::create_dir_all(&dir).unwrap();

        let keep = dir.join("her_200.png");
        let old_same_role = dir.join("her_100.png");
        let other_role = dir.join("you_100.png");
        let default_avatar = dir.join("her_default.png");
        let unrelated = dir.join("notes.txt");
        for path in [&keep, &old_same_role, &other_role, &default_avatar, &unrelated] {
            fs::write(path, []).unwrap();
        }

        cleanup_old_generated_avatars(&dir, "her", &keep).unwrap();

        assert!(keep.exists());
        assert!(!old_same_role.exists());
        assert!(other_role.exists());
        assert!(default_avatar.exists());
        assert!(unrelated.exists());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn generated_avatar_name_requires_exact_role_and_numeric_timestamp() {
        assert!(is_generated_avatar_for_role("dream_background_day_123.png", "dream_background_day"));
        assert!(!is_generated_avatar_for_role("dream_background_night_123.png", "dream_background_day"));
        assert!(!is_generated_avatar_for_role("her_default.png", "her"));
        assert!(!is_generated_avatar_for_role("her_123.jpg", "her"));
    }

    #[test]
    fn chat_attachment_memory_source_validates_and_decodes() {
        let item = |name: &str, data: &str| ChatAttachment {
            filename: Some(name.into()), file_path: None, data_b64: Some(data.into()),
        };
        let (name, bytes) = read_chat_attachment(item("paste.png", "aGVsbG8=")).unwrap();
        assert_eq!(name, "paste.png");
        assert_eq!(bytes, b"hello");
        // Regression: JS accepting a document must not end in native HTTP 415.
        for name in ["ledger.CSV", "book.xlsx", "scan.pdf", "slides.pptx", "data.json", "script.py"] {
            let (filename, bytes) = read_chat_attachment(item(name, "aGVsbG8=")).unwrap();
            assert_eq!(filename, name);
            assert_eq!(bytes, b"hello");
        }
        assert!(read_chat_attachment(item("paste.exe", "aGVsbG8=")).unwrap_err().starts_with("HTTP 415"));
        assert!(read_chat_attachment(item("paste.png", "!invalid")).unwrap_err().starts_with("HTTP 422"));
        assert!(read_chat_attachment(ChatAttachment {
            filename: Some("paste.png".into()), file_path: Some("unused.png".into()), data_b64: Some("aGVsbG8=".into()),
        }).unwrap_err().starts_with("HTTP 422"));
    }
}

#[cfg(test)]
mod character_package_tests {
    use super::*;
    use std::io::Write;

    fn make_zip(path: &Path, files: &[(&str, &[u8])]) {
        let f = fs::File::create(path).unwrap();
        let mut w = zip::ZipWriter::new(f);
        let opts = zip::write::SimpleFileOptions::default();
        for (n, b) in files {
            w.start_file(*n, opts).unwrap();
            w.write_all(b).unwrap();
        }
        w.finish().unwrap();
    }

    #[test]
    fn rejects_unsafe_names() {
        for bad in ["../a", "/a", "a/../b", r"a\b", "/abs/x", ".hidden", "a//b", ""] {
            assert!(!pkg_safe_name(bad), "{bad}");
        }
        assert!(pkg_safe_name("motions/walk.glb"));
    }

    #[test]
    fn scan_rejects_traversal_and_duplicates() {
        let dir = std::env::temp_dir().join(format!("pkgtest-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let p = dir.join("bad.zip");
        make_zip(&p, &[("../evil.txt", b"x")]);
        let mut a = zip::ZipArchive::new(fs::File::open(&p).unwrap()).unwrap();
        assert!(pkg_scan(&mut a).is_err());
        let q = dir.join("dup.zip");
        make_zip(&q, &[("a.txt", b"1"), ("A.txt", b"2")]);
        let mut a = zip::ZipArchive::new(fs::File::open(&q).unwrap()).unwrap();
        assert!(pkg_scan(&mut a).is_err());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn target_mapping_is_flat_and_scoped() {
        let m: serde_json::Value = serde_json::json!({
            "model": {"uri": "model.glb"},
            "resources": {"materials": "materials/materials.json"}
        });
        assert_eq!(pkg_target_name("hero", &m, "model.glb").as_deref(), Some("hero.glb"));
        assert_eq!(pkg_target_name("hero", &m, "materials/materials.json").as_deref(), Some("hero.materials.json"));
        assert_eq!(pkg_target_name("hero", &m, "motions/a.glb").as_deref(), Some("motions/a.glb"));
        assert_eq!(pkg_target_name("hero", &m, "preview.png"), None);
        let screen = serde_json::json!({"resources":{"screen":"screens/screen.json"}});
        assert_eq!(pkg_target_name("hero", &screen, "screens/screen.json").as_deref(), Some("hero.screen.json"));
        assert_eq!(pkg_target_name("hero", &screen, "textures/tvface_normal.png").as_deref(), Some("tvface_normal.png"));
    }
}

#[cfg(test)]
mod screen_asset_tests {
    use super::*;
    #[test]
    fn screen_names_are_plain_and_extension_limited() {
        for name in ["../face.png", "a/b.png", r"a\b.png", "https://x.png", ".face.png", "face.svg", ""] {
            assert!(!plain_screen_name(name, ".png"), "{name}");
        }
        assert!(plain_screen_name("tvface_normal.png", ".png"));
    }
    #[test]
    fn screen_reads_are_bounded_and_missing_is_optional() {
        let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos();
        let dir = std::env::temp_dir().join(format!("screen-{}-{stamp}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let real = dir.canonicalize().unwrap();
        assert!(bounded_screen_file(&real, "missing.png", 4).unwrap().is_none());
        fs::write(real.join("face.png"), b"12345").unwrap();
        assert!(bounded_screen_file(&real, "face.png", 4).is_err());
        assert_eq!(bounded_screen_file(&real, "face.png", 5).unwrap().unwrap(), b"12345");
        fs::remove_file(real.join("face.png")).unwrap();
        fs::remove_dir(&real).unwrap();
    }
}
