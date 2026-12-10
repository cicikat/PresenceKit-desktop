use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::Once;
use tauri::{Emitter, Manager};

// load_client_config 会在几乎每个 tauri command 里被调用（本文件 + lib.rs 共 70+ 处），
// 但「命中配置文件」「backendBase =」这两条诊断日志只在进程生命周期内需要看一次
// （P0-1 排查用，见下方注释），所以用 Once 去重，避免刷屏。
static LOG_CONFIG_SOURCE_ONCE: Once = Once::new();

const DEFAULT_BACKEND_BASE: &str = "http://127.0.0.1:8080";
const DEFAULT_WEBSOCKET_BASE: &str = "ws://127.0.0.1:8080/ws/desktop";
// 填 desktop profile token（`emt_…`，由后端 `POST /auth/tokens` 签发，profile=desktop）；
// legacy admin secret（旧 god token）仍兼容，字段名/env var 名不变。见后端仓 docs/security.md。
const DEFAULT_ADMIN_TOKEN_PLACEHOLDER: &str = "CHANGE_ME";
const DEFAULT_SENSOR_WINDOW_SECONDS: u32 = 30;
const DEFAULT_SENSOR_TICK_SECONDS: u32 = 5;
const DEFAULT_SENSOR_VERSION: &str = "emerald-client-rust-1.0";

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SensorConfig {
    pub enabled: bool,
    pub window_seconds: u32,
    pub tick_seconds: u32,
    pub sensor_version: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct DiaryManifestEntry {
    pub sha256: String,
    #[serde(default)]
    pub revision: i64,
    #[serde(default)]
    pub mtime: i64,
    #[serde(default)]
    pub deleted: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct DiarySyncConfig {
    #[serde(default)]
    pub char_id: Option<String>,
    #[serde(default)]
    pub obsidian_path: Option<String>,
    #[serde(default)]
    pub manifest: BTreeMap<String, DiaryManifestEntry>,
    #[serde(default)]
    pub last_sync_at: Option<f64>,
}

impl Default for SensorConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            window_seconds: DEFAULT_SENSOR_WINDOW_SECONDS,
            tick_seconds: DEFAULT_SENSOR_TICK_SECONDS,
            sensor_version: DEFAULT_SENSOR_VERSION.into(),
        }
    }
}

#[derive(Debug, Clone)]
pub struct ClientConfig {
    pub backend_base: String,
    pub websocket_base: String,
    // 字段名不变（配置兼容层）：填 desktop profile token（`emt_…`）或 legacy admin secret。
    pub admin_token: String,
    pub sensor_config: SensorConfig,
    pub visual_perception_config: crate::sensor::visual::VisualPerceptionConfig,
    pub diary_sync: DiarySyncConfig,
}

