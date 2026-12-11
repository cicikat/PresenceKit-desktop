// Backend poll loop: transport (secure/send) and the start() task,
// split from mod.rs to stay under the structure ceiling. Logic verbatim.
use super::*;

#[derive(Deserialize)]
struct Poll {
    protocol: String,
    server_epoch: String,
    online: bool,
    command: Option<Command>,
    #[serde(default)]
    browser_tasks: Vec<String>,
}

fn secure(config: &crate::client_config::ClientConfig) -> bool {
    reqwest::Url::parse(&config.backend_base).is_ok_and(|url| {
        url.username().is_empty()
            && url.password().is_none()
            && (url.scheme() == "https"
                || (url.scheme() == "http"
                    && matches!(url.host_str(), Some("127.0.0.1" | "[::1]" | "localhost"))))
    })
}

async fn send(
    client: &reqwest::Client,
    config: &crate::client_config::ClientConfig,
    suffix: &str,
    payload: &impl Serialize,
) -> Result<Vec<u8>, FileError> {
    let wire = serde_json::to_vec(payload).map_err(|_| "invalid_action")?;
    if wire.len() > WIRE_LIMIT {
        return Err("invalid_action");
    }
    let url = crate::backend_url(config, &format!("/device-file-agent/{suffix}"));
    let mut response = crate::authorized_request(config, client.post(url))
        .header("Content-Type", "application/json")
        .body(wire)
        .send()
        .await
        .map_err(|_| "io_failed")?;
    if !response.status().is_success() {
        return Err("io_failed");
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response.chunk().await.map_err(|_| "io_failed")? {
        if bytes.len() + chunk.len() > WIRE_LIMIT {
            return Err("invalid_action");
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

pub fn start(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let Ok(client) = reqwest::Client::builder()
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(3))
            .build()
        else {
            return;
        };
        let mut was_active = false;
        loop {
            let (config, binding) = connection(&app);
            let state = access(&app, |r| {
                if r.binding != binding {
                    r.browser = None;
                    r.binding = binding.clone();
                    r.epoch = new_id()?;
                    r.online = false;
                    r.seen.clear();
                    let _ = r.rebind_grants();
                }
                let grants: Vec<_> = r.settings.grants.iter().chain(r.settings.unrestricted.iter())
                    .filter(|g| g.binding == binding)
                    .map(|g| json!({"workspace_id":g.id,"revision":g.revision,"alias":g.alias,"write":g.write,"note":g.note}))
                    .collect();
                if r.browser.as_ref().is_some_and(|b| {
                    r.settings.state != Mode::Enabled || r.grant(&b.reference).is_none()
                        || !b.current(&b.reference)
                }) { r.browser = None; }
                let mut operations = vec!["list_dir", "stat", "find_name", "search_text", "read_page"];
                if browser::available(&r.browser_executable) { operations.push("browser"); }
                Ok((
                    r.settings.state,
                    json!({"protocol":PROTOCOL,"device_id":r.settings.device_id,
                    "device_epoch":r.epoch,"state":r.settings.state,"grants":grants,
                    "operations":operations}),
                    r.pending(),
                ))
            });
            if let Ok((mode, request, pending)) = state {
                if secure(&config) && (was_active || mode == Mode::Enabled || pending.is_some()) {
                    let requested = Instant::now();
                    let response =
                        send(&client, &config, "poll", &request)
                            .await
                            .and_then(|wire| {
                                serde_json::from_slice::<Poll>(&wire).map_err(|_| "invalid_action")
                            });
                    let online = response
                        .as_ref()
                        .is_ok_and(|a| a.online && a.protocol == PROTOCOL);
                    let _ = access(&app, |r| {
                        r.online = online && r.settings.state == Mode::Enabled;
                        if !r.online { r.browser = None; }
                        if r.browser.as_ref().is_some_and(|b| response.as_ref().is_ok_and(|reply|
                            reply.server_epoch != b.reference.server_epoch || !reply.browser_tasks.contains(&b.reference.task_id))) {
                            r.browser = None;
                        }
                        Ok(())
                    });
                    if let Some(receipt) = pending {
                        if send(&client, &config, "result", &receipt).await.is_ok() {
                            let _ = access(&app, |r| r.acknowledged(&receipt.reference));
                        }
                    }
                    if let Ok(Poll {
                        protocol,
                        server_epoch,
                        online: true,
                        command: Some(command),
                        ..
                    }) = response
                    {
                        if protocol == PROTOCOL && connection(&app).1 == binding {
                            let window_app = app.clone();
                            let executed = tauri::async_runtime::spawn_blocking(move || {
                                access(&window_app, |r| {
                                    Ok(r.execute(&server_epoch, command, requested))
                                })
                            })
                            .await;
                            if let Ok(Ok(receipt)) = executed {
                                if send(&client, &config, "result", &receipt).await.is_ok() {
                                    let _ = access(&app, |r| r.acknowledged(&receipt.reference));
                                }
                            }
                        }
                    }
                }
                was_active = mode == Mode::Enabled;
            }
            tokio::time::sleep(Duration::from_millis(900)).await;
        }
    });
}
