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
