// Cold-entry regression using the real Ribbon and DreamWindow lazy import.
// Run npm.cmd run dev first. No backend or user data is accessed.
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
const cache = path.join(process.env.LOCALAPPDATA, 'npm-cache', '_npx');
const pkg = process.env.PLAYWRIGHT_PACKAGE_JSON || fs.readdirSync(cache)
  .map(x => path.join(cache, x, 'node_modules', 'playwright', 'package.json')).find(x => fs.existsSync(x));
if (!pkg) throw new Error('Install Playwright or set PLAYWRIGHT_PACKAGE_JSON');
const { chromium } = createRequire(pkg)('playwright');
const browser = await chromium.launch({ channel: 'msedge', headless: true });
const page = await browser.newPage({ viewport: { width: 1000, height: 900 }, deviceScaleFactor: Number(process.env.DREAM_ENTRY_DPR || 1) });
const errors = [];
const requests = [];
page.on('request', request => requests.push(new URL(request.url()).pathname));
page.on('pageerror', error => errors.push(String(error)));
await page.route('**/dream-entry-fixture', route => route.fulfill({ contentType: 'text/html', body: `<html><head><style>html,body,#fixture{margin:0;height:100%}</style></head><body><div id="fixture" class="chat-ui"></div><script type="module">
import RefreshRuntime from '/@react-refresh';RefreshRuntime.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;window.__vite_plugin_react_preamble_installed__=true;
await import('/src/shared/theme/globals.css');
const {default:React}=await import('/node_modules/.vite/deps/react.js');const {default:{createRoot}}=await import('/node_modules/.vite/deps/react-dom_client.js');const {Ribbon}=await import('/src/windows/chat/components/Ribbon.tsx');
const root=createRoot(document.getElementById('fixture'));
window.renderRibbon=(playModeEnabled=true,dreamWindowOpen=false)=>root.render(React.createElement(Ribbon,{playModeEnabled,dreamWindowOpen,onDreamIntent:()=>window.dreamReady=import('/src/windows/dream/DreamWindow.tsx'),onDreamToggle:()=>window.renderRibbon(true,true)}));window.renderRibbon();
</script></body></html>` }));
const report = [];
async function sample(label) {
  report.push(await page.evaluate(label => {
    const root = document.querySelector('.chat-ribbon');
    const scroll = root.querySelector('.chat-ribbon__scroll');
    const measure = element => ({ rect: element.getBoundingClientRect().toJSON(), scrollTop: element.scrollTop,
      scrollHeight: element.scrollHeight, clientHeight: element.clientHeight });
    return { label, root: measure(root), header: measure(scroll), footer: measure(root.querySelector('.chat-ribbon__footer')),
      button: measure(root.querySelector('.dream-entry__button')), moon: measure(root.querySelector('.dream-entry__moon')),
      viewport: [innerWidth, innerHeight], dpr: devicePixelRatio, activeElement: document.activeElement?.getAttribute('aria-label'),
      styles: [...document.querySelectorAll('style[data-vite-dev-id]')].map(e => e.getAttribute('data-vite-dev-id')) };
  }, label));
}
fs.mkdirSync('.tmp', { recursive: true });
try {
  await page.goto('http://127.0.0.1:1420/dream-entry-fixture');
  await page.locator('.dream-entry__button').waitFor();
  await sample('cold-before-intent');
  if (requests.some(path => path.endsWith('/DreamWindow.tsx') || path.endsWith('/DreamTokens.css')))
    throw new Error('Cold entry unexpectedly loaded the DreamWindow bundle');
  await page.screenshot({ path: '.tmp/dream-entry-cold.png' });
  await page.locator('.dream-entry__button').hover();
  await page.evaluate(() => window.dreamReady);
  await sample('after-hover-preload');
  await page.screenshot({ path: '.tmp/dream-entry-warm.png' });
  await page.mouse.move(500, 100);
  await page.setViewportSize({ width: 1000, height: 430 });
  await page.locator('.chat-ribbon__scroll').evaluate(e => e.scrollTop = 1000);
  await sample('short-scrolled');
  await page.setViewportSize({ width: 1000, height: 900 });
  await sample('restored');
  await page.locator('.dream-entry__button').focus();
  await sample('focused');
  await page.locator('.dream-entry__button').click();
  await page.waitForFunction(() => document.querySelector('.dream-entry__button').classList.contains('is-active'));
  await sample('active');
  await page.evaluate(() => window.renderRibbon(false, false));
  await page.waitForFunction(() => !document.querySelector('.dream-entry__button').classList.contains('is-active'));
  await sample('play-off');
  for (const theme of ['celadon-tea', 'presence-glass']) {
    await page.evaluate(async id => {
      const { applyTheme, applyThemeCss } = await import('/src/shared/theme/loader.ts');
      const manifest = await (await fetch('/themes/' + id + '/theme.json')).json();
      applyTheme(manifest);
      applyThemeCss(id, await (await fetch('/themes/' + id + '/theme.css')).text());
    }, theme);
    await sample('theme-' + theme);
  }
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await sample('reduced-motion');
  await page.reload();
  await page.locator('.dream-entry__button').waitFor();
  await sample('cold-reload');
  if (report[0].styles.some(path => path.endsWith('/DreamTokens.css')))
    throw new Error('Cold entry owns the full Dream stylesheet');
  fs.writeFileSync('.tmp/dream-entry-evidence.json', JSON.stringify({ report, errors }, null, 2));
  console.log(JSON.stringify(report.map(x => ({ label: x.label, button: [x.button.rect.width, x.button.rect.height],
    moon: [x.moon.rect.width, x.moon.rect.height], scrollTop: x.header.scrollTop, footerY: x.footer.rect.y })), null, 2));
  if (report.filter(x => ['cold-before-intent', 'after-hover-preload', 'restored', 'play-off', 'cold-reload'].includes(x.label)).some(x => x.header.scrollTop !== 0 || x.footer.rect.y !== report[0].footer.rect.y))
    throw new Error('Dream preload moved the Ribbon');
  if (errors.length) throw new Error(errors.join('\n'));
  if (report.some(x => Math.abs(x.button.rect.width - 38) > 1 || Math.abs(x.button.rect.height - 38) > 1 || Math.abs(x.moon.rect.height - 14) > 1))
    throw new Error('Dream entry collapses; see .tmp/dream-entry-evidence.json');
} finally { await browser.close(); }