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


#[test]
fn structured_suffix_preserves_partial_detail_fields() {
    // E0-05: only a code present — must survive without message/retryable.
    let body = serde_json::json!({"detail": {"code": "sandbox.worker_unavailable"}});
    assert_eq!(
        crate::http_client::structured_error_suffix(&body).as_deref(),
        Some("|code=sandbox.worker_unavailable")
    );
    let body = serde_json::json!({"detail": {"retryable": false}});
    assert_eq!(
        crate::http_client::structured_error_suffix(&body).as_deref(),
        Some("|retryable=false")
    );
}

#[test]
fn structured_suffix_reads_new_envelope_and_drops_absent_fields() {
    let body = serde_json::json!({"error": {"code": "llm.provider_unavailable", "message": "down", "retryable": true}});
    assert_eq!(
        crate::http_client::structured_error_suffix(&body).as_deref(),
        Some("|code=llm.provider_unavailable|retryable=true|message=down")
    );
    let body = serde_json::json!({"detail": "plain string"});
    assert_eq!(crate::http_client::structured_error_suffix(&body), None);
}
