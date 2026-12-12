// NOTE(endpoint-literals): 本文件中的后端路径（/desktop/chat、/desktop/wake、/desktop/activate、
// /memory/…、/garden/state、/diary/…、/chat-log/…、/mood/state、/activity/current、
// /sensor/realtime、/upload/ingest、/transcribe、/dream/state|enter|chat|exit|settings、
// /settings/prompt-assets、/debug/user-hidden-state、/hardware/devices|connect、
// /growth/…、/spend/…、/group/{id}/arbiter-trace|relations、
// /memory/digest/{uid}、/debug/recall、
// /vault/credentials、/vault/credentials/{id}、/vault/credentials/{id}/reveal、/vault/requests/{id}/cancel、/capabilities/mcp、/spaces、/spaces/{id}、/spaces/{id}/items、/spaces/{id}/items/{item_id}、/studio/library、/studio/self-item（commands/studio.rs，桌面 v5 Phase 2.3/3B）、
// /activity/reading/…(5)、/activity/gomoku/…(5)、/activity/chess/…(5)、
// /group/list|create|{id}|{id}/send|{id}/history|{id}/settings|{id}/roster(7)、
// /system/meta-mode、/lorebook(4)、/jailbreak-entries(4)、/settings/tool-loop、
// /settings/thinking、/dream/archive(2)、/chat/artifacts/{id}、/chat/artifacts/{id}/preview，
// 共 69 个不同路径）均为字面量硬编码。
// publisher.rs 另有 /sensor/realtime。后端路由变更时需手动同步这两个文件。
mod actions;
mod computer_use;
mod device_file_agent;
mod client_config;
mod design_satellite;
mod ui_prefs;
mod ws_bridge;
mod window_lifecycle;
mod offline_preview;
mod live2d_backgrounds;
pub mod sensor;
mod character_package;
mod commands;
mod http_client;
mod mod_resources;
mod room_assets;

use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::{atomic::AtomicBool, Arc, Mutex};
use base64::Engine;
use crate::client_config::{backend_url, load_client_config};
use crate::sensor::runner::{spawn_sensor_runner, SensorRunnerConfig, SensorRunnerHandle};
use crate::sensor::visual::{spawn_visual_runner, VisualPerceptionConfig, VisualRunnerConfig, VisualRunnerHandle, VisualRuntime};
use tauri::{Emitter, Manager};

pub(crate) use crate::http_client::*;
pub(crate) use crate::mod_resources::*;
pub(crate) use crate::room_assets::*;
use crate::commands::activity::{ActivitySessionPayload, ChessMovePayload, DreamSeedChatPayload, GomokuChatPayload, GomokuMovePayload, ReadingCategorizeBookPayload, ReadingDeleteBookPayload, ReadingPagePayload, ReadingRenameBookPayload, ReadingStartFromLibraryPayload, ReadingTurnPagePayload};

struct VoiceHotkeyState {
    running: AtomicBool,
}

struct VisualRunnerState {
    runtime: Arc<VisualRuntime>,
    handle: Mutex<Option<VisualRunnerHandle>>,
}

impl Default for VisualRunnerState {
    fn default() -> Self {
        Self {
            runtime: Arc::new(VisualRuntime::new(&VisualPerceptionConfig::default())),
            handle: Mutex::new(None),
        }
    }
}

fn avatar_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let dir = app.path()
        .app_data_dir()
        .map_err(|e| e.to_string())?
        .join("avatars");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

fn is_known_avatar_role(role: &str) -> bool { matches!(
        role,
        "her" | "you" | "dream_background_day" | "dream_background_night" | "chat_background" | "private_cover"
    )
}

fn is_generated_avatar_for_role(file_name: &str, role: &str) -> bool {
    let Some(timestamp) = file_name
        .strip_prefix(role)
        .and_then(|value| value.strip_prefix('_'))
        .and_then(|value| value.strip_suffix(".png"))
    else {
        return false;
    };
    !timestamp.is_empty() && timestamp.bytes().all(|byte| byte.is_ascii_digit())
}

