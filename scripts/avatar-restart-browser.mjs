// Reuse the isolated main-window IPC fixture; exercise startup and reconnect only.
import fs from 'node:fs';
let script=fs.readFileSync('scripts/client-fixes-browser.mjs','utf8');
script=script.slice(0,script.indexOf('const check ='));
script=script.replace("if(cmd==='get_character_avatar')return null;", "if(cmd==='get_character_avatar'){if(!window.avatarReady){window.avatarFailed=true;throw 'HTTP 503';}return 'data:image/png;base64,'+window.avatarPng;}");
script+=`
await page.route('https://fonts.googleapis.com/**',route=>route.abort());
await page.addInitScript(()=>{
  const invoke=window.__TAURI_INTERNALS__.invoke;
  window.__TAURI_INTERNALS__.invoke=async(cmd,args)=>{
    if(cmd==='reality_connection_key')return 'avatar-fixture';
    if(cmd==='open_reality_session')return {session_id:'avatar-session',char_id:args.charId,owner_id:'fixture',domain:'reality',connection_key:'avatar-fixture',expires_at:Date.now()/1000+3600};
    return invoke(cmd,args);
  };
});
try {
  for(let run=0;run<2;run++){
    await page.goto('http://localhost:1420',{waitUntil:'domcontentloaded'});
    await page.getByText('My previous message',{exact:true}).waitFor();
    await page.evaluate(async()=>{
      window.avatarReady=true;
      window.avatarPng='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6v0kAAAAASUVORK5CYII=';
      const {wsClient}=await import('/src/shared/api/ws.ts');wsClient._setState('connected');
    });
    await page.waitForFunction(()=>[...document.images].some(i=>i.src.includes(window.avatarPng)));
    await page.evaluate(async()=>{
      window.avatarReady=false;
      window.avatarFailed=false;
      const {wsClient}=await import('/src/shared/api/ws.ts');
      wsClient._setState('disconnected');
      wsClient._setState('connected');
    });
    await page.waitForFunction(()=>window.avatarFailed);
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    if(!await page.evaluate(()=>[...document.querySelectorAll('[data-character-avatar] img')].some(i=>i.src.includes(window.avatarPng)))) {
      throw Error('Transient reconnect failure cleared the current avatar');
    }
  }
  console.log('PASS restart + delayed backend reconnect avatar refresh');
  await page.screenshot({path:'.tmp/avatar-restart.png'});
}finally{await browser.close();}
`;
const file='.tmp/avatar-restart-fixture.mjs';
fs.writeFileSync(file,script.replace(/\r?\n/g,'\r\n'));
await import('../'+file);
