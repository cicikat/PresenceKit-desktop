//! Theme / layout / Design Mod / Room / Live2D listing and read commands
//! (split from lib.rs, Phase 1).
use crate::*;

#[tauri::command]
pub fn list_dream_fonts(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let font_dir = dream_fonts_dir(&app)?;
    list_dream_fonts_in_dir(&font_dir)
}

#[tauri::command]
pub fn list_themes(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    let theme_dir = themes_dir(&app)?;
    list_themes_in_dir(&theme_dir)
}

#[tauri::command]
pub fn read_theme_css(app: tauri::AppHandle, id: String, file: String) -> Result<String, String> {
    read_theme_css_in_dir(&themes_dir(&app)?, &id, &file)
}

#[tauri::command]
pub fn list_layouts(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    list_layouts_in_dir(&layouts_dir(&app)?)
}

#[tauri::command]
pub fn read_layout_css(app: tauri::AppHandle, id: String, file: String) -> Result<String, String> {
    read_layout_css_in_dir(&layouts_dir(&app)?, &id, &file)
}

#[tauri::command]
pub fn list_design_mods(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    list_design_mods_in_dir(&design_mods_dir(&app)?)
}

#[tauri::command]
pub fn read_design_mod_file(app: tauri::AppHandle, id: String, file: String) -> Result<String, String> {
    read_design_mod_file_in_dir(&design_mods_dir(&app)?, &id, &file)
}

#[tauri::command]
pub fn read_design_mod_asset(app: tauri::AppHandle, id: String, file: String) -> Result<serde_json::Value, String> {
    let path = canonical_design_mod_file(&design_mods_dir(&app)?, &id, &file)?;
    let bytes = fs::read(&path).map_err(|error| format!("无法读取设计 Mod 资源: {error}"))?;
    if bytes.len() > 10 * 1024 * 1024 { return Err("设计 Mod 资源超过 10MB 限制".to_string()); }
    Ok(serde_json::json!({
        "mime": design_mod_mime(&file),
        "base64": base64::engine::general_purpose::STANDARD.encode(bytes),
    }))
}

#[tauri::command]
pub fn room_assets_location(app: tauri::AppHandle) -> Result<String, String> {
    room_live_dir(&app, "character")?
        .parent().map(|path| path.display().to_string())
        .ok_or_else(|| "无法定位 room 目录".to_string())
}

#[tauri::command]
pub fn read_room_asset(app: tauri::AppHandle, kind: String, file_name: String) -> Result<String, String> {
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
    if real.parent() != Some(real_dir.as_path()) || !real.is_file()
        || !real.extension().is_some_and(|e| e.eq_ignore_ascii_case("glb")) {
        return Err("GLB 必须位于模型目录内".to_string());
    }
    if fs::metadata(&real).map_err(|e| e.to_string())?.len() > 200 * 1024 * 1024 {
        return Err("GLB 文件超过 200MB 上限".to_string());
    }
    // Grant only this validated GLB, not every similarly named room directory.
    app.asset_protocol_scope().allow_file(&real).map_err(|e| e.to_string())?;
    Ok(real.display().to_string())
}

/// CA-06 sidecar: `<model>.materials.json`.
#[tauri::command]
pub fn read_room_material_config(app: tauri::AppHandle, file_name: String) -> Result<Option<String>, String> {
    read_character_sidecar(&app, &file_name, "materials")
}

/// Scene sidecar: `<model>.materials.json` next to a scene GLB.
#[tauri::command]
pub fn read_room_scene_material_config(app: tauri::AppHandle, file_name: String) -> Result<Option<String>, String> {
    read_sidecar_for(&app, "scene", &file_name, "materials")
}

#[tauri::command]
pub fn read_room_screen_config(app: tauri::AppHandle, file_name: String) -> Result<Option<String>, String> {
    let dir = screen_asset_dir(&app, &file_name)?;
    let name = format!("{}.screen.json", &file_name[..file_name.len()-4]);
    bounded_screen_file(&dir, &name, 256*1024)?.map(|b| String::from_utf8(b).map_err(|e| e.to_string())).transpose()
}