fn cleanup_old_generated_avatars(dir: &Path, role: &str, keep_path: &Path) -> Result<(), String> {
    for entry in fs::read_dir(dir).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path();
        if path == keep_path || !path.is_file() {
            continue;
        }
        let Some(file_name) = path.file_name().and_then(|value| value.to_str()) else {
            continue;
        };
        if is_generated_avatar_for_role(file_name, role) {
            if let Err(error) = fs::remove_file(&path) {
                eprintln!(
                    "[avatar] 无法清理同用途旧头像 {}: {error}",
                    path.display()
                );
            }
        }
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .manage(VoiceHotkeyState { running: AtomicBool::new(false) })
        .manage(VisualRunnerState::default())
        .manage(actions::PresenceNagState::default())
        .manage(computer_use::Executor::default())
        .manage(device_file_agent::Executor::default())
        .manage(offline_preview::PreviewState::default())
        .manage(window_lifecycle::WindowLifecycleState::default())
        .manage(design_satellite::DesignSatelliteState::default())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            device_file_agent::start(app.handle().clone());
            if let Some(main_window) = app.get_webview_window(design_satellite::MAIN_WINDOW_LABEL) {
                let app_handle = app.handle().clone();
                main_window.on_window_event(move |event| {
                    design_satellite::sync_from_main_event(&app_handle, event);
                    if matches!(event, tauri::WindowEvent::CloseRequested { .. } | tauri::WindowEvent::Destroyed) {
                        app_handle.state::<computer_use::Executor>().stop();
                        app_handle.state::<offline_preview::PreviewState>().close_window(design_satellite::MAIN_WINDOW_LABEL);
                        design_satellite::destroy_for_main_close(&app_handle);
                    }
                });
            }
            ws_bridge::register(app);
            let cfg = load_client_config(app.handle());
            let visual_state = app.state::<VisualRunnerState>();
            visual_state.runtime.apply(&cfg.visual_perception_config);
            match spawn_visual_runner(VisualRunnerConfig {
                app: app.handle().clone(),
                backend_base_url: cfg.backend_base.clone(),
                admin_token: cfg.admin_token.clone(),
                runtime: Arc::clone(&visual_state.runtime),
            }) {
                Ok(handle) => {
                    if let Ok(mut slot) = visual_state.handle.lock() {
                        *slot = Some(handle);
                    }
                    eprintln!("[lib] visual on-demand runner 已启动");
                }
                Err(error) => eprintln!("[lib] visual on-demand runner 启动失败: {error}"),
            }

            // Phase 3: 启动后激活 desktop 通道（fire-and-forget，失败只 warning）
            let activate_url = backend_url(&cfg, "/desktop/activate");
            let activate_cfg = cfg.clone();
            tauri::async_runtime::spawn(async move {
                if let Ok(client) = http_client() {
                    match authorized_request(&activate_cfg, client.post(&activate_url)).json(&serde_json::json!({})).send().await {
                        Ok(response) if response.status().is_success() => eprintln!("[lib] desktop_activate ok"),
                        Ok(response) => eprintln!("[lib] desktop_activate warning: {}", safe_http_error(response).await),
                        Err(_) => eprintln!("[lib] desktop_activate warning: request failed"),
                    }
                }
            });

            if cfg.sensor_config.enabled {
                match spawn_sensor_runner(SensorRunnerConfig {
                    backend_base_url: cfg.backend_base,
                    admin_token: cfg.admin_token,
                    window_seconds: cfg.sensor_config.window_seconds,
                    tick_seconds: cfg.sensor_config.tick_seconds,
                    sensor_version: cfg.sensor_config.sensor_version,
                }) {
                    Ok(handle) => {
                        app.manage(Mutex::<Option<SensorRunnerHandle>>::new(Some(handle)));
                        eprintln!("[lib] sensor runner 已启动");
                    }
                    Err(e) => {
                        eprintln!("[lib] sensor runner 启动失败: {e}");
                    }
                }
            } else {
                eprintln!("[lib] sensor runner 已被 config 禁用");
            }

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            offline_preview::offline_preview_open, offline_preview::offline_preview_event, offline_preview::offline_preview_close,
            device_file_agent::device_file_status,
            device_file_agent::device_file_mode,
            device_file_agent::device_file_pick,
            device_file_agent::device_file_grant,
            device_file_agent::device_file_unrestricted,
            device_file_agent::device_file_default_write,
            device_file_agent::device_file_grant_note,
            device_file_agent::device_file_undo_local,
            device_file_agent::device_file_undo_task,
            device_file_agent::device_file_clear,
            computer_use::computer_use_windows,
            computer_use::computer_use_open,
            computer_use::computer_use_status,
            computer_use::computer_use_control,
            computer_use::computer_use_backend_status,
            computer_use::computer_use_agent_status,
            computer_use::computer_use_agent_control,
            character_package::inspect_character_package,
            character_package::install_character_package,
            actions::action_minimize_window,
            actions::action_request_attention,
            actions::action_send_notification,
            actions::action_open_url,
            actions::action_show_notify,
            actions::action_media_play_pause,
            actions::action_play_netease,
            actions::presence_nag,
            actions::presence_nag_close_all,
            actions::presence_nag_ready,
            window_lifecycle::ensure_pet_window,
            window_lifecycle::destroy_pet_window,
            design_satellite::ensure_design_satellites,
            design_satellite::update_design_satellite_bounds,
            design_satellite::set_design_satellites_visible,
            design_satellite::destroy_design_satellites,
            design_satellite::destroy_current_design_satellites,
            design_satellite::design_satellite_ready,
            design_satellite::design_satellite_command,
            design_satellite::get_design_satellite_capabilities,
            client_config::load_public_client_config,
            client_config::get_token_status,
            client_config::test_backend_auth,
            client_config::verify_saved_token,
            client_config::save_client_config,
            commands::session::get_visual_perception_settings,
            commands::session::update_visual_perception_settings,
            ui_prefs::load_ui_prefs,
            ui_prefs::save_ui_prefs,
            ws_bridge::native_ws_connect,
            ws_bridge::native_ws_send,
            ws_bridge::native_ws_disconnect,
            commands::session::greet,
            commands::assets::list_dream_fonts,
            commands::assets::list_themes,
            commands::assets::read_theme_css,
            commands::assets::list_layouts,
            commands::assets::read_layout_css,
            commands::assets::list_design_mods,
            commands::assets::read_design_mod_file,
            commands::assets::read_design_mod_asset,
            commands::assets::list_room_assets,
            commands::assets::room_assets_location,
            commands::assets::read_room_asset,
            commands::assets::read_room_material_config,
            commands::assets::read_room_scene_material_config,
            commands::assets::read_room_expression_config,
            commands::assets::read_room_screen_config,
            commands::assets::read_room_screen_map,
            commands::assets::read_room_motion_config,
            commands::assets::read_room_motion_file,
            commands::assets::read_shared_motion_config,
            commands::assets::read_room_material_map,
            commands::assets::read_room_scene_material_map,
            commands::assets::list_room_props,
            commands::assets::list_live2d_models,
            live2d_backgrounds::list_live2d_backgrounds,
            live2d_backgrounds::read_live2d_background,
            commands::chat::send_chat,
            commands::chat::load_turn_reasoning,
            commands::chat::download_chat_artifact,
            commands::chat::preview_chat_artifact, commands::artifact_source::read_chat_artifact_source,
            commands::chat_images::preview_chat_image,
            commands::chat_images::preview_chat_media,
            commands::session::load_garden_state,
            commands::session::coplay_state,
            commands::session::coplay_arm,
            commands::session::coplay_disarm,
            commands::session::load_diary_list,
            commands::session::load_diary_entry,
            commands::session::load_chat_log_dates,
            commands::session::load_chat_log_day,
            commands::session::load_mood_state,
            commands::session::load_activity_state,
            commands::session::load_sensor_realtime,
            commands::session::load_period_date,
            commands::session::set_period_date,
            commands::session::clear_period_date,
            commands::chat::upload_document,
            commands::chat::get_chat_request,
            commands::chat_delivery::confirm_chat_delivery_receipt,
            commands::chat::conversation_request,
            commands::chat::preview_chat_attachment,
            commands::chat::transcribe_audio,
            commands::session::open_ambient_session,
            commands::session::reality_connection_key,
            commands::session::open_reality_session,
            commands::session::publish_ambient,
            commands::chat::get_video_call_state,
            commands::chat::observe_video_call_frame,
            commands::chat::poll_video_call_camera,
            commands::chat::submit_video_call_camera_frame,
            commands::chat::close_video_call_camera,
            commands::chat::respond_video_call_invite,
            commands::chat::hangup_video_call_invite,
            commands::session::start_voice_hotkey_listener,
            commands::avatar::save_avatar,
            commands::avatar::load_avatar,
            commands::avatar::read_avatars_json,
            commands::avatar::write_avatars_json,
            commands::avatar::write_text_file,
            commands::dream::dream_get_state,
            commands::dream::dream_get_stats,
            commands::dream::dream_get_capabilities,
            commands::dream::dream_rpg_state,
            commands::dream::dream_rpg_transcript,
            commands::dream::dream_rpg_turn,
            commands::dream::dream_rpg_correction,
            commands::dream::dream_list_archive,
            commands::dream::dream_get_archive,
            commands::dream::dream_enter,
            commands::dream::dream_chat,
            commands::dream::dream_exit,
            commands::dream::dream_wake,
            commands::dream::dream_resume,
            commands::dream::dream_get_settings,
            commands::dream::dream_update_settings,
            commands::dream::dream_group_get_state,
            commands::dream::dream_group_enter,
            commands::dream::dream_group_chat,
            commands::dream::dream_group_exit,
            commands::dream::dream_group_get_settings,
            commands::dream::dream_group_update_settings,
            commands::dream::dream_list_presets,
            commands::dream::dream_list_worlds,
            commands::dream::dream_list_scenarios,
            commands::dream::get_prompt_assets,
            commands::dream::patch_prompt_assets,
            commands::session::load_hidden_state_debug,
            commands::session::desktop_wake, commands::studio::load_mcp_capabilities, commands::studio::list_studio_spaces, commands::studio::get_studio_space, commands::studio::update_studio_space, commands::studio::delete_studio_space, commands::studio::add_studio_item, commands::studio::update_studio_item, commands::studio::delete_studio_item, commands::studio::load_studio_library, commands::studio::load_studio_self_item, commands::studio::read_studio_space_file, commands::studio_file_export::save_studio_file_original,
            commands::vault::vault_list_credentials, commands::vault::vault_create_credential, commands::vault::vault_reveal_credential, commands::vault::vault_patch_credential, commands::vault::vault_delete_credential, commands::vault::vault_cancel_request,
            commands::private_space::load_today_moments, commands::private_space::load_private_memories,
            commands::avatar::get_character_avatar,
            commands::avatar::upload_character_avatar,
            commands::avatar::delete_character_avatar,
            activity_reading_start,
            activity_reading_state,
            activity_reading_page,
            activity_reading_turn_page,
            activity_reading_close,
            activity_reading_chat,
            activity_reading_library,
            activity_reading_add_book,
            activity_reading_start_from_library,
            activity_reading_delete_book,
            activity_reading_rename_book,
            activity_reading_categorize_book,
            activity_gomoku_start,
            activity_gomoku_state,
            activity_gomoku_move,
            activity_gomoku_close,
            activity_gomoku_chat,
            activity_gomoku_ai_move,
            activity_gomoku_comment,
            activity_chess_start,
            activity_chess_state,
            activity_chess_move,
            activity_chess_legal_moves,
            activity_chess_close,
            activity_chess_chat,
            activity_chess_ai_move,
            activity_chess_comment,
            activity_dream_seed_start,
            activity_dream_seed_state,
            activity_dream_seed_chat,
            activity_dream_seed_close,
            commands::group::group_list,
            commands::group::group_create,
            commands::group::group_get,
            commands::group::group_send,
            commands::group::group_history,
            commands::group::group_settings_get,
            commands::group::group_settings_patch,
            commands::group::group_delete,
            commands::group::group_patch_roster,
            commands::group::get_meta_mode,
            commands::group::patch_meta_mode,
            commands::group::patch_presence_nag,
            commands::group::patch_proactive_gap,
            commands::group::get_proactive_gap_hours,
            commands::chat_settings::get_chat_settings,
            commands::chat_settings::set_chat_mode,
            commands::chat_settings::set_chat_style,
            commands::chat_settings::set_chat_multi_message,
            commands::chat_settings::get_model_routing,
            commands::chat_settings::set_model_routing,
            commands::chat_settings::list_routing_profiles,
            commands::chat_settings::set_character_model_routing,
            commands::chat_settings::get_desktop_tts,
            commands::chat_settings::set_desktop_tts,
            commands::chat_settings::get_tts_auto_play,
            commands::chat_settings::set_tts_auto_play,
            commands::chat_settings::synthesize_desktop_voice,
            commands::chat_settings::get_tool_loop_settings,
            commands::chat_settings::update_tool_loop_settings,
            commands::chat_settings::get_thinking_settings,
            commands::chat_settings::update_thinking_settings,
            commands::chat_settings::get_output_segment_enforce_settings,
            commands::chat_settings::update_output_segment_enforce_settings,
            commands::chat_settings::get_lorebook_entries,
            commands::chat_settings::add_lorebook_entry,
            commands::chat_settings::update_lorebook_entry,
            commands::chat_settings::delete_lorebook_entry,
            commands::chat_settings::get_jailbreak_entries,
            commands::chat_settings::add_jailbreak_entry,
            commands::chat_settings::update_jailbreak_entry,
            commands::chat_settings::delete_jailbreak_entry,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|app, event| {
        if matches!(event, tauri::RunEvent::Exit | tauri::RunEvent::ExitRequested { .. }) {
            design_satellite::destroy_for_main_close(app);
        }
    });
}

