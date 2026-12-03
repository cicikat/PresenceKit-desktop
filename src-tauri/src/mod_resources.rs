//! Theme / layout / Dream font / Design Mod resource paths: safety
//! validation and read-only file access (split from lib.rs, Phase 1).
use crate::*;

pub fn dream_fonts_dev_dir() -> Result<PathBuf, String> {
    Ok(PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .ok_or_else(|| "无法定位项目根目录".to_string())?
        .join("public")
        .join("fonts"))
}

pub fn dream_fonts_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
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

pub fn list_dream_fonts_in_dir(font_dir: &Path) -> Result<serde_json::Value, String> {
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

#[allow(dead_code)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ModBuildMode {
    Debug,
    Release,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ModResourceKind {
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
pub fn select_mod_resource_root(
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

pub fn resolve_mod_resource_dir(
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

pub fn mod_resource_dir(_app: &tauri::AppHandle, kind: ModResourceKind) -> Result<PathBuf, String> {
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

pub fn themes_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    mod_resource_dir(app, ModResourceKind::Themes)
}

pub fn list_themes_in_dir(theme_dir: &Path) -> Result<serde_json::Value, String> {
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

pub fn is_safe_theme_path_part(value: &str) -> bool {
    if value.is_empty() || value.contains('/') || value.contains('\\') || Path::new(value).is_absolute() {
        return false;
    }
    let mut components = Path::new(value).components();
    matches!(components.next(), Some(Component::Normal(_))) && components.next().is_none()
}

pub fn read_theme_css_in_dir(theme_dir: &Path, id: &str, file: &str) -> Result<String, String> {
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

pub fn layouts_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    mod_resource_dir(app, ModResourceKind::Layouts)
}

pub fn list_layouts_in_dir(layout_dir: &Path) -> Result<serde_json::Value, String> {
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

pub fn read_layout_css_in_dir(layout_dir: &Path, id: &str, file: &str) -> Result<String, String> {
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

pub fn design_mods_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    mod_resource_dir(app, ModResourceKind::DesignMods)
}

pub fn list_design_mods_in_dir(design_mod_dir: &Path) -> Result<serde_json::Value, String> {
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

pub fn is_safe_design_mod_file(value: &str) -> bool {
    if value.is_empty() || value.contains('\\') || Path::new(value).is_absolute() { return false; }
    let components: Vec<Component<'_>> = Path::new(value).components().collect();
    !components.is_empty() && components.iter().all(|component| matches!(component, Component::Normal(_)))
}

pub fn canonical_design_mod_file(design_mod_dir: &Path, id: &str, file: &str) -> Result<PathBuf, String> {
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

pub fn read_design_mod_file_in_dir(design_mod_dir: &Path, id: &str, file: &str) -> Result<String, String> {
    let path = canonical_design_mod_file(design_mod_dir, id, file)?;
    let metadata = fs::metadata(&path).map_err(|error| error.to_string())?;
    if metadata.len() > 10 * 1024 * 1024 { return Err("设计 Mod 文件超过 10MB 限制".to_string()); }
    fs::read_to_string(path).map_err(|_| "设计 Mod 文本文件无法按 UTF-8 读取".to_string())
}

pub fn design_mod_mime(file: &str) -> &'static str {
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
