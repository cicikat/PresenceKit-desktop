"""Headless Edge acceptance against an isolated 10E backend and production ChatPanel."""
import argparse
import json
import time
import uuid
from urllib import error, request
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright


MOCK = r"""
({backend, role, recovered, expected}) => {
  localStorage.setItem('emerald.chat.lastDesktopWakeAt', String(Date.now()));
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = {unregisterListener: () => {}};
  window.receiptCalls = [];
  window.mockCommands = [];
  let callback = 0;
  const helper = (path, session, payload, requestId) => window.fixtureFetch({path, session, payload, requestId});
  const withWs = async (packet) => {
    const module = performance.getEntriesByType('resource')
      .find(entry => new URL(entry.name).pathname === '/src/shared/api/ws.ts')?.name;
    const {wsClient} = await import(module || '/src/shared/api/ws.ts');
    wsClient._handleMessage(JSON.stringify(packet));
  };
  window.__TAURI_INTERNALS__ = {
    metadata: {currentWindow: {label: 'main'}, currentWebview: {label: 'main'}},
    transformCallback: () => ++callback, unregisterCallback: () => {}, convertFileSrc: p => p,
    invoke: async (cmd, a = {}) => {
      window.mockCommands.push(cmd);
      if (cmd === 'get_token_status') return {configured: true, prefix: 'fixture'};
      if (cmd === 'load_ui_prefs') return JSON.stringify({'character.active': {id: role, name: 'Fixture', avatarRevision: 0}});
      if (cmd === 'save_ui_prefs') return;
      if (cmd === 'load_public_client_config') return {backendBase: backend};
      if (cmd === 'reality_connection_key') return 'fixture-only';
      if (cmd === 'open_reality_session') return {...await helper('/v1/sessions', null, {char_id: a.charId}), connection_key: 'fixture-only'};
      if (cmd === 'get_prompt_assets') return {characters: [{id: role, label: 'Fixture'}], active: {active_character: role}, lorebooks: [], jailbreaks: [], dream_presets: [], world_cards: []};
      if (cmd === 'load_chat_log_dates') return {dates: [new Date().toISOString().slice(0, 10)]};
      if (cmd === 'load_chat_log_day') return {entries: [{user: 'Fixture seed input', assistant: 'Fixture seed reply', ts: Date.now()/1000}], raw_fallback:false};
      if (cmd === 'read_avatars_json') return '{}';
      if (cmd === 'group_list' || cmd.startsWith('list_')) return [];
      if (cmd === 'get_character_avatar') return null;
      if (cmd === 'load_mood_state') return {current:'平静'};
      if (cmd === 'load_activity_state') return {activity:'idle'};
      if (cmd === 'load_desktop_tts_settings') return {enabled:false};
      if (cmd === 'native_ws_connect') return 1;
      if (cmd === 'plugin:window|get_all_windows') return [];
      if (cmd === 'device_file_status') return {state: 'disabled', grants: [], recent: []};
      if (cmd === 'get_visual_perception_settings') return {enabled:false,onDemandEnabled:false,sampleIntervalSeconds:300,status:{lastAttemptAt:null,lastPushAt:null,lastResult:'idle',failureCount:0}};
      if (cmd === 'computer_use_status' || cmd === 'computer_use_agent_status') return {state: 'closed'};
      if (cmd === 'conversation_request') return {visibility: [], executions: [], mutations: [], revision: 0};
      if (cmd === 'load_today_moments') return [];
      if (cmd === 'get_tts_auto_play') return {chat:false, room:false};
      if (cmd === 'get_desktop_tts') return {enabled:false};
      if (cmd === 'get_design_satellite_capabilities') return {platform:'windows',status:'supported',capabilities:[]};
      if (cmd === 'plugin:event|listen') return ++callback;
      if (cmd === 'send_chat') {
        const result = await helper('/desktop/chat', a.sessionId, {message: a.message}, a.requestId);
        if (!result.delivery_receipt) throw new Error('fixture final reply lacked a receipt');
        if (recovered) throw 'CHAT_RESPONSE_TIMEOUT';
        const message = {request_id: a.requestId, turn_id: result.turn_id, msg_id: result.msg_id, char_id: role, domain: 'reality'};
        await withWs({...message, type: 'message_stream_start'});
        await withWs({...message, type: 'message_stream_delta', delta: expected});
        await withWs({...message, type: 'message_stream_end'});
        window.releaseCanonical = () => withWs({...message, type: 'channel_message', content: result.reply, source: 'reality'});
        return result;
      }
      if (cmd === 'get_chat_request') return helper('/desktop/chat/requests/' + a.requestId, a.sessionId);
      if (cmd === 'confirm_chat_delivery_receipt') {
        const transcript = document.querySelector('[data-chat-region="transcript"]');
        const isInTranscript = transcript?.textContent?.includes(expected) ?? false;
        const reply = await helper('/v1/chat/delivery-receipts', a.sessionId, a.receipt);
        window.receiptCalls.push({isInTranscript, accepted: reply.ok === true});
        return;
      }
      return {};
    },
  };
}
"""