// ---- Activity command wrappers (cross-repo contract) ----
// Emerald-presence/tests/test_activity_contract.py scans this file for
// `async fn activity_*` declarations; keep these thin wrappers here and
// delegate to commands::activity. Do not remove without a joint ticket.

#[tauri::command]
async fn activity_reading_start(app: tauri::AppHandle, file_path: String) -> Result<serde_json::Value, String> {
    commands::activity::activity_reading_start(app, file_path).await
}

#[tauri::command]
async fn activity_reading_state(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    commands::activity::activity_reading_state(app).await
}

#[tauri::command]
async fn activity_reading_page(app: tauri::AppHandle, payload: ReadingPagePayload) -> Result<serde_json::Value, String> {
    commands::activity::activity_reading_page(app, payload).await
}

#[tauri::command]
async fn activity_reading_turn_page(app: tauri::AppHandle, payload: ReadingTurnPagePayload) -> Result<serde_json::Value, String> {
    commands::activity::activity_reading_turn_page(app, payload).await
}

#[tauri::command]
async fn activity_reading_close(app: tauri::AppHandle, payload: ActivitySessionPayload) -> Result<serde_json::Value, String> {
    commands::activity::activity_reading_close(app, payload).await
}

#[tauri::command]
async fn activity_gomoku_start(app: tauri::AppHandle, opponent: Option<String>, ai_style: Option<String>, ai_response_mode: Option<String>) -> Result<serde_json::Value, String> {
    commands::activity::activity_gomoku_start(app, opponent, ai_style, ai_response_mode).await
}

