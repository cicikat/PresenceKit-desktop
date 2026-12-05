// Browser regression with mocked Tauri IPC. Never connects to the real backend.
// Run against a local dev/production preview. Requires PLAYWRIGHT_PACKAGE_JSON and PERF_OUTPUT_DIR.
import { createRequire } from 'node:module';
import path from 'node:path';
import fs from 'node:fs';
const pkg=process.env.PLAYWRIGHT_PACKAGE_JSON;
const outputDir=process.env.PERF_OUTPUT_DIR;
if (!outputDir) throw new Error('Set PERF_OUTPUT_DIR to an approved task output directory');
fs.mkdirSync(outputDir,{recursive:true});
process.env.TEMP=process.env.TMP=process.env.TMPDIR=outputDir;
if (!pkg) throw new Error('Install Playwright or set PLAYWRIGHT_PACKAGE_JSON');

const {chromium}=createRequire(pkg)('playwright');
const browser=await chromium.launch({channel:'msedge',headless:true});
const page=await browser.newPage({viewport:{width:1280,height:900}});
page.on('console',m=>{if(m.type()==='error'||m.text().includes('failed to load'))console.log('BROWSER',m.text());}); const errors=[];page.on('pageerror',e=>errors.push(String(e)));
const chatLogs=[];page.on('console',message=>{if(message.text().includes('[chat]'))chatLogs.push(message.text());});
await page.addInitScript((fixtureFiles)=>{
 localStorage.setItem('emerald.chat.lastDesktopWakeAt',String(Date.now()));
 window.calls=[];let cb=0; window.__TAURI_EVENT_PLUGIN_INTERNALS__={unregisterListener:()=>{}};
 window.__TAURI_INTERNALS__={metadata:{currentWindow:{label:'main'},currentWebview:{label:'main'}},transformCallback:()=>++cb,unregisterCallback:()=>{},convertFileSrc:p=>p,invoke:async(cmd,args)=>{
 window.calls.push({cmd,args}); if(cmd==='reality_connection_key')return 'fixture'; if(cmd==='open_reality_session')return {session_id:'fixture',owner_id:'fixture',domain:'reality',char_id:args.charId,connection_key:'fixture',expires_at:Date.now()/1000+3600,scopes:['*']};
 if(cmd==='get_visual_perception_settings')return {enabled:false,onDemandEnabled:false,sampleIntervalSeconds:300,status:{lastResult:'idle',failureCount:0,lastAttemptAt:null,lastPushAt:null}}; if(cmd==='load_today_moments')return {date:'2026-12-05',moments:[]}; if(cmd==='load_private_memories')return {mid_term:[],episodic:[]}; if(cmd==='list_studio_spaces')return {spaces:[{id:'s1',name:'安静的空间',layout:'list',revision:1,created_at:'2026-12-05',updated_at:'2026-12-05',item_count:0}]}; if(cmd==='get_studio_space')return {id:'s1',name:'安静的空间',layout:'list',revision:1,created_at:'2026-12-05',updated_at:'2026-12-05',item_count:0,items:[]}; if(cmd==='load_diary_list')return {entries:[],count:0}; if(cmd==='load_garden_state')return {slots:[],harvest_count:0,vase_count:0}; if(cmd==='conversation_request')return {revision:1,executions:[],recent_terminal:[],withdrawn_requests:[],visibility:[],mutations:[],cursor:0,has_more:false}; if(cmd==='load_today_moments')return {items:[]}; if(cmd==='get_token_status')return {configured:true,prefix:'fixture'};
 if(cmd==='load_ui_prefs')return JSON.stringify({'chat.theme.day':'paper','chat.theme.night':'dark','chat.theme.active':'night','chat.theme.mode':'manual','chat.designMod':'builtin-default','character.active':{id:'fixture-character',name:'霁明',avatarRevision:0}});
 if(cmd==='save_ui_prefs'){localStorage.setItem('fixture.nativePrefs',args.contents);return;}
 if(cmd==='list_design_mods')return []; if(cmd==='list_themes')return [fixtureFiles.dark];
 if(cmd==='read_design_mod_file')return fixtureFiles[args.file];
 if(cmd==='get_design_satellite_capabilities')return {platform:'windows',status:'supported',capabilities:[]};
 if(cmd==='group_list')return [];
 if(cmd==='get_character_avatar')return null;
 if(cmd==='read_avatars_json')return '{}';
 if(cmd==='get_prompt_assets')return {characters:[{id:'fixture-character',label:'霁明'}],active:{active_character:'fixture-character'},lorebooks:[],jailbreaks:[],dream_presets:[],world_cards:[]};
 if(cmd==='load_chat_log_dates')return {dates:[new Date().toISOString().slice(0,10)]};
 if(cmd==='load_chat_log_day')return {entries:Array.from({length:120},(_,i)=>({user:'My previous message '+i,assistant:'Character previous message '+i+' **今天的故事**，安静地听你说话。\n\n- 第一件事情\n- 第二件事情',ts:Date.now()/1000-120+i})),raw_fallback:false};
 if(cmd==='send_chat') {
   const id='transport-'+args.message;
   const client=(await import('/src/shared/api/ws.ts')).wsClient;
   if(window.delivery==='stream') {
     client._handleMessage(JSON.stringify({type:'message_stream_start',msg_id:id}));
     client._handleMessage(JSON.stringify({type:'message_stream_delta',msg_id:id,delta:'First paragraph\nSecond paragraph'}));
     client._handleMessage(JSON.stringify({type:'message_stream_end',msg_id:id}));
   }
   if(window.delivery==='stream'||window.delivery==='ws')client._handleMessage(JSON.stringify({type:'channel_message',msg_id:id,content:'First paragraph\nSecond paragraph'}));
   if(window.delivery==='http-first')setTimeout(()=>client._handleMessage(JSON.stringify({type:'channel_message',msg_id:id,content:'First paragraph\nSecond paragraph'})),100);
   if(window.delayCanonical)await new Promise(resolve=>window.resolveCanonical=resolve);
   return {reply:'First paragraph\nSecond paragraph',msg_id:id,turn_id:'canonical-'+args.message};
 }
 if(cmd==='load_turn_reasoning') {
   if(window.emptyOnce){window.emptyOnce=false;return {turn_id:args.turnId,available:false,entries:[]};}
   if(window.reasoningDelay)await new Promise(resolve=>window.resolveReasoning=resolve);
   if(window.reasoningStatus)throw 'HTTP '+window.reasoningStatus;
   return {turn_id:args.turnId,available:!window.reasoningEmpty,entries:window.reasoningEmpty?[]:[1,2].map(seq=>({seq,call_id:'call-'+seq,model:'fixture-model-'+seq,status:seq===1?'interrupted':'completed',parts:[{source:'reasoning_content',text:window.prettyThoughts ? (seq===1 ? '先听她把话说完。那些没有说出口的心事，也许比问题本身更重要。' : '不必急着给出答案，就这样陪她坐一会儿，让这一刻慢下来。') : '<img src=x onerror=alert(1)> literal reasoning '+seq}]}))};
 }
 if(cmd==='native_ws_connect')return 1;
 if(cmd.startsWith('list_')||cmd.includes('get_all_'))return [];
 if(cmd==='load_mood_state')return {current:'平静'};
 if(cmd==='load_activity_state')return {activity:'idle'};
 if(cmd==='load_desktop_tts_settings')return {enabled:false};
 if(cmd==='plugin:event|listen')return ++cb;
 if(cmd.startsWith('plugin:')||cmd==='native_ws_send'||cmd==='computer_use_status'||cmd==='computer_use_agent_status')return {}; throw new Error('Isolated preview: unavailable '+cmd);
 }};
}, {dark:JSON.parse(fs.readFileSync('public/themes/dark/theme.json','utf8')),manifest:JSON.parse(fs.readFileSync('public/design-mods/freeform-capability-fixture/mod.json','utf8')), 'entry.js':fs.readFileSync('public/design-mods/freeform-capability-fixture/entry.js','utf8'),'style.css':fs.readFileSync('public/design-mods/freeform-capability-fixture/style.css','utf8')});



