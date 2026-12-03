use super::{local_config_candidates, read_json, resolve_websocket_base};
use std::path::PathBuf;
use tauri::{Emitter, Manager};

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

pub(crate) fn target_config_path<R: tauri::Runtime>(
    app: &tauri::AppHandle<R>,
) -> Result<PathBuf, String> {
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
    bridge: tauri::State<'_, crate::admin_bridge::AdminBridgeState>,
    backend_base: String,
    websocket_base: String,
    admin_token: Option<String>,
) -> Result<(), String> {
    crate::admin_bridge::stop_bridge(&bridge);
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
    app.emit("client-config-changed", ())
        .map_err(|e| e.to_string())?;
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
mod tests {
    use super::*;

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
}
