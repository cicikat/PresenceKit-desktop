// Windows only. Refuse non-fixture builds; all data and accounts below are synthetic.
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import {createRequire} from 'node:module';
import path from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';

const id='com.presencekit.entryfixture20261213';
const exe=path.resolve('src-tauri/target/release/tauri-app.exe');
assert.equal(process.platform,'win32');
assert(fs.readFileSync(exe).includes(Buffer.from(id)),'Refusing to run a non-fixture application');
const {chromium}=createRequire(process.env.PLAYWRIGHT_PACKAGE_JSON ?? import.meta.url)('playwright');
const config=path.join(process.env.APPDATA,id);
fs.mkdirSync(config,{recursive:true});
const work=fs.mkdtempSync(path.join(process.env.TEMP,'desktop-entry-'));
const listen=s=>new Promise(resolve=>s.listen(0,'127.0.0.1',()=>resolve(s.address().port)));
let sends=0, acks=0, rejected=0, task, offline=false;
const errors=[];
const server=http.createServer(async (req,res)=>{
  const json=(data,status=200)=>{
    res.writeHead(status,{'content-type':'application/json'});
    res.end(JSON.stringify(data));
  };
  const pathname=req.url.split('?')[0];
  const site=pathname.startsWith('/b/')?'b':'a';
  const route=site==='b'?pathname.substring(2):pathname;
  const role='fixture-'+site;
  const grant='grant-'+site;
  const name=site==='a'?'Alto':'Beta';
  if(route==='/auth/whoami') {
    if(req.headers.authorization!=='Bearer '+role) {rejected++;return json({},401);}
    return json({label:'fixture',scopes:[],profile:'desktop',capabilities:{session_scope:'v1'}});
  }
  if(route==='/settings/prompt-assets')return json({characters:[{id:role,label:name}],active:{active_character:role},
    lorebooks:[],jailbreaks:[],dream_presets:[],world_cards:[]});
  if(route==='/desktop/activate'||route==='/health')return json({ok:true});
  if(route==='/perception/screen/poll'||route==='/coplay/device/poll')return json({enabled:false});
  if(!/^\/(v1\/sessions|v1\/chat\/tasks|chat-log\/|desktop\/chat|conversation\/state)/.test(route))return json({},404);
  if(req.headers.authorization!=='Bearer '+role)errors.push('wrong credential');
  let raw='';
  for await(const chunk of req)raw+=chunk;
  const body=raw?JSON.parse(raw):{};
  if(route==='/v1/sessions') {
    if(body.char_id!==role || body.domain!=='reality'){errors.push('wrong role');return json({},404);}
    return json({session_id:grant,char_id:role,domain:'reality',owner_id:'fixture',expires_at:Date.now()/1000+3600});
  }
  if(req.headers['x-presence-session']!==grant)errors.push('wrong grant');
  if(route==='/chat-log/dates')return json({dates:['2026-10-01']});
  if(route==='/chat-log/2026-10-01')return json({entries:[{user:name+' question',assistant:name+' answer',ts:Date.now()/1000-50}],raw_fallback:false});
  if(route==='/conversation/state')return json({revision:1,history_revision:1,executions:[],withdrawn_requests:[],recent_terminal:[],visibility:[]});
  if(route==='/desktop/chat'){
    sends++;
    const now=Date.now()/1000;
    if(req.headers['x-presence-tasks']!=='1'||!req.headers['x-presence-chat-request'])errors.push('missing dispatch correlation');
    task={task_id:'a'.repeat(32),request_id:req.headers['x-presence-chat-request'],turn_id:'',summary:'Fixture job',
      revision:1,status:'running',created_at:now,updated_at:now};
    return json({},503);
  }
  if(task && route==='/desktop/chat/requests/'+task.request_id)return json({request_id:task.request_id,status:'failed'});
  if(route==='/v1/chat/tasks')return offline?json({},503):json({tasks:task&&site==='a'?[task]:[]});
  if(route==='/v1/chat/tasks/ack'){
    if(body.task_id!==task?.task_id||body.msg_id!==task?.reply?.msg_id)errors.push('wrong ack');
    acks++;return json({ok:true});
  }
  return json({},404);
});
server.on('upgrade',(_,socket)=>socket.end());
const port=await listen(server);
const base='http://127.0.0.1:'+port;
const slot=http.createServer();
const debug=await listen(slot);
await new Promise(r=>slot.close(r));
fs.writeFileSync(path.join(config,'client.local.json'),JSON.stringify({backendBase:base,websocketBase:'ws://127.0.0.1:'+port+'/ws/desktop',
  adminToken:'CHANGE_ME',sensorConfig:{enabled:false},visualPerceptionConfig:{enabled:false,onDemandEnabled:false,cameraOnDemandEnabled:false}}));