const mark=(process.argv[2]||'current').replace(/[^a-z0-9_-]/gi,'_');
try{
 await page.goto(process.env.PERF_BASE_URL||'http://127.0.0.1:1420',{waitUntil:'domcontentloaded',timeout:60000});await page.locator('.everyday-bubble-assistant').first().waitFor();await page.waitForTimeout(600);
 await page.evaluate(()=>{window.inputSamples=[];document.querySelector('textarea').addEventListener('beforeinput',()=>{const start=performance.now();requestAnimationFrame(()=>window.inputSamples.push(performance.now()-start));});});
 await page.locator('textarea').focus();for(let i=0;i<25;i++){await page.keyboard.insertText('字');await page.waitForTimeout(25);}
 const input=await page.evaluate(()=>window.inputSamples);
 const switches=[];
 for(const label of ['创作空间','私密空间','一起做事与外部能力']){
  await page.getByLabel(label,{exact:true}).hover();await page.waitForTimeout(350);
  for(let i=0;i<10;i++){
   await page.evaluate(()=>{window.switchStart=0;window.clickDelay=0;},[]);
   const timing=await page.getByLabel(label,{exact:true}).evaluate(el=>new Promise(resolve=>{const start=performance.now();el.click();queueMicrotask(()=>requestAnimationFrame(()=>resolve(performance.now()-start)));}));
   await page.waitForTimeout(180);await page.getByLabel('对话',{exact:true}).click();await page.waitForTimeout(50);switches.push({label,i,ms:timing});
  }
 }
 const calls=await page.evaluate(()=>Object.fromEntries(['list_studio_spaces','get_studio_space','load_private_memories','load_diary_list','load_today_moments'].map(cmd=>[cmd,window.calls.filter(x=>x.cmd===cmd).length])));
 const sorted=[...input].sort((a,b)=>a-b);const report={metric:'input/click to next animation frame; mocked IPC, not network completion',budgetMs:20,input:{samples:input,p50:sorted[Math.floor(sorted.length*.5)],p95:sorted[Math.floor(sorted.length*.95)],max:Math.max(...input)},switches,calls,errors};fs.writeFileSync(path.join(outputDir,mark+'.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));if(errors.length)throw Error(errors.join('; '));if(process.env.PERF_ENFORCE_BUDGET==='1'&&(report.input.max>20||switches.some(item=>item.ms>20)))throw Error('20ms interaction budget exceeded; inspect the saved report');
} finally {await browser.close();}
