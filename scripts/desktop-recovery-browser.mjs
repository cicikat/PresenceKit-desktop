// Isolated real UI with mocked native IPC. No backend or saved credentials.
import fs from 'node:fs';
const common = fs.readFileSync('scripts/client-fixes-browser.mjs', 'utf8').replaceAll('\r\n', '\n');
const bootstrap = common.slice(0, common.indexOf('try {\n await page.goto'));
const fixture = `
 if (cmd==='verify_saved_token') {
   sessionStorage.probes=String(Number(sessionStorage.probes||0)+1);
   if(sessionStorage.auth==='bad') throw 'HTTP 401';
   if(sessionStorage.auth==='limited') throw 'HTTP 429|retry_after=300';
   return {label:'desktop',scopes:[]};
 }
 if (cmd==='test_backend_auth') {
   if(args.adminToken!=='fixture-ok')throw 'HTTP 401';
   return {label:'desktop',scopes:[]};
 }
 if (cmd==='save_client_config') {
   window.savedCorrect=args.adminToken==='fixture-ok';
   if(window.savedCorrect) sessionStorage.auth='ok';
   return;
 }
 if(cmd==='load_public_client_config') return {backendBase:'http://fixture.invalid',websocketBase:'ws://fixture.invalid/ws/desktop'};
 if(cmd==='reality_connection_key') return 'fixture';
 if(cmd==='open_reality_session')return {session_id:'s',char_id:args.charId,owner_id:'fixture',domain:'reality',connection_key:'fixture',expires_at:Date.now()/1000+3600};
 if(cmd==='load_chat_log_dates' && sessionStorage.failHistory)throw 'HTTP 409';
 if(cmd==='dream_get_state'){
   if(window.offline) throw 'HTTP 503';
   const id=sessionStorage.active;
   const state={status:id?'DREAM_ACTIVE':'REALITY_CHAT',dream_id:id||null,dream_mode:'sandbox',blocks_chat:Boolean(id)};
   if(window.holdRead){window.holdRead=false;await new Promise(r=>window.releaseOld=r)}
   return state;
 }
 if(cmd==='dream_enter'){
   await new Promise(r=>window.enterAck=r);
   sessionStorage.active='one';return {ok:true,dream_id:'one',dream_mode:'sandbox'};
 }
 if(cmd==='dream_wake'){
   if(!args.dreamId||args.dreamId!==sessionStorage.active)throw 'HTTP 409';
   if(window.denyWake)throw 'HTTP 503';
   delete sessionStorage.active;delete sessionStorage.failHistory;
   return {retained:false,closed_now:true,archive_ok:true};
 }
 if(cmd==='dream_get_capabilities')return {supported_modes:['sandbox']};
 if(cmd==='dream_list_archive')return {items:[],has_more:false};
 if(cmd==='dream_list_scenarios')return {scenarios:[]};
 if(cmd==='list_live2d_models')return [];
 if(cmd==='conversation_request' && args.action==='state' && sessionStorage.validProjection) return {revision:2,history_revision:1,executions:[],withdrawn_requests:[],recent_terminal:[],visibility:[]};
 if(cmd==='send_chat' && window.rejected)throw 'CHAT_NOT_EXECUTED';
`;
const checks = `
const server=await createServer({cacheDir:'.tmp/recovery-cache',server:{host:'127.0.0.1',port:15397,strictPort:true,hmr:false}});
const open=()=>page.locator('.dream-entry__button').click();
const cover=page.locator('.dream-cover__enter');
const wake=page.locator('.dream-bookbar__wake');
const closed=()=>page.locator('.dream-theme').waitFor({state:'detached'});
const calls=cmd=>page.evaluate(cmd=>window.calls.filter(c=>c.cmd===cmd).length,cmd);
const password=page.locator('input[type=password]').first();
try {
 await server.listen();
 page.setDefaultTimeout(15000);
 await page.route('**/*', route=>new URL(route.request().url()).origin==='http://127.0.0.1:15397'?route.continue():route.abort());
 page.on('console', m=>{ if(m.text().includes('[bootstrap]')) console.error(m.text().slice(0,250)); });
 await page.goto('http://127.0.0.1:15397');
 await page.getByText('My previous message',{exact:true}).waitFor();
 await page.evaluate(()=>{sessionStorage.validProjection='yes';window.rejected=true;});
 await page.locator('textarea').fill('fixture-reject');await page.locator('textarea').press('Enter');
 await page.waitForFunction(()=>window.calls.some(c=>c.cmd==='dream_get_state'));
 await page.waitForTimeout(250);
 check(!(await page.locator('body').innerText()).includes('返回梦境'),'idle rejection mislabeled');
 await page.evaluate(()=>{sessionStorage.active='existing';});
 await page.locator('textarea').fill('fixture-dream');await page.locator('textarea').press('Enter');
 await page.getByText(/返回梦境，点击/).waitFor();
 await page.evaluate(()=>{delete sessionStorage.active;window.rejected=false});
 console.log('PASS incomplete conversation snapshot, idle vs true dream rejection');
 await open();await cover.click();
 await page.waitForFunction(()=>!!window.enterAck);
 await page.locator('.dream-bookbar > button').first().click();
 await page.evaluate(()=>window.enterAck());
 await closed();
 check(await calls('dream_wake')===1,'queued return did not wake exactly once');
 console.log('PASS queued exit after delayed entry');
 await open();await cover.waitFor();
 await page.evaluate(()=>{window.holdRead=true;window.enterAck=null});
 await page.waitForFunction(()=>!!window.releaseOld);
 await cover.click();await page.waitForFunction(()=>!!window.enterAck);
 await page.evaluate(()=>window.enterAck());
 await wake.waitFor();
 await page.evaluate(()=>window.releaseOld());
 await page.waitForTimeout(250);
 check(await wake.isVisible(),'late idle acknowledgement closed the active dream');
 await page.evaluate(()=>{window.denyWake=true});
 await wake.click();
 await page.getByText(/醒来请求失败/).waitFor();
 check(await wake.isEnabled(),'failed wake lost retry');
 await page.evaluate(()=>sessionStorage.failHistory='yes');
 await page.reload();
 await open(); await wake.click(); await closed();
 await page.getByText('My previous message',{exact:true}).waitFor();
 console.log('PASS stale idle, failed wake, reload while active, history recovery');
 await page.evaluate(()=>window.offline=true);
 await open(); await page.locator('.dream-theme__stage button').waitFor();
 await page.evaluate(()=>window.offline=false);
 await page.locator('.dream-theme__stage button').click(); await cover.waitFor();
 await page.locator('.dream-bookbar > button').first().click();await closed();
 await page.getByRole('button',{name:'客户端偏好设置',exact:true}).first().click();
 await page.getByRole('tab',{name:/常规/}).click();
 await password.fill('fixture-wrong');
 await page.getByRole('button',{name:'保存',exact:true}).click();
 await page.getByRole('button',{name:'确认修改',exact:true}).click();
 await page.getByText(/保存失败/).waitFor();
 check(await calls('save_client_config')===0,'settings overwrote valid token with rejected value');
 check(await password.isEditable(),'settings blocked token correction');
 console.log('PASS settings validate before replacement');
 await page.evaluate(()=>{sessionStorage.auth='bad';sessionStorage.probes='0'});
 await page.reload();await password.waitFor();await page.reload();await password.waitFor();
 check(await page.evaluate(()=>sessionStorage.probes)==='1','startup reprobed rejected token');
 check(await calls('native_ws_connect')===0,'WS connected under auth hold');
 await password.fill('fixture-wrong');await password.press('Enter');
 await page.getByText('请检查后端地址和 token。').waitFor();
 check(await calls('save_client_config')===0,'rejected token overwrote config');
 await password.fill('fixture-ok');await password.press('Enter');
 await page.getByText('My previous message',{exact:true}).waitFor();
 check(await calls('test_backend_auth')===2 && await calls('save_client_config')===1,'incorrect probe count');
 console.log('PASS reload lockout prevention and correction');
 await page.evaluate(()=>{sessionStorage.auth='limited';sessionStorage.probes='0'});
 await page.reload();await password.waitFor();
 await password.fill('fixture-ok');await page.getByRole('button',{name:'仅保存到本机'}).click();
 await page.getByText('已保存，尚未验证。').waitFor();
 check(await page.evaluate(()=>window.savedCorrect),'corrected token not saved during retry-after');
 check(await calls('test_backend_auth')===0 && await calls('native_ws_connect')===0,'save triggered forbidden traffic');
 await page.reload();await password.waitFor();
 check(await page.evaluate(()=>sessionStorage.probes)==='1','retry-after bypassed');
 await page.evaluate(()=>localStorage.setItem('presencekit.auth.manualRetry','0'));
 await page.reload();await page.getByRole('button',{name:'验证已保存的 token'}).click();
 await page.getByText('My previous message',{exact:true}).waitFor();
 check(await page.evaluate(()=>sessionStorage.probes)==='2','explicit retry should probe once');
 console.log('PASS 429 local-save, reload, manual verification after cooldown');
 check(!errors.length,errors.join(';'));
} catch (e) {
 console.error('Unexpected UI',errors.slice(0,2), await page.evaluate(()=>window.calls?.map(c=>c.cmd).slice(-12)));
 throw e;
} finally { await browser.close();await server.close(); }
`;
const src=bootstrap.replace('window.calls.push({cmd,args});','window.calls.push({cmd});'+fixture);
const entry='.tmp/desktop-recovery-check.mjs';
fs.mkdirSync('.tmp',{recursive:true});
fs.writeFileSync(entry,"import { createServer } from 'vite';\n"+src+checks);
await import('../'+entry);