const child=spawn(exe,[],{cwd:work,windowsHide:true,stdio:'ignore',env:{...process.env,EMERALD_ADMIN_TOKEN:'CHANGE_ME',
  WEBVIEW2_USER_DATA_FOLDER:path.join(work,'wv'),
  WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--remote-debugging-address=127.0.0.1 --remote-debugging-port='+debug+' --disable-background-networking --no-first-run'}});
let browser,main;
async function until(read){
  for(let i=0;i<110;i++){const value=await read();if(value)return value;await wait(150);}
  throw Error('Timeout: '+read);
}
try{
  browser=await until(()=>chromium.connectOverCDP('http://127.0.0.1:'+debug,{timeout:1500}).catch(()=>null));
  main=await until(()=>browser.contexts().flatMap(c=>c.pages()).find(p=>/^https?:\/\/tauri\.localhost\//.test(p.url())));
  main.setDefaultTimeout(15000);
  const password=main.locator('input[type=password]').first();
  await password.fill('fixture-wrong');await password.press('Enter');
  await main.getByText('请检查后端地址和 token。').waitFor();
  await password.fill('fixture-a');await password.press('Enter');
  await main.getByText('Alto question',{exact:true}).waitFor();
  assert.equal(rejected,1);
  console.log('PASS release first run, rejected credential once, corrected and loaded history');
  const card=main.locator('[data-task-id]');
  const retry=main.getByRole('button',{name:'发送失败，点击重新发送'});
  await main.locator('textarea').fill('fixture job');await main.locator('textarea').press('Enter');
  await card.getByText('运行中').waitFor();
  assert.equal(await retry.count(),0);
  offline=true;
  await card.locator('button').click();await card.getByText('暂时查不到进度').waitFor();
  assert.equal(await retry.count(),0);
  offline=false;
  task={...task,revision:2,status:'succeeded',reply:{msg_id:'c'.repeat(32),turn_id:'d'.repeat(32),ts:Date.now()/1000,
    content:'Job finished',artifacts:[{id:'b'.repeat(32),filename:'fixture.txt',size:10,previewable:true}]}};
  await card.locator('button').click();await card.getByText('已完成').waitFor();
  await main.getByText('Job finished',{exact:true}).waitFor();
  await until(()=>acks===1);
  await card.locator('button').click();await wait(400);
  assert.equal(await card.count(),1);
  assert.equal(await main.getByText('fixture.txt',{exact:true}).count(),1);
  assert.equal(await retry.count(),0);
  assert.deepEqual([sends,acks],[1,1]);
  console.log('PASS release HTTP task accepted alongside failed parent, offline status, one send and one scoped ACK');
  await main.getByRole('button',{name:'客户端偏好设置',exact:true}).first().click();
  await main.getByRole('tab',{name:/常规/}).click();
  await main.getByPlaceholder('http://127.0.0.1:8080').fill(base+'/b');
  await password.fill('fixture-b');
  await main.getByRole('button',{name:'保存',exact:true}).click();
  await main.getByRole('button',{name:'确认修改',exact:true}).click();
  await main.getByText(/已保存，正在重新连接/).waitFor();
  await main.keyboard.press('Escape');
  await main.getByText('Beta question',{exact:true}).waitFor();
  assert.equal(await main.getByText('Alto question',{exact:true}).count(),0);
  assert.equal(await card.count(),0);
  assert.equal(rejected,1);
  assert.deepEqual(errors,[]);
  console.log('PASS release HTTP-only connection switch, role, grant, history and task isolation');
} finally {
  if(main&&!main.isClosed())await main.locator('.main-titlebar__close').click({timeout:2000}).catch(()=>{});
  await browser?.close().catch(()=>{});
  server.close();server.closeAllConnections();
  if(child.exitCode===null)await wait(1200);
  if(child.exitCode===null)child.kill();
}
