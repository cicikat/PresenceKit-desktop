//! Scoped acceptance of a canonical desktop reply.
use super::chat::valid_chat_request_id;
use crate::client_config::{backend_url, load_client_config};
use crate::http_client::session_request;

#[derive(serde::Deserialize, serde::Serialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct ChatDeliveryReceipt {
    v: u8,
    channel: String,
    char_id: String,
    turn_id: String,
    request_id: String,
    expires_at: u64,
    proof: String,
}

impl ChatDeliveryReceipt {
    fn valid(&self) -> bool {
        let safe_id = |s: &str| {
            !s.is_empty() && s.len() <= 128
                && s.bytes().all(|b| b.is_ascii_alphanumeric() || b"_-:".contains(&b))
        };
        let now = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(u64::MAX);
        self.v == 1 && self.channel == "desktop" && self.expires_at > now
            && safe_id(&self.turn_id) && !self.char_id.is_empty() && self.char_id.len() <= 512
            && valid_chat_request_id(&self.request_id)
            && self.proof.len() == 64
            && self.proof.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
    }
}

async fn post_chat_delivery_receipt(
    cfg: &crate::client_config::ClientConfig,
    session_id: &str,
    connection_key: &str,
    receipt: &ChatDeliveryReceipt,
) -> Result<(), String> {
    if !receipt.valid() {
        return Err("Invalid delivery receipt".into());
    }
    let client = reqwest::Client::builder()
        .no_proxy()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|_| "Delivery receipt unavailable".to_string())?;
    let response = session_request(
        cfg, client.post(backend_url(cfg, "/v1/chat/delivery-receipts")), session_id, connection_key,
    )?
    .json(receipt)
    .send()
    .await
    .map_err(|_| "Delivery receipt unavailable".to_string())?;
    if response.status() != reqwest::StatusCode::OK {
        return Err("Delivery receipt rejected".into());
    }
    let result: serde_json::Value = response.json().await
        .map_err(|_| "Invalid delivery receipt response".to_string())?;
    if result.get("ok").and_then(serde_json::Value::as_bool) != Some(true) {
        return Err("Delivery receipt rejected".into());
    }
    Ok(())
}

#[tauri::command]
pub async fn confirm_chat_delivery_receipt(
    session_id: String, connection_key: String, app: tauri::AppHandle, receipt: ChatDeliveryReceipt,
) -> Result<(), String> {
    let cfg = load_client_config(&app);
    post_chat_delivery_receipt(&cfg, &session_id, &connection_key, &receipt).await
}

#[cfg(test)]
mod delivery_receipt_tests {
    use super::*;
    use std::io::{BufRead, BufReader, Read, Write};
    use std::net::TcpListener;

    #[tokio::test]
    async fn delivery_receipt_posts_only_bound_metadata_to_loopback() {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let mut cfg = crate::client_config::ClientConfig::default();
        cfg.backend_base = format!("http://{}", listener.local_addr().unwrap());
        cfg.admin_token = "desktop-fixture-token".into();
        let key = crate::http_client::connection_key(&cfg);
        let receipt = ChatDeliveryReceipt {
            v: 1, channel: "desktop".into(), char_id: "fixture-角色".into(),
            turn_id: "canonical-turn".into(),
            request_id: "dc-1797062400000-1234567890abcdef1234567890abcdef".into(),
            expires_at: std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH).unwrap().as_secs() + 60,
            proof: "a".repeat(64),
        };

        assert!(post_chat_delivery_receipt(&cfg, "original-grant", "different-configuration", &receipt).await.is_err());
        let server = std::thread::spawn(move || {
            let (stream, _) = listener.accept().unwrap();
            stream.set_read_timeout(Some(std::time::Duration::from_secs(3))).unwrap();
            let mut io = BufReader::new(stream);
            let mut line = String::new();
            io.read_line(&mut line).unwrap();
            assert_eq!(line.trim(), "POST /v1/chat/delivery-receipts HTTP/1.1");
            let mut headers = std::collections::HashMap::new();
            loop {
                line.clear();
                io.read_line(&mut line).unwrap();
                if line == "\r\n" { break; }
                let (key, value) = line.split_once(':').unwrap();
                headers.insert(key.to_ascii_lowercase(), value.trim().to_string());
            }
            assert_eq!(headers.get("authorization").map(String::as_str), Some("Bearer desktop-fixture-token"));
            assert_eq!(headers.get("x-presence-session").map(String::as_str), Some("original-grant"));
            let mut body = vec![0; headers["content-length"].parse().unwrap()];
            io.read_exact(&mut body).unwrap();
            io.get_mut().write_all(b"HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 11\r\nConnection: close\r\n\r\n{\"ok\":true}").unwrap();
            serde_json::from_slice::<serde_json::Value>(&body).unwrap()
        });
        assert!(post_chat_delivery_receipt(&cfg, "original-grant", &key, &receipt).await.is_ok());
        assert_eq!(server.join().unwrap(), serde_json::to_value(&receipt).unwrap());
    }
}
