//! Tauri command implementations, split from lib.rs by domain (Phase 1).
//! lib.rs keeps the Builder assembly, the generate_handler! registration
//! and the thin activity_* wrappers required by the cross-repo contract.

pub mod activity;
pub mod assets;
pub mod avatar;
pub mod artifact_source;
pub mod chat;
pub mod chat_images;
pub mod chat_delivery;
pub mod chat_settings;
pub mod dream;
pub mod group;
pub mod session;
pub mod studio;
pub mod studio_file_export;
pub mod vault;
pub mod private_space;
