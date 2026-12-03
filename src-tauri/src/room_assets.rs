//! Room / Live2D asset paths and bounded reads (split from lib.rs, Phase 1).
use crate::*;

pub fn room_assets_dir(app: &tauri::AppHandle, kind: &str) -> Result<PathBuf, String> {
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

pub fn room_live_dir(app: &tauri::AppHandle, kind: &str) -> Result<PathBuf, String> {
    if cfg!(debug_assertions) {
        return Ok(PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .parent().ok_or_else(|| "无法定位项目根目录".to_string())?
            .join("public").join("room").join(kind));
    }
    app.path().app_local_data_dir()
        .map(|dir| dir.join("room").join(kind))
        .map_err(|e| format!("无法定位本机 room 目录: {e}"))
}

/// Sidecar JSON next to a room GLB (`<model>.<kind>.json`), same live-then-bundled order.
/// Returns None when absent. The file is data only; the client validates it before use.
pub fn read_character_sidecar(app: &tauri::AppHandle, file_name: &str, kind: &str) -> Result<Option<String>, String> {
    read_sidecar_for(app, "character", file_name, kind)
}

/// Generic sidecar lookup for `character` or `scene` room assets.
pub fn read_sidecar_for(app: &tauri::AppHandle, asset_kind: &str, file_name: &str, kind: &str) -> Result<Option<String>, String> {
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

// TV screen assets are resolved from the selected model's origin, never mixed across installs.
pub fn screen_asset_dir(app: &tauri::AppHandle, file_name: &str) -> Result<PathBuf, String> {
    if !plain_screen_name(file_name, ".glb") { return Err("invalid screen model name".into()); }
    let live = room_live_dir(app, "character")?;
    let dir = if live.join(file_name).is_file() { live } else { room_assets_dir(app, "character")? };
    let real_dir = dir.canonicalize().map_err(|e| e.to_string())?;
    let model = dir.join(file_name).canonicalize().map_err(|e| e.to_string())?;
    if model.parent() != Some(real_dir.as_path()) { return Err("screen model path escape".into()); }
    Ok(real_dir)
}

pub fn plain_screen_name(name: &str, extension: &str) -> bool {
    !name.starts_with('.') && name.len() <= 128 && name.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-')) && name.to_ascii_lowercase().ends_with(extension)
}

pub fn bounded_screen_file(dir: &Path, name: &str, limit: u64) -> Result<Option<Vec<u8>>, String> {
    let path = dir.join(name);
    if !path.exists() { return Ok(None); }
    let real = path.canonicalize().map_err(|e| e.to_string())?;
    if real.parent() != Some(dir) { return Err("screen resource path escape".into()); }
    if fs::metadata(&real).map_err(|e| e.to_string())?.len() > limit { return Err("screen resource limit".into()); }
    let data = fs::read(real).map_err(|e| e.to_string())?;
    if data.len() as u64 > limit { return Err("screen resource limit".into()); }
    Ok(Some(data))
}

pub fn read_room_material_map_for(app: tauri::AppHandle, asset_kind: &str, file_name: String, map_name: String) -> Result<Option<String>, String> {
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

pub fn live2d_models_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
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
pub fn read_moc_version(moc_path: &Path) -> Option<u8> {
    fs::read(moc_path).ok()?.get(4).copied()
}
