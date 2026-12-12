// Real application shell, synthetic Tauri and local-only Edge. No credential, API host or model needed.
import fs from 'node:fs';
const common = fs.readFileSync('scripts/client-fixes-browser.mjs','utf8').replaceAll('\r\n','\n');
const bootstrap = common.slice(0,common.indexOf('try {\n await page.goto'));
const fixture = `
 const site = window.site ?? 'a';
 const role = site==='a' ? 'role-a' : 'role-b';
 const title = site==='a' ? 'Alto' : 'Beta';
 if (cmd==='load_ui_prefs') return '{}';
 if (cmd==='get_token_status') return {configured:!!window.site,prefix:'fixture'};
 if (cmd==='test_backend_auth') {
   if(args.adminToken==='late') await new Promise(r=>window.releaseProbe=r);
   if(!['fixture','late'].includes(args.adminToken)) throw 'HTTP 401';
   return {label:'fixture',scopes:[]};
 }
 if (cmd==='save_client_config') {
   if(args.adminToken!=='fixture')window.staleSave=true;
   window.site = args.backendBase.includes('beta') ? 'b':'a';
   return;
 }
 if (cmd==='load_public_client_config') return {backendBase:'http://'+title.toLowerCase()+'.invalid',websocketBase:'ws://'+title.toLowerCase()+'.invalid/ws/desktop'};
 if (cmd==='reality_connection_key') return site;
 if (cmd==='get_prompt_assets') {
   if(window.holdRead){window.holdRead=false;await new Promise(r=>window.releaseRead=r);}
   return {characters:[{id:role,label:title}],active:{active_character:role},lorebooks:[],jailbreaks:[],dream_presets:[],world_cards:[]};
 }
 if (cmd==='get_character_avatar') return site==='a'?'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==':null;
 if (cmd==='open_reality_session') {
   if (args.charId!==role) { if(args.charId)window.wrongScope=true; throw 'HTTP 404: character_unavailable'; }
   return {session_id:role,char_id:role,owner_id:'fixture',domain:'reality',connection_key:site,expires_at:Date.now()/1000+3600};
 }
 if (cmd==='load_chat_log_day') return {entries:[{user:title+' question',assistant:title+' answer',ts:Date.now()/1000-30}],raw_fallback:false};
 if (cmd==='conversation_request' && args.action==='state') return {revision:2,history_revision:1,executions:[],withdrawn_requests:[],recent_terminal:[],visibility:[]};
 if (cmd==='conversation_request' && args.action==='tasks') {
   if (site==='b') throw 'HTTP 404';
   if(window.holdGrant){window.holdGrant=false;await new Promise(r=>window.releaseGrant=r);throw 'HTTP 401';}
   if (window.taskOffline) {window.offlineChecks=(window.offlineChecks||0)+1; throw 'HTTP 503';}
   if (!window.task || site!=='a') return {tasks:[]};
   const task = window.task;
   return {tasks:[task,{...task,status:'queued',revision:1,reply:undefined}]};
 }
 if (cmd==='conversation_request' && args.action==='task_ack') {
   if(args.body.msg_id!==window.task.reply.msg_id || args.body.task_id!==window.task.task_id)window.badAck=true;
   window.acks=(window.acks||0)+1;
   return {ok:true};
 }
 if (cmd==='send_chat') {
   if (site==='b') throw 'CHAT_REQUEST_INTERRUPTED';
   const now=Date.now()/1000;
   window.task={task_id:'a'.repeat(32),request_id:args.requestId,turn_id:'',revision:2,status:'running',
     summary:'Fixture task',created_at:now,updated_at:now};
   throw 'CHAT_REQUEST_INTERRUPTED';
 }
 if (cmd==='get_chat_request') return {status:'failed',request_id:args.requestId};
 if (cmd==='list_live2d_models') return [];
 if (cmd==='native_ws_connect') throw 'fixture WS offline';
`;
const checks = `
const server=await createServer({cacheDir:'.tmp/entry-cache',server:{host:'127.0.0.1',port:15405,strictPort:true,hmr:false}});
const problems=[];
const verify=(ok,message)=>{if(!ok) problems.push(message)};
const calls=cmd=>page.evaluate(cmd=>window.calls.filter(c=>c.cmd===cmd).length,cmd);
const password=page.locator('input[type=password]').first();
const card=page.locator('[data-task-id]');
const event=type=>page.evaluate(async type=>(await import('/src/shared/api/ws.ts')).wsClient._handleMessage(JSON.stringify({type,char_id:'role-a',domain:'reality'})),type);
try {
 await server.listen();
 page.setDefaultTimeout(20000);
 await page.route('**/*',route=>new URL(route.request().url()).origin==='http://127.0.0.1:15405'?route.continue():route.abort());
 await page.goto('http://127.0.0.1:15405');
 await password.fill('wrong');await password.press('Enter');
 await page.getByText('请检查后端地址和 token。').waitFor();
 check(await calls('save_client_config')===0,'invalid configuration persisted');
 await password.fill('late');await password.press('Enter');
 await page.waitForFunction(()=>!!window.releaseProbe);
 await password.fill('fixture');
 await page.evaluate(()=>window.releaseProbe());
 await page.waitForFunction(()=>!document.querySelector('input[type=password]')?.closest('div')?.parentElement?.querySelector('button:disabled'));
 check(await password.inputValue()==='fixture' && await calls('save_client_config')===0,'late probe overwrote newer input');
 await password.press('Enter');
 await page.getByText('Alto question',{exact:true}).waitFor();
 await page.locator('.chat-panel [data-character-avatar=image]').first().waitFor();
 console.log('PASS first configuration, incorrect → corrected, portrait and history');
 await page.evaluate(()=>window.taskOffline=true);
 await page.locator('textarea').fill('fixture work');await page.locator('textarea').press('Enter');
 await page.waitForFunction(()=>window.calls.some(c=>c.cmd==='get_chat_request'));
 const retry=page.getByRole('button',{name:'发送失败，点击重新发送'});
 await page.waitForFunction(()=>window.offlineChecks>0);
 verify(!await retry.count(),'failed parent offered retry before an inbox read');
 await page.evaluate(()=>window.taskOffline=false);
 await page.getByRole('button',{name:'暂时查不到进度 · 重新查询'}).click();
 await card.getByText('运行中').waitFor();
 verify(!await retry.count(),'dispatched task coexists with a resend button');
 await page.evaluate(()=>window.taskOffline=true);
 await card.locator('button').click();await card.getByText('暂时查不到进度').waitFor();
 verify(!await retry.count(),'offline task coexists with a resend button');
 await page.evaluate(()=>{
   window.taskOffline=false;
   window.task={...window.task,revision:3,status:'succeeded',reply:{msg_id:'c'.repeat(32),turn_id:'d'.repeat(32),
    ts:Date.now()/1000,content:'Fixture finished',artifacts:[{id:'b'.repeat(32),filename:'ledger.txt',size:8,previewable:true}]}};
 });
 await event('chat_tasks_changed');
 await card.getByText('已完成').waitFor();
 await page.waitForFunction(()=>window.acks===1);
 await page.getByText('Fixture finished',{exact:true}).waitFor();
 await event('chat_tasks_changed');
 await card.locator('button').click();
 await page.waitForTimeout(250);
 check(await card.count()===1 && await page.getByText('Fixture finished',{exact:true}).count()===1,'duplicate receipt');
 check(await page.getByText('ledger.txt',{exact:true}).count()===1,'artifact lost or duplicated');
 check(await calls('send_chat')===1 && await page.evaluate(()=>window.acks===1&&!window.badAck),'duplicate send/ack');
 verify(!await retry.count(),'completed task coexists with a resend button');
 console.log('PASS task invalidation, offline progress, one reply/attachment and scoped ACK');
 await page.evaluate(()=>{window.holdRead=true;window.holdGrant=true});
 await event('hello_ack');
 await page.waitForFunction(()=>!!window.releaseRead && !!window.releaseGrant);
 await page.getByRole('button',{name:'客户端偏好设置',exact:true}).first().click();
 await page.getByRole('tab',{name:/常规/}).click();
 await page.getByPlaceholder('http://127.0.0.1:8080').fill('http://beta.invalid');
 await password.fill('fixture');
 await page.getByRole('button',{name:'保存',exact:true}).click();
 await page.getByRole('button',{name:'确认修改',exact:true}).click();
 await page.getByText(/已保存，正在重新连接/).waitFor();
 await page.evaluate(()=>{window.releaseGrant();window.releaseRead()});
 await page.waitForFunction(()=>window.wrongScope || document.body.innerText.includes('Beta question'));
 await page.waitForTimeout(450);
 const result=await page.evaluate(()=>({
   wrongScope:!!window.wrongScope,staleSave:!!window.staleSave,role:JSON.parse(localStorage.getItem('emerald.ui.character.active')).id,
   oldPortrait:!!document.querySelector('.chat-panel [data-character-avatar=image]'),
   history:document.body.innerText.includes('Beta question'), oldCard:!!document.querySelector('[data-task-id]'),
 }));
 console.log('After changing server with old response delayed and new WS offline:',result);
 verify(!result.staleSave && !result.wrongScope && result.role==='role-b' && !result.oldPortrait && result.history && !result.oldCard,'backend switch reused a previous identity');
 check(await page.evaluate(()=>!localStorage.getItem('presencekit.auth.manualRetry')),'old 401 invalidated new authorization');
 await page.keyboard.press('Escape');
 await page.locator('textarea').fill('unsupported tasks fixture');await page.locator('textarea').press('Enter');
 await retry.waitFor();
 check(await retry.count()===1 && await calls('send_chat')===2,'legacy explicit failure or automatic resend');
 console.log('PASS legacy tasks 404 still allows manual retry on explicit failure');
 check(!errors.length,errors.join(';'));
 console.log('FAILURES',problems);
 check(!problems.length,problems.join('; '));
} finally { await browser.close();await server.close(); }
`;
const src=bootstrap.replace('window.calls.push({cmd,args});','window.calls.push({cmd});'+fixture);
const entry='.tmp/desktop-entry-check.mjs';
fs.mkdirSync('.tmp',{recursive:true});
fs.writeFileSync(entry,"import { createServer } from 'vite';\n"+src+checks);
await import('../'+entry);
