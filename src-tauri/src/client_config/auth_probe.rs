// Backend token probe response mapping. This module keeps error sanitization and
// retry metadata interpretation separate from client config loading/persistence.
pub(super) fn whoami_error_message(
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

pub(super) async fn whoami_error_body(response: reqwest::Response) -> String {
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
            .and_then(|body| {
                body.get("detail")?
                    .get("hint")?
                    .as_str()
                    .map(|s| s.to_string())
            })
    } else {
        None
    };

    whoami_error_message(status, hint.as_deref(), retry_after_secs)
}
