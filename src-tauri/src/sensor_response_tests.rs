use super::*;
use crate::commands::session::normalize_sensor_realtime_value;

#[test]
fn null_filled_legacy_snapshot_becomes_no_data() {
    let value = serde_json::json!({
        "ts": null,
        "window_seconds": null,
        "input": null,
        "focus": null,
    });

    assert_eq!(
        normalize_sensor_realtime_value(value),
        serde_json::json!({ "_no_data": true })
    );
}

#[test]
fn complete_snapshot_passes_through() {
    let value = serde_json::json!({
        "ts": 123.0,
        "window_seconds": 30,
        "input": { "keystrokes": 1 },
        "focus": { "switch_count": 0 },
    });

    assert_eq!(normalize_sensor_realtime_value(value.clone()), value);
}
