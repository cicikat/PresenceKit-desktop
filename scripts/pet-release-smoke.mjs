// Windows release WebView2 only. Build with the fixture identifier in the work order.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

const id = 'com.presencekit.petfixture20261213';
const exe = path.resolve('src-tauri/target/release/tauri-app.exe');
assert.equal(process.platform, 'win32');
assert(fs.readFileSync(exe).includes(Buffer.from(id)), 'Refusing to run a non-fixture application');
const cache = path.join(process.env.LOCALAPPDATA, 'npm-cache', '_npx');
const pkg = process.env.PLAYWRIGHT_PACKAGE_JSON ?? fs.readdirSync(cache)
  .map(name => path.join(cache, name, 'node_modules/playwright/package.json')).find(file => fs.existsSync(file));
assert(pkg, 'Set PLAYWRIGHT_PACKAGE_JSON');
const { chromium } = createRequire(pkg)('playwright');
const config = path.join(process.env.APPDATA, id);
const work = fs.mkdtempSync(path.join(process.env.TEMP, 'pet-release-'));
fs.mkdirSync(config, { recursive: true });

const routes = new Map([
  ['/auth/whoami', { label: 'qa', scopes: ['*'], profile: 'desktop' }],
  ['/settings/prompt-assets', {
    characters: [{ id: 'qa', label: 'QA', effective_profile: 'default', resolved_chat_model: 'fixture' }],
    active: { active_character: 'qa', enabled_lorebooks: [], enabled_jailbreaks: [] },
    lorebooks: [], jailbreaks: [], dream_presets: [], world_cards: [],
  }],
  ['/desktop/activate', { ok: true }], ['/health', { status: 'ok' }], ['/chat/logs', []],
]);
const server = http.createServer((req, res) => {
  const fixture = routes.get(req.url.split('?')[0]);
  res.writeHead(fixture ? 200 : 404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(fixture ?? {}));
});
server.on('upgrade', (_, socket) => socket.end());
const listen = s => new Promise(resolve => s.listen(0, '127.0.0.1', () => resolve(s.address().port)));
async function until(fn) {
  for (let i = 0; i < 80; i++) {
    const value = await fn();
    if (value) return value;
    await wait(150);
  }
  throw new Error('Timed out: ' + fn);
}

