use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};
use tauri::WebviewWindow;

#[cfg(windows)]
mod windows_host;

type PreviewResult<T> = Result<T, &'static str>;
type Files = BTreeMap<String, String>;

#[derive(Default, Clone)]
pub(crate) struct PreviewState {
    #[cfg(windows)]
    inner: windows_host::Registry,
}

#[derive(Deserialize, Serialize)]
#[serde(tag = "op", rename_all = "lowercase", deny_unknown_fields)]
pub(crate) enum InputEvent {
    Frame {},
    Click { x: i32, y: i32 },
    Wheel { x: i32, y: i32, dy: i32 },
    Key { key: String },
}

impl InputEvent {
    fn allowed(&self, width: u32, height: u32) -> bool {
        let point =
            |x: i32, y: i32| (0..width as i32).contains(&x) && (0..height as i32).contains(&y);
        match self {
            Self::Frame {} => true,
            Self::Click { x, y } => point(*x, *y),
            Self::Wheel { x, y, dy } => point(*x, *y) && (-2000..=2000).contains(dy),
            Self::Key { key } => {
                matches!(
                    key.as_str(),
                    "ArrowUp"
                        | "ArrowDown"
                        | "ArrowLeft"
                        | "ArrowRight"
                        | "Enter"
                        | "Space"
                        | "Tab"
                        | "Escape"
                        | "PageUp"
                        | "PageDown"
                        | "Home"
                        | "End"
                        | "Backspace"
                ) || (key.len() == 1 && key.as_bytes()[0].is_ascii_alphanumeric())
            }
        }
    }
}

#[derive(Serialize)]
pub(crate) struct PreviewFrame {
    session: String,
    jpeg: String,
    width: u32,
    height: u32,
}

// Both Studio and chat are routes in the main webview. Satellites are not callers.
fn authorize(label: &str) -> PreviewResult<()> {
    (label == crate::design_satellite::MAIN_WINDOW_LABEL)
        .then_some(())
        .ok_or("preview_forbidden")
}

fn extension(name: &str) -> Option<String> {
    let (stem, ext) = name.rsplit_once('.')?;
    let first = stem.split('.').next()?.to_ascii_uppercase();
    if name.chars().count() > 96
        || stem.is_empty()
        || stem.starts_with('.')
        || stem.trim() != stem
        || stem.ends_with('.')
        || !stem
            .chars()
            .all(|c| c.is_alphanumeric() || "-_. ".contains(c))
        || matches!(first.trim_end(), "CON" | "PRN" | "AUX" | "NUL")
        || ["COM", "LPT"].iter().any(|p| {
            first
                .trim_end()
                .strip_prefix(p)
                .is_some_and(|n| n.chars().count() == 1 && n.chars().all(char::is_numeric))
        })
    {
        return None;
    }
    let ext = ext.to_ascii_lowercase();
    matches!(ext.as_str(), "html" | "htm" | "css" | "js" | "mjs" | "json").then_some(ext)
}

fn validate(entry: &str, files: &Files, width: u32, height: u32) -> PreviewResult<()> {
    let mut names = HashSet::new();
    if !(320..=1440).contains(&width)
        || !(240..=1080).contains(&height)
        || files.len() > 32
        || !files.contains_key(entry)
        || !extension(entry).is_some_and(|e| matches!(e.as_str(), "html" | "htm"))
        || files
            .keys()
            .any(|n| extension(n).is_none() || !names.insert(n.to_lowercase()))
        || files
            .iter()
            .try_fold(0usize, |sum, (name, file)| {
                sum.checked_add(name.len())?.checked_add(file.len())
            })
            .is_none_or(|n| n > 1024 * 1024)
    {
        return Err("preview_invalid");
    }
    Ok(())
}

impl PreviewState {
    pub(crate) fn close_window(&self, label: &str) {
        #[cfg(windows)]
        self.inner.close_window(label);
        #[cfg(not(windows))]
        let _ = label;
    }
}

#[tauri::command]
pub(crate) async fn offline_preview_open(
    window: WebviewWindow,
    state: tauri::State<'_, PreviewState>,
    entry: String,
    files: Files,
    width: u32,
    height: u32,
) -> PreviewResult<PreviewFrame> {
    authorize(window.label())?;
    validate(&entry, &files, width, height)?;
    #[cfg(windows)]
    {
        use tauri::Manager;
        let path = window
            .path()
            .resource_dir()
            .map_err(|_| "preview_unavailable")?;
        let registry = state.inner.clone();
        let label = window.label().to_owned();
        tauri::async_runtime::spawn_blocking(move || {
            registry.open(&path, label, entry, files, width, height)
        })
        .await
        .map_err(|_| "preview_failed")?
    }
    #[cfg(not(windows))]
    {
        let _ = state;
        Err("preview_unavailable")
    }
}

#[tauri::command]
pub(crate) async fn offline_preview_event(
    window: WebviewWindow,
    state: tauri::State<'_, PreviewState>,
    session: String,
    event: InputEvent,
) -> PreviewResult<PreviewFrame> {
    authorize(window.label())?;
    #[cfg(windows)]
    {
        let registry = state.inner.clone();
        let label = window.label().to_owned();
        tauri::async_runtime::spawn_blocking(move || registry.event(&label, &session, event))
            .await
            .map_err(|_| "preview_failed")?
    }
    #[cfg(not(windows))]
    {
        let _ = (state, session, event);
        Err("preview_unavailable")
    }
}

#[tauri::command]
pub(crate) fn offline_preview_close(
    window: WebviewWindow,
    state: tauri::State<'_, PreviewState>,
    session: String,
) -> PreviewResult<()> {
    authorize(window.label())?;
    #[cfg(windows)]
    return state.inner.close(window.label(), &session);
    #[cfg(not(windows))]
    {
        let _ = (state, session);
        Err("preview_unavailable")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preview_manifest_rejects_aliases_traversal_and_oversize() {
        let entry = "空间预览.html";
        let mut files = Files::from([(entry.into(), "你好".into())]);
        assert!(validate(entry, &files, 320, 240).is_ok());
        for name in [
            "../main.js",
            "file:main.js",
            "more\\main.js",
            "bad%20.js",
            "NUL.test.js",
            "COM¹.html",
            "x.json.exe",
            "x .js",
        ] {
            files.insert(name.into(), "".into());
            assert!(validate(entry, &files, 320, 240).is_err(), "{name}");
            files.remove(name);
        }
        files.insert("main.JS".into(), "".into());
        files.insert("Main.js".into(), "".into());
        assert!(validate(entry, &files, 320, 240).is_err());
        files.remove("Main.js");
        files.insert("main.JS".into(), "文".repeat(350_000));
        assert!(validate(entry, &files, 320, 240).is_err());
    }

    #[test]
    fn preview_ipc_rejects_non_main_and_unbounded_input() {
        assert!(authorize("main").is_ok());
        assert!(authorize("pet").is_err());
        assert!(authorize("design-satellite").is_err());
        assert!(
            serde_json::from_str::<InputEvent>(r#"{"op":"frame","args":["--no-sandbox"]}"#)
                .is_err()
        );
        assert!(!InputEvent::Click { x: -1, y: 10 }.allowed(320, 240));
        assert!(!InputEvent::Wheel {
            x: 1,
            y: 10,
            dy: 2001
        }
        .allowed(320, 240));
        assert!(!InputEvent::Key {
            key: "Control+o".into()
        }
        .allowed(320, 240));
    }
}