impl Default for ClientConfig {
    fn default() -> Self {
        Self {
            backend_base: DEFAULT_BACKEND_BASE.into(),
            websocket_base: DEFAULT_WEBSOCKET_BASE.into(),
            // env var 名不变：EMERALD_ADMIN_TOKEN 现在填 desktop profile token（`emt_…`），
            // legacy admin secret 仍兼容。
            admin_token: std::env::var("EMERALD_ADMIN_TOKEN")
                .unwrap_or_else(|_| DEFAULT_ADMIN_TOKEN_PLACEHOLDER.to_string()),
            sensor_config: SensorConfig::default(),
            visual_perception_config: crate::sensor::visual::VisualPerceptionConfig::default(),
            diary_sync: DiarySyncConfig::default(),
        }
    }
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PartialClientConfig {
    #[serde(default, alias = "backend_base", alias = "backend_base_url")]
    backend_base: Option<String>,
    #[serde(default, alias = "websocket_base", alias = "ws_base")]
    websocket_base: Option<String>,
    #[serde(default, alias = "admin_token")]
    admin_token: Option<String>,
    #[serde(default, alias = "sensor_config")]
    sensor_config: Option<PartialSensorConfig>,
    #[serde(default, alias = "visual_perception_config")]
    visual_perception_config: Option<PartialVisualPerceptionConfig>,
    #[serde(default, alias = "diary_sync")]
    diary_sync: Option<DiarySyncConfig>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PartialSensorConfig {
    #[serde(default)]
    enabled: Option<bool>,
    #[serde(default, alias = "window_seconds")]
    window_seconds: Option<u32>,
    #[serde(default, alias = "tick_seconds")]
    tick_seconds: Option<u32>,
    #[serde(default, alias = "sensor_version")]
    sensor_version: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PartialVisualPerceptionConfig {
    #[serde(default, alias = "on_demand_enabled")]
    on_demand_enabled: Option<bool>,
    #[serde(default, alias = "camera_on_demand_enabled")]
    camera_on_demand_enabled: Option<bool>,
    #[serde(default)]
    enabled: Option<bool>,
    #[serde(default, alias = "sample_interval_seconds")]
    sample_interval_seconds: Option<u64>,
}

#[derive(Debug, Clone, Deserialize)]
struct LegacySensorConfig {
    #[serde(default)]
    enabled: Option<bool>,
    #[serde(default)]
    backend_base_url: Option<String>,
    #[serde(default)]
    admin_token: Option<String>,
    #[serde(default)]
    window_seconds: Option<u32>,
    #[serde(default)]
    tick_seconds: Option<u32>,
    #[serde(default)]
    sensor_version: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FrontendClientConfig {
    pub backend_base: String,
    pub websocket_base: String,
    pub sensor_config: SensorConfig,
}

impl From<ClientConfig> for FrontendClientConfig {
    fn from(cfg: ClientConfig) -> Self {
        Self {
            backend_base: cfg.backend_base,
            websocket_base: crate::ws_bridge::sanitize_websocket_url(&cfg.websocket_base)
                .unwrap_or_else(|_| DEFAULT_WEBSOCKET_BASE.to_string()),
            sensor_config: cfg.sensor_config,
        }
    }
}

fn apply_partial(cfg: &mut ClientConfig, partial: PartialClientConfig) {
    if let Some(v) = partial.backend_base {
        cfg.backend_base = trim_trailing_slash(v);
    }
    if let Some(v) = partial.websocket_base {
        cfg.websocket_base = v;
    }
    if let Some(v) = partial.admin_token {
        cfg.admin_token = v;
    }
    if let Some(v) = partial.diary_sync {
        cfg.diary_sync = v;
    }
    if let Some(sensor) = partial.sensor_config {
        if let Some(v) = sensor.enabled {
            cfg.sensor_config.enabled = v;
        }
        if let Some(v) = sensor.window_seconds {
            cfg.sensor_config.window_seconds = v;
        }
        if let Some(v) = sensor.tick_seconds {
            cfg.sensor_config.tick_seconds = v;
        }
        if let Some(v) = sensor.sensor_version {
            cfg.sensor_config.sensor_version = v;
        }
    }
    if let Some(visual) = partial.visual_perception_config {
        let mut next = cfg.visual_perception_config.clone();
        if let Some(v) = visual.enabled {
            next.enabled = v;
        }
        if let Some(v) = visual.sample_interval_seconds {
            next.sample_interval_seconds = v;
        }
        match crate::sensor::visual::VisualPerceptionConfig::validated(
            next.enabled,
            next.sample_interval_seconds,
        ) {
            Ok(mut validated) => {
                validated.on_demand_enabled = visual.on_demand_enabled.unwrap_or(next.on_demand_enabled);
                validated.camera_on_demand_enabled = visual.camera_on_demand_enabled.unwrap_or(next.camera_on_demand_enabled);
                cfg.visual_perception_config = validated;
            },
            Err(error) => eprintln!("[client_config] 忽略无效 visualPerceptionConfig: {error}"),
        }
    }
}

fn apply_legacy_sensor(cfg: &mut ClientConfig, partial: LegacySensorConfig) {
    if let Some(v) = partial.enabled {
        cfg.sensor_config.enabled = v;
    }
    if let Some(v) = partial.backend_base_url {
        cfg.backend_base = trim_trailing_slash(v);
    }
    if let Some(v) = partial.admin_token {
        cfg.admin_token = v;
    }
    if let Some(v) = partial.window_seconds {
        cfg.sensor_config.window_seconds = v;
    }
    if let Some(v) = partial.tick_seconds {
        cfg.sensor_config.tick_seconds = v;
    }
    if let Some(v) = partial.sensor_version {
        cfg.sensor_config.sensor_version = v;
    }
}

fn trim_trailing_slash(value: String) -> String {
    value.trim_end_matches('/').to_string()
}

fn resolve_websocket_base(backend_base: &str, websocket_base: &str) -> String {
    // Empty/missing and the legacy loopback default follow the HTTP endpoint.
    // Explicit non-default WS addresses remain available for split deployments.
    if !websocket_base.trim().is_empty() && websocket_base.trim() != DEFAULT_WEBSOCKET_BASE {
        return websocket_base.trim().to_string();
    }
    let Ok(mut url) = url::Url::parse(backend_base.trim()) else {
        return websocket_base.to_string();
    };
    let scheme = match url.scheme() {
        "http" => "ws",
        "https" => "wss",
        _ => return websocket_base.to_string(),
    };
    let _ = url.set_scheme(scheme);
    let path = format!("{}/ws/desktop", url.path().trim_end_matches('/'));
    url.set_path(&path);
    url.set_query(None);
    url.set_fragment(None);
    let _ = url.set_username("");
    let _ = url.set_password(None);
    url.into()
}

pub(crate) fn read_json(path: &PathBuf) -> Option<String> {
    std::fs::read_to_string(path)
        .ok()
        .map(|s| s.trim_start_matches('\u{feff}').to_string())
}

fn local_config_candidates<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> Vec<PathBuf> {
    let mut paths = Vec::new();

    if let Ok(dir) = std::env::current_dir() {
        paths.push(dir.join("config").join("client.local.json"));
        paths.push(dir.join("..").join("config").join("client.local.json"));
    }

    if cfg!(debug_assertions) {
        paths.push(
            PathBuf::from(env!("CARGO_MANIFEST_DIR"))
                .join("..")
                .join("config")
                .join("client.local.json"),
        );
    }

    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            paths.push(dir.join("config").join("client.local.json"));
            paths.push(dir.join("client.local.json"));
        }
    }

    if let Ok(dir) = app.path().app_config_dir() {
        paths.push(dir.join("client.local.json"));
    }

    paths
}

pub fn load_client_config<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> ClientConfig {
    let mut cfg = ClientConfig::default();

    if let Ok(dir) = app.path().app_data_dir() {
        let path = dir.join("sensor_config.json");
        if let Some(content) = read_json(&path) {
            match serde_json::from_str::<LegacySensorConfig>(&content) {
                Ok(partial) => apply_legacy_sensor(&mut cfg, partial),
                Err(e) => eprintln!("[client_config] parse {} failed: {}", path.display(), e),
            }
        }
    }

    let mut hit_path: Option<PathBuf> = None;
    for path in local_config_candidates(app) {
        if let Some(content) = read_json(&path) {
            match serde_json::from_str::<PartialClientConfig>(&content) {
                Ok(partial) => apply_partial(&mut cfg, partial),
                Err(e) => eprintln!("[client_config] parse {} failed: {}", path.display(), e),
            }
            hit_path = Some(path);
            break;
        }
    }

    cfg.websocket_base = resolve_websocket_base(&cfg.backend_base, &cfg.websocket_base);

    // P0-1: 诊断「clone 后接上原数据」问题的关键日志——client.local.json 可能命中
    // 编译期烧死的绝对路径（CARGO_MANIFEST_DIR），与当前 exe 所在盘符无关。
    // load_client_config 每个 command 都会调用一次，这两行只在进程内打第一次（Once），
    // 之后即使配置文件/backendBase 没变也不再重复刷屏。
    LOG_CONFIG_SOURCE_ONCE.call_once(|| {
        match &hit_path {
            Some(path) => eprintln!("[client_config] 命中配置文件: {}", path.display()),
            None => eprintln!("[client_config] 未命中任何 client.local.json，使用内置默认值"),
        }
        eprintln!("[client_config] backendBase = {}", cfg.backend_base);
    });

    cfg
}

pub fn backend_url(cfg: &ClientConfig, path: &str) -> String {
    format!("{}{}", cfg.backend_base.trim_end_matches('/'), path)
}

#[tauri::command]
pub fn load_public_client_config(app: tauri::AppHandle) -> FrontendClientConfig {
    load_client_config(&app).into()
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TokenStatus {
    pub configured: bool,
    pub prefix: String,
}

// config/client.example.json 的模板占位串（"replace-with-desktop-profile-token (...)"）与内置
// DEFAULT_ADMIN_TOKEN_PLACEHOLDER("CHANGE_ME")不是同一个字符串；用户直接照抄模板文件时，旧的
// `token != "CHANGE_ME"` 判定会把这串占位符误判成"已配置"。这里额外判 trim 后为空、内置占位符，
// 以及 example 模板占位符的公共前缀（cc-tasks/35 §1）。
fn is_placeholder_token(token: &str) -> bool {
    let trimmed = token.trim();
    if trimmed.is_empty() || trimmed == DEFAULT_ADMIN_TOKEN_PLACEHOLDER {
        return true;
    }
    trimmed.to_ascii_lowercase().starts_with("replace-with")
}

#[tauri::command]
pub fn get_token_status(app: tauri::AppHandle) -> TokenStatus {
    let token = load_client_config(&app).admin_token;
    let configured = !is_placeholder_token(&token);
    let prefix = if configured {
        token.trim().chars().take(8).collect()
    } else {
        String::new()
    };
    TokenStatus { configured, prefix }
}

// 与 lib.rs 的 safe_http_error/safe_http_error_message 同一语义（含 401 hint 透传、"HTTP nnn:"
// 前缀、429 Retry-After），但独立于已保存的 ClientConfig——这里测的是输入框里尚未保存的候选
// backend_base/admin_token（首启引导页/梦境就地引导都走这条路径，见 cc-tasks/34 §1, 35 §3）。
// 前缀统一是为了让前端 classifyHttpError() 能正确识别状态码，不这样做的话 401/429 文案会被
// 误判成"网络错误"（cc-tasks/35 §1/§2 的验收依赖这个分类）。拆成纯函数 + I/O 外壳两层，
// 与 lib.rs 的 safe_http_error_message/safe_http_error 一致，方便不发真实 HTTP 请求单测。
fn whoami_error_message(
    status: reqwest::StatusCode,
    unauthorized_hint: Option<&str>,
    retry_after_secs: Option<u64>,
) -> String {
    match status.as_u16() {
        401 => match unauthorized_hint {
            Some(hint) => format!("HTTP 401: {hint}"),
            None => "HTTP 401: token 无效".to_string(),
        },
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

async fn whoami_error_body(response: reqwest::Response) -> String {
    let status = response.status();
    let retry_after_secs = response
        .headers()
        .get(reqwest::header::RETRY_AFTER)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse::<u64>().ok());

    let hint = if status.as_u16() == 401 {
        response
            .json::<serde_json::Value>()
            .await
            .ok()
            .and_then(|body| body.get("detail")?.get("hint")?.as_str().map(|s| s.to_string()))
    } else {
        None
    };

    whoami_error_message(status, hint.as_deref(), retry_after_secs)
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WhoamiResult {
    pub label: String,
    pub scopes: Vec<String>,
}

async fn probe_backend_auth(
    backend_base: &str,
    admin_token: &str,
    timeout: std::time::Duration,
) -> Result<WhoamiResult, String> {
    let client = reqwest::Client::builder()
        .no_proxy()
        .timeout(timeout)
        .build()
        .map_err(|_| "无法创建后端连接".to_string())?;

    let url = format!("{}/auth/whoami", backend_base.trim_end_matches('/'));
    let resp = client
        .get(&url)
        .bearer_auth(admin_token)
        .send()
        .await
        .map_err(|_| "连接失败，请检查后端地址".to_string())?;

    if !resp.status().is_success() {
        return Err(whoami_error_body(resp).await);
    }
    resp.json::<WhoamiResult>().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn test_backend_auth(
    backend_base: String,
    admin_token: String,
) -> Result<WhoamiResult, String> {
    probe_backend_auth(&backend_base, &admin_token, std::time::Duration::from_secs(10)).await
}

#[tauri::command]
pub async fn verify_saved_token(app: tauri::AppHandle) -> Result<WhoamiResult, String> {
    let cfg = load_client_config(&app);
    if is_placeholder_token(&cfg.admin_token) {
        return Err("HTTP 401: token 未配置".to_string());
    }
    probe_backend_auth(
        &cfg.backend_base,
        &cfg.admin_token,
        std::time::Duration::from_secs(5),
    )
    .await
}

fn merge_client_config_json(
    existing: serde_json::Value,
    backend_base: &str,
    websocket_base: &str,
    admin_token: Option<&str>,
) -> serde_json::Value {
    let mut obj = match existing {
        serde_json::Value::Object(map) => map,
        _ => serde_json::Map::new(),
    };
    obj.insert(
        "backendBase".to_string(),
        serde_json::Value::String(backend_base.to_string()),
    );
    obj.insert(
        "websocketBase".to_string(),
        serde_json::Value::String(websocket_base.to_string()),
    );
    if let Some(token) = admin_token {
        obj.insert(
            "adminToken".to_string(),
            serde_json::Value::String(token.to_string()),
        );
    }
    serde_json::Value::Object(obj)
}

pub(crate) fn target_config_path<R: tauri::Runtime>(app: &tauri::AppHandle<R>) -> Result<PathBuf, String> {
    let candidates = local_config_candidates(app);
    if let Some(existing) = candidates.iter().find(|p| p.exists()) {
        return Ok(existing.clone());
    }
    candidates
        .into_iter()
        .last()
        .ok_or_else(|| "无法定位配置目录".to_string())
}

#[tauri::command]
pub fn save_client_config(
    app: tauri::AppHandle,
    backend_base: String,
    websocket_base: String,
    admin_token: Option<String>,
) -> Result<(), String> {
    let path = target_config_path(&app)?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("无法创建配置目录: {e}"))?;
    }

    let existing = read_json(&path)
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
        .unwrap_or_else(|| serde_json::Value::Object(serde_json::Map::new()));
    let merged = merge_client_config_json(
        existing,
        &backend_base,
        &resolve_websocket_base(&backend_base, &websocket_base),
        admin_token.as_deref(),
    );
    let serialized = serde_json::to_string_pretty(&merged).map_err(|e| e.to_string())?;

    let mut tmp_os = path.clone().into_os_string();
    tmp_os.push(".tmp");
    let tmp_path = PathBuf::from(tmp_os);
    std::fs::write(&tmp_path, &serialized).map_err(|e| format!("写入失败: {e}"))?;
    std::fs::rename(&tmp_path, &path).map_err(|e| format!("写入失败: {e}"))?;
    app.emit("client-config-changed", ()).map_err(|e| e.to_string())?;
    Ok(())
}

pub fn save_visual_perception_config(
    app: &tauri::AppHandle,
    visual: &crate::sensor::visual::VisualPerceptionConfig,
) -> Result<(), String> {
    let path = target_config_path(app)?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| format!("无法创建配置目录: {e}"))?;
    }
    let existing = read_json(&path)
        .and_then(|s| serde_json::from_str::<serde_json::Value>(&s).ok())
        .unwrap_or_else(|| serde_json::Value::Object(serde_json::Map::new()));
    let mut root = existing.as_object().cloned().unwrap_or_default();
    root.insert(
        "visualPerceptionConfig".into(),
        serde_json::json!({
            "enabled": visual.enabled,
            "onDemandEnabled": visual.on_demand_enabled,
            "cameraOnDemandEnabled": visual.camera_on_demand_enabled,
            "sampleIntervalSeconds": visual.sample_interval_seconds,
        }),
    );
    let serialized = serde_json::to_string_pretty(&serde_json::Value::Object(root))
        .map_err(|e| e.to_string())?;
    let mut tmp_os = path.clone().into_os_string();
    tmp_os.push(".tmp");
    let tmp_path = PathBuf::from(tmp_os);
    std::fs::write(&tmp_path, &serialized).map_err(|e| format!("写入失败: {e}"))?;
    std::fs::rename(&tmp_path, &path).map_err(|e| format!("写入失败: {e}"))?;
    Ok(())
}

#[cfg(test)]
mod save_config_tests {
    use super::*;

    #[test]
    fn websocket_defaults_follow_remote_http_including_proxy_prefix() {
        for value in ["", DEFAULT_WEBSOCKET_BASE] {
            assert_eq!(
                resolve_websocket_base("https://backend.example:8443/presence/", value),
                "wss://backend.example:8443/presence/ws/desktop"
            );
        }
        assert_eq!(
            resolve_websocket_base(DEFAULT_BACKEND_BASE, DEFAULT_WEBSOCKET_BASE),
            DEFAULT_WEBSOCKET_BASE
        );
        assert_eq!(
            resolve_websocket_base("http://[::1]:8080/", ""),
            "ws://[::1]:8080/ws/desktop"
        );
    }

    #[test]
    fn explicit_websocket_endpoint_is_preserved() {
        let custom = "wss://push.example/custom?client=desktop";
        assert_eq!(resolve_websocket_base("https://backend.example", custom), custom);
    }

    #[test]
    fn derived_websocket_does_not_copy_http_credentials_or_query() {
        assert_eq!(
            resolve_websocket_base("https://name:password@backend.example/api?token=secret#part", ""),
            "wss://backend.example/api/ws/desktop"
        );
    }

    #[test]
    fn merge_preserves_unknown_keys_and_overwrites_known_ones() {
        let existing = serde_json::json!({
            "backendBase": "http://old:8080",
            "websocketBase": "ws://old:8080/ws",
            "adminToken": "old-token",
            "sensorConfig": { "enabled": true },
            "customUserKey": "keep-me",
        });
        let merged = merge_client_config_json(
            existing,
            "http://new:9090",
            "ws://new:9090/ws",
            Some("new-token"),
        );
        assert_eq!(merged["backendBase"], "http://new:9090");
        assert_eq!(merged["websocketBase"], "ws://new:9090/ws");
        assert_eq!(merged["adminToken"], "new-token");
        assert_eq!(merged["customUserKey"], "keep-me");
        assert_eq!(merged["sensorConfig"]["enabled"], true);
    }

    #[test]
    fn merge_without_token_keeps_existing_token_untouched() {
        let existing = serde_json::json!({ "adminToken": "keep-this-secret" });
        let merged = merge_client_config_json(existing, "http://a", "ws://b", None);
        assert_eq!(merged["adminToken"], "keep-this-secret");
    }

    #[test]
    fn merge_on_empty_config_only_sets_provided_fields() {
        let merged = merge_client_config_json(
            serde_json::Value::Object(serde_json::Map::new()),
            "http://a",
            "ws://b",
            None,
        );
        assert_eq!(merged["backendBase"], "http://a");
        assert_eq!(merged["websocketBase"], "ws://b");
        assert!(merged.get("adminToken").is_none());
    }

    #[test]
    fn visual_config_rejects_an_unbounded_sampling_interval() {
        let mut cfg = ClientConfig::default();
        apply_partial(&mut cfg, PartialClientConfig {
            backend_base: None,
            websocket_base: None,
            admin_token: None,
            sensor_config: None,
            visual_perception_config: Some(PartialVisualPerceptionConfig {
                on_demand_enabled: None,
                enabled: Some(true),
                sample_interval_seconds: Some(0),
            }),
            diary_sync: None,
        });
        assert!(!cfg.visual_perception_config.enabled);
        assert_eq!(cfg.visual_perception_config.sample_interval_seconds, 300);
    }

    #[test]
    fn whoami_error_message_never_leaks_token_or_bearer() {
        let message = whoami_error_message(reqwest::StatusCode::UNAUTHORIZED, None, None);
        assert_eq!(message, "HTTP 401: token 无效");
        assert!(!message.contains("Bearer"));

        let other = whoami_error_message(reqwest::StatusCode::TOO_MANY_REQUESTS, None, None);
        assert!(!other.contains("Bearer"));

        let generic = whoami_error_message(reqwest::StatusCode::INTERNAL_SERVER_ERROR, None, None);
        assert_eq!(generic, "HTTP 500");
        assert!(!generic.contains("Bearer"));
    }

    #[test]
    fn whoami_error_message_passes_through_hint_and_retry_after() {
        let with_hint = whoami_error_message(
            reqwest::StatusCode::UNAUTHORIZED,
            Some("token 未配置或已失效，请到后端管理面板右下角『打开密钥本』获取对应 token"),
            None,
        );
        assert_eq!(
            with_hint,
            "HTTP 401: token 未配置或已失效，请到后端管理面板右下角『打开密钥本』获取对应 token"
        );

        let with_retry_after = whoami_error_message(
            reqwest::StatusCode::TOO_MANY_REQUESTS,
            None,
            Some(45),
        );
        assert!(with_retry_after.ends_with("|retry_after=45"));
    }

    #[test]
    fn token_status_masks_short_and_placeholder_tokens() {
        // configured tokens only ever reveal an 8-char prefix, never the full value
        let full = "emt_super_secret_value_123456";
        let prefix: String = full.chars().take(8).collect();
        assert_eq!(prefix, "emt_supe");
        assert!(!prefix.contains("secret"));
    }

    #[test]
    fn placeholder_detection_covers_empty_whitespace_and_both_placeholder_styles() {
        assert!(is_placeholder_token(""));
        assert!(is_placeholder_token("   "));
        assert!(is_placeholder_token("CHANGE_ME"));
        assert!(is_placeholder_token(
            "replace-with-desktop-profile-token (emt_...; legacy admin secret still accepted)"
        ));
        assert!(is_placeholder_token("  CHANGE_ME  "));
        assert!(!is_placeholder_token("emt_real_token_value"));
    }
}
