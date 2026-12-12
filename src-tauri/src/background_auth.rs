//! Native network workers must not outlive the identity that passed authentication.
use super::*;
use crate::client_config::ClientConfig;
use std::sync::atomic::Ordering;

#[derive(Default)]
pub(crate) struct Workers {
    active: Option<Running>,
}

struct Running {
    identity: String,
    allowed: Arc<AtomicBool>,
    _visual: Option<VisualRunnerHandle>,
    _sensor: Option<SensorRunnerHandle>,
}

impl Drop for Running {
    fn drop(&mut self) {
        self.allowed.store(false, Ordering::Release);
    }
}

pub(crate) fn observe(allowed: &AtomicBool, status: reqwest::StatusCode) {
    if matches!(status.as_u16(), 401 | 429) {
        allowed.store(false, Ordering::Release);
    }
}

pub(crate) fn changed(app: &tauri::AppHandle) {
    let state = app.state::<VisualRunnerState>();
    let mut workers = state.workers.lock().unwrap_or_else(|e| e.into_inner());
    let current = connection_key(&load_client_config(app));
    if workers
        .active
        .as_ref()
        .is_some_and(|w| w.identity != current)
    {
        workers.active = None;
    }
}

pub(crate) fn verified(app: &tauri::AppHandle, cfg: &ClientConfig) {
    let state = app.state::<VisualRunnerState>();
    let mut workers = state.workers.lock().unwrap_or_else(|e| e.into_inner());
    let identity = connection_key(cfg);
    if connection_key(&load_client_config(app)) != identity {
        return;
    }
    if workers
        .active
        .as_ref()
        .is_some_and(|w| w.identity == identity && w.allowed.load(Ordering::Acquire))
    {
        return;
    }

    workers.active = None;
    let allowed = Arc::new(AtomicBool::new(true));
    let visual = spawn_visual_runner(VisualRunnerConfig {
        app: app.clone(),
        backend_base_url: cfg.backend_base.clone(),
        admin_token: cfg.admin_token.clone(),
        runtime: Arc::clone(&state.runtime),
        allowed: allowed.clone(),
    })
    .map_err(|e| eprintln!("[lib] visual runner: {e}"))
    .ok();
    let sensor = if cfg.sensor_config.enabled {
        spawn_sensor_runner(SensorRunnerConfig {
            backend_base_url: cfg.backend_base.clone(),
            admin_token: cfg.admin_token.clone(),
            window_seconds: cfg.sensor_config.window_seconds,
            tick_seconds: cfg.sensor_config.tick_seconds,
            sensor_version: cfg.sensor_config.sensor_version.clone(),
            allowed: allowed.clone(),
        })
        .map_err(|e| eprintln!("[lib] sensor runner: {e}"))
        .ok()
    } else {
        None
    };
    workers.active = Some(Running {
        identity,
        allowed: allowed.clone(),
        _visual: visual,
        _sensor: sensor,
    });

    let cfg = cfg.clone();
    tauri::async_runtime::spawn(async move {
        if !allowed.load(Ordering::Acquire) {
            return;
        }
        if let Ok(client) = http_client() {
            if let Ok(response) =
                authorized_request(&cfg, client.post(backend_url(&cfg, "/desktop/activate")))
                    .json(&serde_json::json!({}))
                    .send()
                    .await
            {
                observe(&allowed, response.status());
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn denied_publisher_sends_once_and_replacement_uses_a_fresh_gate() {
        use crate::sensor::{
            aggregator::AggregatedWindow,
            publisher::{Publisher, PublisherConfig},
        };
        use std::io::{Read, Write};
        use std::net::TcpListener;
        for code in [401, 429] {
            let socket = TcpListener::bind("127.0.0.1:0").unwrap();
            let base = format!("http://{}", socket.local_addr().unwrap());
            let server = std::thread::spawn(move || {
                let (mut stream, _) = socket.accept().unwrap();
                let mut bytes = [0; 4096];
                assert!(stream.read(&mut bytes).unwrap() > 0);
                write!(
                    stream,
                    "HTTP/1.1 {code} Denied\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                )
                .unwrap();
            });
            let first = Arc::new(AtomicBool::new(true));
            let publisher = Publisher::new(PublisherConfig {
                backend_base_url: base,
                admin_token: "synthetic".to_string(),
                allowed: first.clone(),
            })
            .unwrap();
            assert!(publisher
                .publish(AggregatedWindow::default())
                .await
                .is_err());
            server.join().unwrap();
            for _ in 0..60 {
                assert_eq!(
                    publisher
                        .publish(AggregatedWindow::default())
                        .await
                        .unwrap_err(),
                    "background_auth_paused"
                );
            }
            let next = AtomicBool::new(true);
            observe(&first, reqwest::StatusCode::OK);
            observe(&next, reqwest::StatusCode::FORBIDDEN);
            assert!(!first.load(Ordering::Acquire));
            assert!(next.load(Ordering::Acquire));
        }
    }
}
