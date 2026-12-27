import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('../', import.meta.url));
const { chromium } = createRequire(process.env.PLAYWRIGHT_PACKAGE_JSON || import.meta.url)('playwright');
const bundle = await build({
  write:false, bundle:true, outdir:'browser-smoke', platform:'browser', jsx:'automatic',
  define:{'process.env.NODE_ENV':'"production"'},
  stdin:{loader:'tsx',resolveDir:root,contents:`
    import { createRoot } from 'react-dom/client';
    import { useState, useRef } from 'react';
    import { initUIPrefs } from './src/shared/uiPreferences';
    import { setActiveCharacterInfo } from './src/shared/activeCharacter';
    import { t } from './src/shared/i18n';
    import { ChatPanelView } from './src/windows/chat/components/ChatPanelView';
    import { useChatDraftState } from './src/windows/chat/hooks/useChatDraftState';
    import { CurrentCharacterAvatar } from './src/windows/chat/components/preferences/CurrentCharacterAvatar';
    import { CharAvatar } from './src/windows/chat/components/GroupMessageBubble';
    const messages=[{role:'assistant',text:'Hello',id:'1',historyDate:'today'}];
    const engine={get:()=>({mood:'平静'})};
    function Chat() {
      const [avatar,setAvatar]=useState(null);
      const [reply,setReply]=useState(0);
      window.remountReply=()=>setReply(value=>value+1);
      window.selectRole=(id,name,photo)=>{
        setAvatar(photo);
        setActiveCharacterInfo({id,name,avatarRevision:0});
      };
      const chat=useChatDraftState({t,messages});
      const rootRef=useRef(null);
      return <><div id="chat"><ChatPanelView key={reply} {...chat} t={t} engine={engine} headerVisible
        state={{presence:'active',mood:'平静'}} avatars={{her:{},you:{name:'NEVER USER'}}}
        characterAvatarDataUrl={avatar} chatFontSize={14}
        mainLayout="stack" rootRef={rootRef} messages={messages} historyStatus={{kind:'ready'}}
        input={{subscribe:()=>()=>{},get:()=>''}} voice={{isRecording:false}} /></div>
        <div id="settings"><CurrentCharacterAvatar /></div>
        <div id="group"><CharAvatar entry={{label:'👩‍🎨小画家',avatarDataUrl:null}} /></div></>;
    }
    initUIPrefs().then(()=>createRoot(document.getElementById('root')).render(<Chat/>));
  `},
});

const browser = await chromium.launch({channel: process.env.PREVIEW_BROWSER_CHANNEL || (process.platform==='win32'?'msedge':undefined), headless:true});
try {
  const page = await browser.newPage();
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(5000);
  await page.route('**/*',route=>route.request().url()==='https://fixture.invalid/'
    ? route.fulfill({contentType:'text/html',body:'<div id="root"></div>'}) : route.abort());
  await page.goto('https://fixture.invalid/');
  await page.evaluate(()=>{window.__TAURI_INTERNALS__={invoke:async cmd=>cmd==='load_ui_prefs'?'{}':null};});
  await page.addScriptTag({content:bundle.outputFiles.find(x=>x.path.endsWith('.js')).text});
  const avatar='[data-character-avatar]';
  const chat=page.locator('#chat '+avatar);
  await chat.first().waitFor();
  assert.equal(await chat.count(),2,'real header and bubble');
  assert.equal(await page.locator('#group '+avatar).innerText(),'👩‍🎨');
  const select=async(id,name,url=null)=>page.evaluate(args=>window.selectRole(...args),[id,name,url]);
  const check=async expected=>{
    await page.waitForFunction(glyph=>{
      const nodes=Array.from(document.querySelectorAll('#chat [data-character-avatar], #settings [data-character-avatar]'));
      return nodes.length===3 && nodes.every(n=>n.innerText===glyph);
    },expected);
  };
  const photo='data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==';
  await check('A');
  await select('role1','叶瑄');
  await check('叶');
  await select('role1','叶瑄',photo);
  await page.waitForFunction(()=>document.querySelectorAll('#chat [data-character-avatar=image]').length===2);
  // Inspect the first DOM commit, before img.onload can hide a fallback flash.
  const firstFrame=await page.evaluate(()=>new Promise(resolve=>{
    const root=document.querySelector('#chat');
    const start=performance.now();
    const observer=new MutationObserver(()=>{
      observer.disconnect();
      resolve({ms:performance.now()-start, portraits:[...root.querySelectorAll('[data-character-avatar]')]
        .map(node=>node.dataset.characterAvatar)});
    });
    observer.observe(root,{childList:true});
    window.remountReply();
  }));
  assert.deepEqual(firstFrame.portraits,['image','image']);
  console.log('Chat remount to DOM commit (ms)',firstFrame.ms);
  await select('role2','claire','data:image/png;base64,AA==');
  await check('C');
  await select('role3','e\u0301toile');
  await check('É');
  await select('role4','🧑🏽‍🚀星');
  await check('🧑🏽‍🚀');
  await select('','NEVER USER',photo);
  await check('A');
  assert.equal(await chat.locator('img').count(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS: real chat header + assistant bubble + current-role preferences + group; first grapheme, late/broken image, switch, unselected A.');
} finally { await browser.close(); }