#[tauri::command]
async fn activity_gomoku_state(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    commands::activity::activity_gomoku_state(app).await
}

#[tauri::command]
async fn activity_gomoku_move(app: tauri::AppHandle, payload: GomokuMovePayload) -> Result<serde_json::Value, String> {
    commands::activity::activity_gomoku_move(app, payload).await
}

#[tauri::command]
async fn activity_gomoku_close(app: tauri::AppHandle, payload: ActivitySessionPayload) -> Result<serde_json::Value, String> {
    commands::activity::activity_gomoku_close(app, payload).await
}

#[tauri::command]
async fn activity_gomoku_chat(app: tauri::AppHandle, payload: GomokuChatPayload) -> Result<serde_json::Value, String> {
    commands::activity::activity_gomoku_chat(app, payload).await
}

#[tauri::command]
async fn activity_gomoku_ai_move(app: tauri::AppHandle, payload: ActivitySessionPayload) -> Result<serde_json::Value, String> {
    commands::activity::activity_gomoku_ai_move(app, payload).await
}

#[tauri::command]
async fn activity_gomoku_comment(app: tauri::AppHandle, payload: ActivitySessionPayload) -> Result<serde_json::Value, String> {
    commands::activity::activity_gomoku_comment(app, payload).await
}

#[tauri::command]
async fn activity_chess_start(
    app: tauri::AppHandle,
    opponent: Option<String>,
    ai_style: Option<String>,
) -> Result<serde_json::Value, String> {
    commands::activity::activity_chess_start(app, opponent, ai_style).await
}

