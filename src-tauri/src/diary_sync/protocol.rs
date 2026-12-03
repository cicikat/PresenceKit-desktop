use super::now_millis;
use crate::client_config::{ClientConfig, DiaryManifestEntry, DiarySyncConfig};

pub(super) const MAX_BATCH_ENTRIES: usize = 100;
const MAX_BATCH_BYTES: usize = 2 * 1024 * 1024;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

#[derive(Debug, Clone, Serialize)]
pub(super) struct DiarySyncEntry {
    pub(super) logical_date: String,
    pub(super) content: String,
    pub(super) sha256: String,
    pub(super) mtime: i64,
    pub(super) revision: i64,
    pub(super) deleted: bool,
}

#[derive(Debug, Deserialize)]
pub(super) struct DiarySyncResult {
    pub(super) logical_date: String,
    pub(super) status: String,
}

#[derive(Debug, Deserialize)]
pub(super) struct DiaryBatchResponse {
    pub(super) entries: Vec<DiarySyncResult>,
}

#[derive(Debug, Clone)]
pub(super) struct ScannedEntry {
    pub(super) logical_date: String,
    pub(super) content: Option<String>,
    pub(super) sha256: String,
    pub(super) mtime: i64,
    pub(super) revision: i64,
}

pub(super) fn valid_date_filename(name: &str) -> Option<String> {
    if name.len() != 13 || !name.ends_with(".md") {
        return None;
    }
    let bytes = name.as_bytes();
    if bytes[4] != b'-' || bytes[7] != b'-' {
        return None;
    }
    for index in [0, 1, 2, 3, 5, 6, 8, 9] {
        if !bytes[index].is_ascii_digit() {
            return None;
        }
    }
    let year = name[0..4].parse::<u32>().ok()?;
    let month = name[5..7].parse::<u32>().ok()?;
    let day = name[8..10].parse::<u32>().ok()?;
    let max_day = match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if year % 400 == 0 || (year % 4 == 0 && year % 100 != 0) => 29,
        2 => 28,
        _ => 0,
    };
    if year == 0 || month == 0 || day == 0 || day > max_day {
        return None;
    }
    Some(name[0..10].to_string())
}

pub(super) fn pending_entries(
    cfg: &ClientConfig,
    current: &BTreeMap<String, ScannedEntry>,
) -> Vec<DiarySyncEntry> {
    let mut pending = BTreeMap::new();
    for (logical_date, current_entry) in current {
        let unchanged = cfg
            .diary_sync
            .manifest
            .get(logical_date)
            .map(|previous| !previous.deleted && previous.sha256 == current_entry.sha256)
            .unwrap_or(false);
        if unchanged {
            continue;
        }
        let Some(content) = current_entry.content.as_ref() else {
            continue;
        };
        pending.insert(
            logical_date.clone(),
            DiarySyncEntry {
                logical_date: current_entry.logical_date.clone(),
                content: content.clone(),
                sha256: current_entry.sha256.clone(),
                mtime: current_entry.mtime,
                revision: current_entry.revision,
                deleted: false,
            },
        );
    }
    let deletion_revision = now_millis();
    for (logical_date, previous) in &cfg.diary_sync.manifest {
        if previous.deleted || current.contains_key(logical_date) {
            continue;
        }
        pending.insert(
            logical_date.clone(),
            DiarySyncEntry {
                logical_date: logical_date.clone(),
                content: String::new(),
                sha256: previous.sha256.clone(),
                mtime: deletion_revision,
                revision: deletion_revision,
                deleted: true,
            },
        );
    }
    pending.into_values().collect()
}

pub(super) fn batch_entries(entries: Vec<DiarySyncEntry>) -> Vec<Vec<DiarySyncEntry>> {
    let mut batches = Vec::new();
    let mut current = Vec::new();
    let mut current_bytes = 0usize;
    for entry in entries {
        let entry_bytes = serde_json::to_vec(&entry)
            .map(|value| value.len())
            .unwrap_or(MAX_BATCH_BYTES);
        if !current.is_empty()
            && (current.len() >= MAX_BATCH_ENTRIES || current_bytes + entry_bytes > MAX_BATCH_BYTES)
        {
            batches.push(current);
            current = Vec::new();
            current_bytes = 0;
        }
        current_bytes += entry_bytes;
        current.push(entry);
    }
    if !current.is_empty() {
        batches.push(current);
    }
    batches
}

pub(super) fn apply_successes(
    manifest: &mut BTreeMap<String, DiaryManifestEntry>,
    sent: &[DiarySyncEntry],
    response: DiaryBatchResponse,
) -> Result<(usize, usize, usize, usize), String> {
    if response.entries.len() != sent.len() {
        return Err("diary sync response was incomplete".to_string());
    }
    let mut uploaded = 0;
    let mut tombstones = 0;
    let mut stale = 0;
    let mut conflicts = 0;
    for result in response.entries {
        let Some(entry) = sent
            .iter()
            .find(|entry| entry.logical_date == result.logical_date)
        else {
            return Err("diary sync response contained an unknown date".to_string());
        };
        match result.status.as_str() {
            "applied" | "idempotent" => {
                manifest.insert(
                    entry.logical_date.clone(),
                    DiaryManifestEntry {
                        sha256: entry.sha256.clone(),
                        revision: entry.revision,
                        mtime: entry.mtime,
                        deleted: entry.deleted,
                    },
                );
                uploaded += 1;
                if entry.deleted {
                    tombstones += 1;
                }
            }
            "stale_revision" => stale += 1,
            "conflict" => conflicts += 1,
            _ => return Err("diary sync returned an unknown entry status".to_string()),
        }
    }
    Ok((uploaded, tombstones, stale, conflicts))
}

pub(super) fn bind_diary_character(
    cfg: &mut DiarySyncConfig,
    char_id: String,
) -> Result<(), String> {
    if char_id.is_empty() || char_id.trim() != char_id || char_id.len() > 128 {
        return Err("invalid diary character".to_string());
    }
    if cfg.char_id.as_deref() != Some(&char_id) {
        cfg.manifest.clear();
        cfg.last_sync_at = None;
    }
    cfg.char_id = Some(char_id);
    Ok(())
}