async function exercise(mode, disableGl) {
  const slot = http.createServer();
  const debug = await listen(slot);
  await new Promise(resolve => slot.close(resolve));
  function prefs(style) {
    fs.writeFileSync(path.join(config, 'ui-preferences.json'), JSON.stringify({
      'pet.visual-style': style, 'live2d.settings': { modelDir: '' },
      'room.settings': { characterFile: 'missing.glb', sceneFile: 'missing.glb', renderMode: mode },
    }));
  }
  prefs('network');
  const profile = fs.mkdtempSync(path.join(work, 'wv-'));
  const child = spawn(exe, [], {
    cwd: work, windowsHide: true, stdio: 'ignore',
    env: {
      ...process.env, EMERALD_ADMIN_TOKEN: 'pet-fixture', WEBVIEW2_USER_DATA_FOLDER: profile,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-address=127.0.0.1 --remote-debugging-port='
        + debug + ' --disable-background-networking --no-first-run' + (disableGl ? ' --disable-webgl' : ''),
    },
  });
  let browser, main, pet;
  const pages = () => browser.contexts().flatMap(c => c.pages()).filter(p => /^https?:\/\/tauri\.localhost\//.test(p.url()));
  try {
    browser = await until(() => {
      assert.equal(child.exitCode, null);
      return chromium.connectOverCDP('http://127.0.0.1:' + debug, { timeout: 1500 }).catch(() => null);
    });
    main = await until(() => pages()[0]);
    main.setDefaultTimeout(8000);
    const ribbon = main.getByRole('button', { name: /^(独立桌宠窗|Desktop pet window)$/ });
    await ribbon.waitFor();
    const call = main.getByRole('button', { name: /^(视频通话|Video call)$/ }).first();
    if (!await call.isVisible()) await main.getByRole('button', { name: /^(对话|Chat)$/ }).first().click();
    await call.click();
    const stage = main.locator('.call-room__stage');
    const avatar = stage.locator('[data-character-avatar]');
    const lost = mode === 'model3d' && !disableGl;
    const lose = canvas => canvas.getContext('webgl2').getExtension('WEBGL_lose_context').loseContext();
    if (lost) await stage.locator('canvas').first().evaluate(lose);
    await avatar.waitFor({ state: 'visible' });
    await main.locator('.call-room__composer input').fill('draft');
    await stage.locator('.call-room__fallback button').click();
    await (lost ? stage.locator('canvas').first() : avatar).waitFor({ state: 'visible' });
    assert.equal(await main.locator('.call-room__composer input').inputValue(), 'draft');
    await main.locator('.call-room__hangup').click();
    await call.click();
    await main.locator('.call-room__hangup').click();
    await call.waitFor({ state: 'visible' });
    assert.equal(await stage.count(), 0);
    console.log(mode, { disableGl }, 'call fallback, retry, draft, hang-up and quick exit passed');

    async function open(style) {
      prefs(style);
      await until(async () => (await ribbon.getAttribute('aria-pressed')) === 'false');
      await ribbon.click();
      pet = await until(() => pages().find(p => p.url().includes('window=pet')));
      pet.setDefaultTimeout(8000);
      await pet.locator('.pet-close').waitFor();
      await pet.locator('[data-pet-stage] canvas').waitFor();
      assert.deepEqual(await pet.evaluate(() => [
        getComputedStyle(document.documentElement).backgroundColor,
        getComputedStyle(document.body).backgroundColor,
        getComputedStyle(document.body, '::before').display,
      ]), ['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)', 'none']);
      if (style === 'live2d' || (style === 'model3d' && disableGl)) {
        await pet.locator('[data-pet-fallback]').waitFor();
      }
    }
    await open('network');
    await pet.locator('.pet-close').click();
    await until(() => pet.isClosed());
    await open('live2d');
    const session = await pet.context().newCDPSession(pet);
    await session.send('Debugger.enable');
    let paused = false;
    session.once('Debugger.paused', () => { paused = true; });
    try {
      await session.send('Debugger.pause');
      await until(() => paused);
      await ribbon.click();
      await until(() => pet.isClosed());
    } finally {
      if (!pet.isClosed()) await session.send('Debugger.resume').catch(() => {});
    }
    await open('model3d');
    if (!disableGl) {
      await pet.locator('[data-pet-stage] canvas').evaluate(lose);
      await pet.locator('[data-pet-fallback]').waitFor();
    }
    await main.locator('.main-titlebar__close').click().catch(() => {});
    await until(() => child.exitCode !== null);
    assert.equal(child.exitCode, 0);
    assert(main.isClosed() && pet.isClosed());
    console.log(mode, { disableGl }, 'pet alpha, self-close, reopen, model fallback, parent cleanup passed');
  } finally {
    if (pet && !pet.isClosed()) await pet.evaluate(() => window.__TAURI_INTERNALS__.invoke('destroy_pet_window')).catch(() => {});
    if (main && !main.isClosed()) await main.locator('.main-titlebar__close').click().catch(() => {});
    await browser?.close().catch(() => {});
  }
}

try {
  const port = await listen(server);
  fs.writeFileSync(path.join(config, 'client.local.json'), JSON.stringify({
    backendBase: 'http://127.0.0.1:' + port, websocketBase: 'ws://127.0.0.1:' + port + '/ws/desktop',
    adminToken: 'pet-fixture', sensorConfig: { enabled: false },
    visualPerceptionConfig: { enabled: false, onDemandEnabled: false, cameraOnDemandEnabled: false },
  }));
  await exercise('live2d', false);
  await exercise('model3d', true);
  await exercise('model3d', false);
} finally {
  server.close();
  server.closeAllConnections();
}