class NoRedirect(request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--frontend", default="http://127.0.0.1:1433")
    parser.add_argument("--backend", required=True)
    parser.add_argument("--role", default="fixture_peer")
    parser.add_argument("--recover", action="store_true")
    args = parser.parse_args()
    for url in (args.frontend, args.backend):
        parts = urlsplit(url)
        if parts.scheme != "http" or parts.hostname != "127.0.0.1" or parts.path or parts.username:
            parser.error("Only isolated http://127.0.0.1:<port> addresses are allowed.")

    def fixture_fetch(data):
        body = data.get("payload")
        headers = {"Authorization": "Bearer desktop-fixture", "Content-Type": "application/json"}
        if data.get("session"):
            headers["X-Presence-Session"] = data["session"]
        if data.get("requestId"):
            headers["X-Presence-Chat-Request"] = data["requestId"]
        path = data["path"]
        if not (path in ("/desktop/chat", "/v1/sessions", "/v1/chat/delivery-receipts")
                or path.startswith("/desktop/chat/requests/")):
            raise ValueError("unsupported fixture path")
        req = request.Request(args.backend + path,
                              data=json.dumps(body).encode("utf-8") if body is not None else None,
                              headers=headers, method="POST" if body is not None else "GET")
        try:
            with request.build_opener(request.ProxyHandler({}), NoRedirect).open(req, timeout=30) as response:
                return json.load(response)
        except error.HTTPError as exc:
            raise RuntimeError(f"fixture rejected {req.method}: HTTP {exc.code}") from None

    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="msedge", headless=True, args=["--disable-gpu", "--no-proxy-server"])
        page = browser.new_page(reduced_motion='reduce')
        page_errors = []
        console_errors = []
        page.on('console', lambda entry: console_errors.append(entry.text) if entry.type in {'error', 'warning'} else None)
        page.on("pageerror", lambda err: page_errors.append(str(err)))
        page.route("**/*", lambda route: (
            route.continue_() if route.request.url.startswith(args.frontend + "/") else route.abort()))
        page.expose_function("fixtureFetch", fixture_fetch)
        expected = "等你周五面试结束，我再问问你怎么样"
        page.add_init_script(script=f"({MOCK})({json.dumps(dict(backend=args.backend, role=args.role, recovered=args.recover, expected=expected))})")
        page.goto(args.frontend)
        try:
            page.get_by_text("Fixture seed input", exact=True).wait_for(timeout=20000)
        except Exception:
            print("startup", page.locator("body").inner_text()[:600], page_errors,
                  page.evaluate("window.mockCommands"), console_errors[-15:])
            raise
        page.locator("textarea").fill("聊一聊")
        page.locator("textarea").press("Enter")
        if not args.recover:
            page.wait_for_function("typeof window.releaseCanonical === 'function'")
            page.get_by_text(expected, exact=True).wait_for()
            assert not page.evaluate("window.receiptCalls"), "stream text triggered receipt"
            page.evaluate("window.releaseCanonical()")
        page.wait_for_function("window.receiptCalls.length === 1", timeout=20000)
        result = page.evaluate("window.receiptCalls")
        assert result == [{"isInTranscript": True, "accepted": True}], (
            result, page.locator('[data-chat-region="transcript"]').inner_text()[:400])
        assert not page_errors, page_errors
        fresh_grant = fixture_fetch(dict(path="/v1/sessions", payload={"char_id": args.role}))
        lookup = fixture_fetch(dict(path="/desktop/chat", session=fresh_grant["session_id"],
            payload={"message": "你上次答应了我什么？"}, requestId=f"dc-{int(time.time() * 1000)}-{uuid.uuid4().hex}"))
        assert expected in lookup["reply"] and "等待条件" in lookup["reply"], "receipt did not admit the promise"
        print("PASS: accepted final row, one scoped receipt, and commitment visible from a new grant without quoting")
        browser.close()


if __name__ == "__main__":
    main()
