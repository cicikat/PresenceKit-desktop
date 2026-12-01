import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
const cache=path.join(process.env.LOCALAPPDATA,'npm-cache','_npx');
const pkg=fs.readdirSync(cache).map(x=>path.join(cache,x,'node_modules/playwright/package.json')).find(x=>fs.existsSync(x));
const {chromium}=createRequire(pkg)('playwright');
const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1000,height:900}});
await page.route('**/ribbon-fixture', route=>route.fulfill({contentType:'text/html',body:`<html><head><style>html,body,#fixture{margin:0;height:100%;}*{box-sizing:border-box}</style></head><body><div id="fixture"></div><script type="module">
import RefreshRuntime from '/@react-refresh';RefreshRuntime.injectIntoGlobalHook(window);window.$RefreshReg$=()=>{};window.$RefreshSig$=()=>type=>type;window.__vite_plugin_react_preamble_installed__=true;
await import('/src/shared/theme/globals.css');
const {default:React}=await import('/node_modules/.vite/deps/react.js');const {default:{createRoot}}=await import('/node_modules/.vite/deps/react-dom_client.js');const {Ribbon}=await import('/src/windows/chat/components/Ribbon.tsx');
const root=createRoot(document.getElementById('fixture'));window.renderRibbon=(playModeEnabled)=>root.render(React.createElement(Ribbon,{playModeEnabled}));window.renderRibbon(true);</script></body></html>`}));
const errors=[];page.on('pageerror',e=>errors.push(String(e)));
await page.goto('http://127.0.0.1:1420/ribbon-fixture');
try { await page.locator('.chat-ribbon__footer').waitFor({timeout:15000}); } catch(e) { console.log(JSON.stringify({errors,url:page.url()})); await browser.close(); throw e; }
const report=[];
async function sample(label){report.push(await page.evaluate(label=>{const root=document.querySelector('.chat-ribbon'),scroll=root.querySelector('.chat-ribbon__scroll'),footer=root.querySelector('.chat-ribbon__footer');const m=e=>({rect:e.getBoundingClientRect().toJSON(),scrollTop:e.scrollTop,scrollHeight:e.scrollHeight,clientHeight:e.clientHeight});return {label,root:m(root),header:m(scroll),footer:m(footer),activeElement:document.activeElement?.outerHTML.slice(0,180),viewport:[innerWidth,innerHeight],dpr:devicePixelRatio,separators:[...root.querySelectorAll('div')].filter(e=>e.style.height==='1px').map(m)}},label));}
await sample('roomy');
await page.setViewportSize({width:1000,height:430});await page.locator('.chat-ribbon__scroll').evaluate(e=>e.scrollTop=1000);await sample('short-scrolled');
for(let i=0;i<18;i++)await page.keyboard.press('Tab');await sample('keyboard');
await page.setViewportSize({width:1000,height:900});await sample('restored');
await page.evaluate(()=>window.renderRibbon(false));await page.waitForTimeout(100);await sample('play-off');
fs.mkdirSync('.tmp',{recursive:true});fs.writeFileSync('.tmp/ribbon-layout-evidence.json',JSON.stringify({report,errors},null,2));
await browser.close();
const roomy=report.filter(x=>['roomy','restored','play-off'].includes(x.label));
if(errors.length || roomy.some(x=>x.header.scrollTop!==0 || Math.abs(x.header.scrollHeight-x.header.clientHeight)>1 || Math.abs(x.footer.rect.bottom-(x.viewport[1]-12))>1)) throw new Error('Ribbon geometry regression; see .tmp/ribbon-layout-evidence.json');
if(report.find(x=>x.label==='short-scrolled').header.scrollTop<=0) throw new Error('Short window cannot scroll');
console.log(JSON.stringify(report.map(x=>({case:x.label,scrollTop:x.header.scrollTop,scrollHeight:x.header.scrollHeight,clientHeight:x.header.clientHeight,footerY:x.footer.rect.y,separatorHeights:x.separators.map(s=>s.rect.height)})),null,2));