#[tauri::command]
pub fn read_room_screen_map(app: tauri::AppHandle, file_name: String, map_name: String) -> Result<Option<String>, String> {
    if !plain_screen_name(&map_name, ".png") { return Err("invalid screen image name".into()); }
    let dir = screen_asset_dir(&app, &file_name)?;
    let Some(bytes) = bounded_screen_file(&dir, &map_name, 12*1024*1024)? else { return Ok(None); };
    if !bytes.starts_with(b"\x89PNG\r\n\x1a\n") || bytes.len() < 24 || &bytes[12..16] != b"IHDR" { return Err("invalid screen PNG".into()); }
    Ok(Some(format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes))))
}

/// CA-04 sidecar: `<model>.expressions.json`.
#[tauri::command]
pub fn read_room_expression_config(app: tauri::AppHandle, file_name: String) -> Result<Option<String>, String> {
    read_character_sidecar(&app, &file_name, "expressions")
}

/// CA-06 Toon maps: a PNG beside the character GLB (same live-then-bundled order), returned as a
/// data URL. Both names must be a single plain component; the resolved file must stay inside the
/// character directory (no symlink escape) and is capped at 12MB.
#[tauri::command]
pub fn read_room_material_map(app: tauri::AppHandle, file_name: String, map_name: String) -> Result<Option<String>, String> {
    read_room_material_map_for(app, "character", file_name, map_name)
}

/// Scene variant of `read_room_material_map` (scene directory lookup).
#[tauri::command]
pub fn read_room_scene_material_map(app: tauri::AppHandle, file_name: String, map_name: String) -> Result<Option<String>, String> {
    read_room_material_map_for(app, "scene", file_name, map_name)
}

/// CA-05 motion clip file: `<character dir>/motions/<name>.glb`, live-then-bundled. Single plain
/// component, resolved path must stay inside the motions directory, 20MB cap. Not listed as a character.
#[tauri::command]
pub fn read_room_motion_file(app: tauri::AppHandle, motion_name: String) -> Result<Option<String>, String> {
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
        if real.parent() != Some(real_dir.as_path()) || !real.is_file()
            || !real.extension().is_some_and(|e| e.eq_ignore_ascii_case("glb")) {
            return Err("动作文件必须位于 motions 目录内".to_string());
        }
        let meta = fs::metadata(&real).map_err(|e| format!("读取动作文件失败: {e}"))?;
        if meta.len() > 20 * 1024 * 1024 { return Err("动作文件超过 20MB".to_string()); }
        app.asset_protocol_scope().allow_file(&real).map_err(|e| e.to_string())?;
        return Ok(Some(real.display().to_string()));
    }
    Ok(None)
}

/// CA-05 sidecar: `<model>.motions.json`.
#[tauri::command]
pub fn read_room_motion_config(app: tauri::AppHandle, file_name: String) -> Result<Option<String>, String> {
    read_character_sidecar(&app, &file_name, "motions")
}

/// Shared catalog; fixed name, canonical containment, bounded UTF-8 JSON. No backend request.
#[tauri::command]
pub fn read_shared_motion_config(app: tauri::AppHandle) -> Result<Option<String>, String> {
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
pub fn list_room_assets(app: tauri::AppHandle, kind: String) -> Result<serde_json::Value, String> {
    if kind != "character" && kind != "scene" {
        return Err(format!("无效的 kind 参数 '{kind}'，仅接受 character|scene"));
    }
    let mut assets = Vec::new();
    let mut dirs = vec![room_live_dir(&app, &kind)?];
    if let Ok(dir) = room_assets_dir(&app, &kind) {
        if dir != dirs[0] { dirs.push(dir); }
    }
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
pub fn list_room_props(app: tauri::AppHandle, category: Option<String>) -> Result<serde_json::Value, String> {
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

#[tauri::command]
pub fn list_live2d_models(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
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
