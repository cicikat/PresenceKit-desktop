/** Real React entries + real packaged worker; an Edge-only adapter replaces native Tauri IPC. */
import assert from 'node:assert/strict';
import {execFileSync, spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync, rmSync, statSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

const root = fileURLToPath(new URL('../', import.meta.url));
const worker = path.join(root, 'browser-sidecar/runtime/space-preview.exe');
assert(statSync(worker).isFile());
const require = createRequire(process.env.PLAYWRIGHT_PACKAGE_JSON || import.meta.url);
const {chromium} = require('playwright');
const out = await build({
  write:false, bundle:true, outdir:'browser-smoke', platform:'browser', jsx:'automatic',
  define:{'process.env.NODE_ENV':'"production"'},
  stdin:{loader:'tsx',resolveDir:root,contents:
    "import {createRoot} from 'react-dom/client';\n"+
    "import {useRef,useState} from 'react';import {RetainedView} from './src/shared/ui/RetainedView';\n"+
    "import {initUIPrefs} from './src/shared/uiPreferences';\n"+
    "import {t} from './src/shared/i18n';\n"+
    "import {StudioWindow} from './src/windows/studio/StudioWindow';\n"+
    "import {ChatPanelView} from './src/windows/chat/components/ChatPanelView';\n"+
    "import {useChatDraftState} from './src/windows/chat/hooks/useChatDraftState';\n"+
    "const messages=[{role:'assistant',text:'',id:'1',historyDate:'today',artifacts:window.chatFixtures}];\n"+
    "function Chat(){const chat=useChatDraftState({t,messages});const rootRef=useRef(null);"+
    "return <ChatPanelView {...chat} t={t} state={{}} avatars={{her:{},you:{}}} chatFontSize={14} mainLayout='stack' rootRef={rootRef} messages={messages} historyStatus={{kind:'ready'}} input={{subscribe:()=>()=>{},get:()=>''}} voice={{isRecording:false}}/>;}\n"+
    "function Studio(){const [active,set]=useState(true); window.toggleStudio=set;return <RetainedView active={active}><StudioWindow navOpen onToggleNav={()=>{}} onAskBuild={()=>{}}/></RetainedView>}\n"+
    "initUIPrefs().then(()=>createRoot(document.getElementById('root')).render(<><div id='chat'><Chat/></div><div id='studio'><Studio/></div></>));",
  },
});

const files = {
  'index.html': '<!doctype html><link rel=stylesheet href="./样式.css"><div id=marker></div><button>Turn</button><script type=module src="./scene.js"></script>',
  '样式.css': 'body{margin:0}#marker{height:24px;background:#dc1717}button{width:112px;height:30px}canvas{display:block}',
  'marker.js': "export const color=()=> '#14bd83';",
  'scene.js': "import * as T from 'three';import {color} from './marker.js';"
             +"if (!window.THREE||T.REVISION!==window.THREE.REVISION) throw Error('offline Three missing');"
             +"const r=new T.WebGLRenderer();r.setSize(320,180,false);const s=new T.Scene();s.background=new T.Color(0x142844);"
             +"const c=new T.PerspectiveCamera(35,320/180,.1,30);c.position.z=4;"
             +"const m=new T.Mesh(new T.BoxGeometry(1.4,.8,.6),new T.MeshBasicMaterial({color:0xe07752}));s.add(m);"
             +"document.querySelector('#marker').style.background=color();document.body.append(r.domElement);"
             +"const draw=()=>r.render(s,c);draw();document.querySelector('button').onclick=()=>{m.rotation.set(.4,.9,.3);draw()};",
};
const chatLive = '<!doctype html><style>body{margin:0}button{width:140px;height:40px}#marker{height:40px;background:#0258fc}</style>'
  +'<div id=marker></div><button>Chat turn</button><script>document.querySelector("button").onclick=()=>{document.querySelector("#marker").style.background="#fc6022"}</script>';
const chatFailure = '<!doctype html><h1>Fallback starts here</h1>'+ '<p>A line to scroll through.</p>'.repeat(120)
  +'<script>throw Error("synthetic worker failure")</script><p>VISIBLE LETTER END</p>';
const sessions = new Map(), opens = [], events = [];
let next = 0;
const workerErrors = [];

function start() {
  const directory = mkdtempSync(path.join(tmpdir(),'pk16-entry-check-'));
  const systemRoot = process.env.SystemRoot || 'C:\\Windows';
  const env = {PLAYWRIGHT_BROWSERS_PATH:'0',SystemRoot:systemRoot,WINDIR:systemRoot,
    PATH:path.join(systemRoot,'System32'),TEMP:directory,TMP:directory,APPDATA:directory,LOCALAPPDATA:directory,USERPROFILE:directory,HOME:directory};
  const child = spawn(worker,[],{env,cwd:directory,windowsHide:true,stdio:['pipe','pipe','ignore']});
  child.stdin.on('error',()=>{});
  const exited=once(child,'exit');
  const rl=createInterface({input:child.stdout});
  const id='edge-adapter-'+(++next);
  let pending, closing;
  rl.on('line', line => {
    if (!pending) return;
    const reply = pending;
    pending = undefined;
    try {
      const {ok,error,...data}=JSON.parse(line);
      if (!ok) reply.reject(Error(error || 'unknown_worker_error'));
      else reply.resolve({session:id,...data});
    } catch (e) { reply.reject(e); }
  });
  child.on('exit',()=>{ if(pending){const reply=pending;pending=undefined;reply.reject(Error('worker_exited'));} });
  const request = input => new Promise((resolve,reject)=>{
    if(pending || closing) { reject(Error('busy_or_closed')); return; }
    const timeout=setTimeout(()=>{pending=undefined;reject(Error('worker_timeout'));},10000);
    pending={resolve:v=>{clearTimeout(timeout);resolve(v);},reject:e=>{clearTimeout(timeout);reject(e);}};
    child.stdin.write(JSON.stringify(input)+'\n');
  });
  const close = () => closing ??= (async()=>{
    if(child.exitCode===null && child.pid) {
      child.stdin.end('{"op":"close"}\n');
      const timer=setTimeout(()=>{
        try { execFileSync(path.join(systemRoot,'System32','taskkill.exe'),['/PID',String(child.pid),'/T','/F'],{stdio:'ignore',windowsHide:true,timeout:3000}); }
        catch { child.kill(); }
      },2500);
      await exited.catch(()=>{});
      clearTimeout(timer);
    }
    rl.close();
    rmSync(directory,{recursive:true,force:true,maxRetries:5,retryDelay:200});
    sessions.delete(id);
  })();
  const result={id,request,close};
  sessions.set(id,result);
  return result;
}

const browser=await chromium.launch({channel:process.env.PREVIEW_BROWSER_CHANNEL || 'msedge',headless:true});
try {
  const page=await browser.newPage({viewport:{width:1300,height:900}});
  page.setDefaultTimeout(12000);
  const requests=[], errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',route=>{
    if(route.request().url()==='http://fixture.invalid/') return route.fulfill({contentType:'text/html',
      body:'<div id=root></div><style>html,body,#root{height:100%;margin:0}#root{display:flex}#chat,#studio{width:50%;min-width:0;display:flex}#chat>div{width:100%}</style>'});
    requests.push(route.request().url());
    return route.abort();
  });
  await page.exposeFunction('runWorker',async(cmd,args)=>{
    if(cmd==='offline_preview_open') {
      const payload={op:'open',...args};
      opens.push({entry:args.entry,files:Object.keys(args.files)});
      const active=start();
      try { return await active.request(payload); }
      catch (error) { workerErrors.push(error.message); await active.close(); throw error; }
    }
    if(cmd==='offline_preview_close') { await sessions.get(args.session)?.close(); return; }
    assert.equal(cmd,'offline_preview_event');
    events.push(args.event.op);
    const active=sessions.get(args.session);
    assert(active);
    return active.request(args.event);
  });
  await page.goto('http://fixture.invalid/');
  await page.evaluate(({files,chatLive,chatFailure})=>{
    localStorage.setItem('presencekit.language','en-US');
    const artifact=(id,filename)=>({id,filename,mime:'text/html',preview_v1:{version:1,kind:'html'},size:1000});
    const one='a'.repeat(32),two='b'.repeat(32);
    window.chatFixtures=[artifact(one,'live.html'),artifact(two,'fallback.html')];
    const space={id:'studio',name:'Worker test Studio',layout:'grid',revision:4,
      items:[{id:'note',revision:1,title:'Original card',type:'note',data:{text:'Original fallback content'}}, ...Object.keys(files).map((ref,n)=>({id:'file-'+n,revision:1,type:'file',ref}))],
      view_project_v1:{version:1,revision:4,entry:'index.html',files}};
    window.__TAURI_INTERNALS__={invoke:async(cmd,args)=>{
      switch(cmd) {
        case 'load_ui_prefs':return '{"character.active":{"id":"test-role"}}';
        case 'save_ui_prefs':return;
        case 'list_studio_spaces':return {spaces:[space]};
        case 'get_studio_space':
          if(args.spaceId!=='studio'||args.charId!=='test-role') throw Error('wrong space or role');
          if (window.revoked) {
            await new Promise(resolve=>{window.finishCheck=resolve;});
            return {...space,view_project_v1:undefined};
          }
          return space;
        case 'get_conversation_state':return {visibility:[],withdrawn_requests:[]};
        case 'reality_connection_key':return 'fixture-key';
        case 'open_reality_session':return {session_id:'fixture-session',char_id:args.charId,owner_id:'fixture-owner',domain:'reality',expires_at:Date.now()/1000+300,connection_key:'fixture-key'};
        case 'read_chat_artifact_source':
          if(args.sessionId!=='fixture-session'||args.connectionKey!=='fixture-key') throw Error('wrong chat receipt');
          return args.artifactId===one?chatLive:chatFailure;
        case 'offline_preview_open':
          window.opens=(window.opens||0)+1;
          return window.runWorker(cmd,args);
        case 'offline_preview_event':case 'offline_preview_close':return window.runWorker(cmd,args);
        default:throw Error('Unexpected fixture IPC '+cmd);
      }
    }};
  },{files,chatLive,chatFailure});
  for(const file of out.outputFiles) {
    if(file.path.endsWith('.css')) await page.addStyleTag({content:file.text});
    else await page.addScriptTag({content:file.text});
  }

  const studio=page.locator('#studio');
  const studioCanvas=studio.locator('canvas[data-offline-preview=ready]');
  await studioCanvas.waitFor({timeout:18000}).catch(async error=>{
    console.error({opens,workerErrors,errors,requests,text:(await page.locator("body").innerText()).slice(0,500)});
    throw error;
  });
  assert.deepEqual(opens[0],{entry:'index.html',files:Object.keys(files)});
  const capture=canvas=>canvas.evaluate(el=>{
    const ctx=el.getContext('2d');
    return {marker:[...ctx.getImageData(18,12,1,1).data],frame:[...ctx.getImageData(0,57,320,168).data]};
  });
  const rawClick=async(canvas,x,y)=>{
    const coords=await canvas.evaluate((el,[x,y])=>{
      const rect=el.getBoundingClientRect(), scale=Math.min(rect.width/el.width,rect.height/el.height);
      return {x:rect.left+(rect.width-el.width*scale)/2+(x+.5)*scale,y:rect.top+(rect.height-el.height*scale)/2+(y+.5)*scale};
    },[x,y]);
    await page.mouse.click(coords.x,coords.y);
  };
  const before=await capture(studioCanvas);
  assert(before.marker[1]>155 && before.marker[0]<50,'relative JS + CSS marker missing');
  let orange=0;
  for(let i=0;i<before.frame.length;i+=4) if(before.frame[i]>before.frame[i+1]+35 && before.frame[i+1]>before.frame[i+2]+20) orange++;
  assert(orange>1500,orange);
  await rawClick(studioCanvas,50,38);
  let changed=0;
  for(let retry=0;retry<15 && changed<1200;retry++){
    await page.waitForTimeout(150);
    const after=(await capture(studioCanvas)).frame;
    changed=0;
    for(let i=0;i<after.length;i+=4) if(Math.max(...[0,1,2].map(k=>Math.abs(after[i+k]-before.frame[i+k])))>24) changed++;
  }
  assert(changed>1200,changed);
  await page.evaluate(()=>{window.revoked=true;window.toggleStudio(false);});
  await studioCanvas.waitFor({state:'detached'});
  // Keep renderer use serialized: opening chat must not overlap the Studio worker.
  for(let i=0;i<30&&sessions.size;i++) await page.waitForTimeout(100);
  assert.equal(sessions.size,0,'Studio worker did not close');
  await page.evaluate(()=>window.toggleStudio(true));
  await page.waitForFunction(()=>!!window.finishCheck);
  await page.waitForTimeout(250);
  assert.equal(await page.evaluate(()=>window.opens),1,'cached project reopened before reauthorization');
  await page.evaluate(()=>window.finishCheck());
  await studio.getByText('Original fallback content').waitFor();
  assert.equal(await studio.locator('canvas').count(),0);

  const openChat=name=>page.locator('#chat').getByText(name,{exact:true}).locator('../..').getByRole('button',{name:'Preview',exact:true}).click();
  await openChat('live.html');
  const live=page.getByRole('dialog',{name:'live.html'});
  const chatCanvas=live.locator('canvas[data-offline-preview=ready]');
  await chatCanvas.waitFor({timeout:18000});
  const px=()=>chatCanvas.evaluate(el=>[...el.getContext('2d').getImageData(10,10,1,1).data]);
  assert((await px())[2]>200,'chat canvas first frame did not paint');
  await rawClick(chatCanvas,50,60);
  for(let i=0;i<15&&(await px())[0]<200;i++) await page.waitForTimeout(100);
  assert((await px())[0]>200,'chat canvas click did not repaint');
  await page.keyboard.press('Escape');
  await live.waitFor({state:'detached'});
  for(let i=0;i<30&&sessions.size;i++) await page.waitForTimeout(100);
  assert.equal(sessions.size,0,'chat worker did not close');

  await openChat('fallback.html');
  const failure=page.getByRole('dialog',{name:'fallback.html'});
  await failure.getByText(/Interactive preview unavailable/).waitFor({timeout:18000});
  const staticPage=failure.frameLocator('iframe');
  assert.equal(await staticPage.locator('script').count(),0);
  const tail=staticPage.getByText('VISIBLE LETTER END');
  await tail.scrollIntoViewIfNeeded();
  assert((await tail.evaluate(el=>el.ownerDocument.scrollingElement.scrollTop))>400);
  assert(await tail.evaluate(el=>{const box=el.getBoundingClientRect();return box.top>=0&&box.bottom<=el.ownerDocument.defaultView.innerHeight;}));
  assert(events.includes('click'));
  assert.deepEqual(workerErrors,['script_error']);
  assert.deepEqual(errors,[]);
  assert.deepEqual(requests,[]);
  console.log(JSON.stringify({status:'PASS',studioMeshPixels:orange,studioClickChangedPixels:changed,chatCanvasClick:true,
    safeLongChatFallback:true,revokedResumeBlocked:true,hostRequests:requests.length,nativeTauri:false,worker:'packaged executable'}));
} finally {
  await browser.close();
  await Promise.allSettled([...sessions.values()].map(session=>session.close()));
}
