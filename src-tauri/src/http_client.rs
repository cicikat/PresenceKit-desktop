//! HTTP client construction, session authorization and error mapping
//! for backend requests (split from lib.rs, Phase 1).

pub fn http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .no_proxy()
        .timeout(std::time::Duration::from_secs(15))
        .build()
        .map_err(|_| "无法创建后端连接".to_string())
}

// LLM-backed endpoints (chat, wake, dream chat/enter/exit) may wait >10s for inference.
pub fn llm_http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .no_proxy()
        .timeout(std::time::Duration::from_secs(120))
        .build()
        .map_err(|_| "无法创建后端连接".to_string())
}

// Owner turns include OCR and multiple tool calls. Bound connection setup separately
// from the complete turn; ordinary polling and other LLM endpoints keep their budgets.
pub fn chat_http_client() -> Result<reqwest::Client, String> {
    reqwest::Client::builder()
        .no_proxy()
        .connect_timeout(std::time::Duration::from_secs(15))
        .timeout(std::time::Duration::from_secs(600))
        .build()
        .map_err(|_| "无法创建后端连接".to_string())
}

pub fn authorized_request(
    cfg: &crate::client_config::ClientConfig,
    request: reqwest::RequestBuilder,
) -> reqwest::RequestBuilder {
    request.bearer_auth(&cfg.admin_token)
}

pub fn connection_key(cfg: &crate::client_config::ClientConfig) -> String {
    use std::hash::{Hash, Hasher};
    let mut hash = std::collections::hash_map::DefaultHasher::new();
    (&cfg.backend_base, &cfg.admin_token).hash(&mut hash);
    format!("{:016x}", hash.finish())
}

pub fn session_request(cfg: &crate::client_config::ClientConfig, request: reqwest::RequestBuilder,
    session_id: &str, key: &str) -> Result<reqwest::RequestBuilder, String> {
    if session_id.is_empty() || connection_key(cfg) != key {
        return Err("CHAT_NOT_EXECUTED".into());
    }
    Ok(authorized_request(cfg, request).header("X-Presence-Session", session_id))
}

// 401 = token 无效；403 = token 有效但 scope 不足（后端语义，见 docs/security.md）。
// 403 的 detail 里含所需 scope，可以展示给用户；401/403 文案均不得包含 token 值。
// 401 的 detail 现为结构化 {"message":..., "hint":...}（后端 Brief 93 §6），hint 指引去管理
// 面板「打开密钥本」取 token；旧后端仍可能只回纯字符串或缺失该字段，此时落回本地兜底文案
// （cc-tasks/34 §2）。429 响应可能带 Retry-After 头，前端指数退避优先遵守它（cc-tasks/35 §2）。
pub fn safe_http_error_message(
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

/// Extract whatever structured fields a backend error body actually has
/// (new envelope `{"error": {...}}` or legacy `{"detail": {...}}`) and render
/// them as the pipe suffix the frontend parses: `|code=..|retryable=..|message=..`.
/// Fields are preserved independently — a detail carrying only a code must
/// not be dropped for lacking a message (E0-05).  Only safe fields cross:
/// never a token, stack or raw body.
pub fn structured_error_suffix(body: &serde_json::Value) -> Option<String> {
    let obj = body
        .get("error")
        .filter(|v| v.is_object())
        .or_else(|| body.get("detail").filter(|v| v.is_object()))?;
    let code = obj.get("code").and_then(|v| v.as_str());
    let message = obj
        .get("message")
        .and_then(|v| v.as_str())
        .filter(|s| !s.contains('|'));
    let retryable = obj.get("retryable").and_then(|v| v.as_bool());
    if code.is_none() && message.is_none() && retryable.is_none() {
        return None;
    }
    let mut out = String::new();
    if let Some(code) = code {
        out.push_str(&format!("|code={code}"));
    }
    if let Some(retryable) = retryable {
        out.push_str(&format!("|retryable={retryable}"));
    }
    if let Some(message) = message {
        out.push_str(&format!("|message={message}"));
    }
    Some(out)
}

pub async fn safe_http_error(response: reqwest::Response) -> String {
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
            }
            if let Some(suffix) = structured_error_suffix(&body) {
                return format!("HTTP {}{}", status.as_u16(), suffix);
            }
        }
    } else if status.as_u16() >= 400 {
        // E0-05: every other error status (incl. 500) also keeps whatever
        // structured code/message/retryable the backend supplied, instead of
        // collapsing to a bare "HTTP 500".
        if let Ok(body) = response.json::<serde_json::Value>().await {
            if status.as_u16() != 401 && status.as_u16() != 403 {
                if let Some(suffix) = structured_error_suffix(&body) {
                    let mut rendered = format!("HTTP {}{}", status.as_u16(), suffix);
                    if let Some(secs) = retry_after_secs {
                        rendered.push_str(&format!("|retry_after={secs}"));
                    }
                    return rendered;
                }
            } else if let Some(detail) = body.get("detail") {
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

pub async fn require_success(response: reqwest::Response) -> Result<reqwest::Response, String> {
    if response.status().is_success() {
        Ok(response)
    } else {
        Err(safe_http_error(response).await)
    }
}