#[tauri::command]
async fn activity_chess_state(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    commands::activity::activity_chess_state(app).await
}

#[tauri::command]
async fn activity_chess_move(app: tauri::AppHandle, payload: ChessMovePayload) -> Result<serde_json::Value, String> {
    commands::activity::activity_chess_move(app, payload).await
}

#[tauri::command]
async fn activity_chess_legal_moves(app: tauri::AppHandle, payload: ActivitySessionPayload) -> Result<serde_json::Value, String> {
    commands::activity::activity_chess_legal_moves(app, payload).await
}

#[tauri::command]
async fn activity_chess_close(app: tauri::AppHandle, payload: ActivitySessionPayload) -> Result<serde_json::Value, String> {
    commands::activity::activity_chess_close(app, payload).await
}

#[tauri::command]
async fn activity_chess_chat(app: tauri::AppHandle, payload: GomokuChatPayload) -> Result<serde_json::Value, String> {
    commands::activity::activity_chess_chat(app, payload).await
}

#[tauri::command]
async fn activity_chess_ai_move(app: tauri::AppHandle, payload: ActivitySessionPayload) -> Result<serde_json::Value, String> {
    commands::activity::activity_chess_ai_move(app, payload).await
}

#[tauri::command]
async fn activity_chess_comment(app: tauri::AppHandle, payload: ActivitySessionPayload) -> Result<serde_json::Value, String> {
    commands::activity::activity_chess_comment(app, payload).await
}

