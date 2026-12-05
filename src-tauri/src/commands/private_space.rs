//! Existing Reality memory summaries and the v5 today-moments projection.
use crate::*;

fn memory_url(base: &str, owner_id: &str, kind: &str) -> Result<reqwest::Url, String> {
    let mut url = reqwest::Url::parse(base).map_err(|_| "Invalid backend URL".to_string())?;
    url.path_segments_mut().map_err(|_| "Invalid backend URL".to_string())?
        .pop_if_empty().push("memory").push(owner_id).push(kind);
    Ok(url)
}

#[tauri::command]
pub async fn load_today_moments(app: tauri::AppHandle, session_id: String, connection_key: String, char_id: String) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let response = session_request(&cfg, http_client()?.get(backend_url(&cfg, "/moments/today")).query(&[("char_id", char_id)]), &session_id, &connection_key)?
        .send().await.map_err(|_| "CHAT_CONNECT_FAILED".to_string())?;
    require_success(response).await?.json().await.map_err(|_| "CHAT_RESPONSE_UNREADABLE".to_string())
}

#[tauri::command]
pub async fn load_private_memories(app: tauri::AppHandle, session_id: String, connection_key: String, owner_id: String, char_id: String) -> Result<serde_json::Value, String> {
    let cfg = load_client_config(&app);
    let client = http_client()?;
    let mut result = serde_json::Map::new();
    for (kind, list, key) in [("mid-term", "events", "mid_term"), ("episodic", "entries", "episodic")] {
        let url = memory_url(&cfg.backend_base, &owner_id, kind)?;
        let response = session_request(&cfg, client.get(url).query(&[("char_id", &char_id)]), &session_id, &connection_key)?
            .send().await.map_err(|_| "CHAT_CONNECT_FAILED".to_string())?;
        let data: serde_json::Value = require_success(response).await?.json().await.map_err(|_| "CHAT_RESPONSE_UNREADABLE".to_string())?;
        let rows = data.get(list).and_then(|value| value.as_array()).ok_or("CHAT_RESPONSE_UNREADABLE")?;
        // Only summary + identity/time cross IPC; never expose emotion/raw-fact payloads.
        let projection: Vec<_> = rows.iter().map(|row| {
            let mut clean = serde_json::Map::new();
            for field in ["id", "mid_id", "summary", "narrative_summary", "occurred_at", "ts", "timestamp"] {
                if let Some(value) = row.get(field) { clean.insert(field.into(), value.clone()); }
            }
            serde_json::Value::Object(clean)
        }).collect();
        result.insert(key.into(), serde_json::Value::Array(projection));
    }
    Ok(serde_json::Value::Object(result))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn owner_is_one_path_segment_and_proxy_prefix_is_preserved() {
        let url = memory_url("https://example.com/api/", "a/b ?", "mid-term").unwrap();
        assert_eq!(url.path(), "/api/memory/a%2Fb%20%3F/mid-term");
    }
}