#[tauri::command]
async fn activity_reading_chat(app: tauri::AppHandle, payload: GomokuChatPayload) -> Result<serde_json::Value, String> {
    commands::activity::activity_reading_chat(app, payload).await
}

#[tauri::command]
async fn activity_reading_library(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    commands::activity::activity_reading_library(app).await
}

#[tauri::command]
async fn activity_reading_add_book(app: tauri::AppHandle, file_path: String) -> Result<serde_json::Value, String> {
    commands::activity::activity_reading_add_book(app, file_path).await
}

#[tauri::command]
async fn activity_reading_start_from_library(app: tauri::AppHandle, payload: ReadingStartFromLibraryPayload) -> Result<serde_json::Value, String> {
    commands::activity::activity_reading_start_from_library(app, payload).await
}

#[tauri::command]
async fn activity_reading_delete_book(app: tauri::AppHandle, payload: ReadingDeleteBookPayload) -> Result<serde_json::Value, String> {
    commands::activity::activity_reading_delete_book(app, payload).await
}

#[tauri::command]
async fn activity_reading_rename_book(app: tauri::AppHandle, payload: ReadingRenameBookPayload) -> Result<serde_json::Value, String> {
    commands::activity::activity_reading_rename_book(app, payload).await
}

#[tauri::command]
async fn activity_reading_categorize_book(app: tauri::AppHandle, payload: ReadingCategorizeBookPayload) -> Result<serde_json::Value, String> {
    commands::activity::activity_reading_categorize_book(app, payload).await
}

#[tauri::command]
async fn activity_dream_seed_start(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    commands::activity::activity_dream_seed_start(app).await
}

#[tauri::command]
async fn activity_dream_seed_state(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    commands::activity::activity_dream_seed_state(app).await
}

#[tauri::command]
async fn activity_dream_seed_chat(app: tauri::AppHandle, payload: DreamSeedChatPayload) -> Result<serde_json::Value, String> {
    commands::activity::activity_dream_seed_chat(app, payload).await
}

#[tauri::command]
async fn activity_dream_seed_close(app: tauri::AppHandle, payload: ActivitySessionPayload) -> Result<serde_json::Value, String> {
    commands::activity::activity_dream_seed_close(app, payload).await
}

#[cfg(test)]
mod sensor_response_tests;
#[cfg(test)]
mod auth_tests;
#[cfg(test)]
mod dream_font_tests;
#[cfg(test)]
mod mod_resource_root_tests;
#[cfg(test)]
mod theme_css_reader_tests;
#[cfg(test)]
mod layout_css_reader_tests;
#[cfg(test)]
mod avatar_file_tests;
#[cfg(test)]
mod character_package_tests;
#[cfg(test)]
mod screen_asset_tests;
