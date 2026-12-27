/** React chat and Studio windows with real API decoders; only Tauri IPC is synthetic. */
import {build} from 'esbuild';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(process.env.PLAYWRIGHT_PACKAGE_JSON || import.meta.url);
const {chromium} = require('playwright');
const out = await build({
  write:false, bundle:true, outdir:'browser-smoke', platform:'browser', jsx:'automatic',
  define:{'process.env.NODE_ENV':'"production"'},
  stdin:{loader:'tsx',resolveDir:root,contents:`
    import {createRoot} from 'react-dom/client';
    import {useRef} from 'react';
    import {initUIPrefs} from './src/shared/uiPreferences';
    import {t} from './src/shared/i18n';
    import {StudioWindow} from './src/windows/studio/StudioWindow';
    import {ChatPanelView} from './src/windows/chat/components/ChatPanelView';
    import {useChatDraftState} from './src/windows/chat/hooks/useChatDraftState';
    const messages=[{role:'assistant',text:'',id:'1',historyDate:'today',artifacts:window.chatFixtures}];
    function Chat() {
      const chat=useChatDraftState({t,messages});
      const rootRef=useRef(null);
      return <ChatPanelView {...chat} t={t} state={{}} avatars={{her:{},you:{}}} chatFontSize={14}
        mainLayout="stack" rootRef={rootRef} messages={messages} historyStatus={{kind:'ready'}}
        input={{subscribe:()=>()=>{},get:()=>''}} voice={{isRecording:false}} />;
    }
    initUIPrefs().then(() => createRoot(document.getElementById('root')).render(
      <><div id="chat"><Chat/></div><div id="studio"><StudioWindow navOpen onToggleNav={()=>{}} onAskBuild={()=>{}}/></div></>
    ));
  `},
});

const browser = await chromium.launch({channel:process.env.PREVIEW_BROWSER_CHANNEL || (process.platform==='win32'?'msedge':undefined),headless:true});
try {
  const page = await browser.newPage({viewport:{width:1280,height:770}});
  page.setDefaultTimeout(7000);
  const requests=[], errors=[];
  page.on('pageerror', error=>errors.push(error.message));
  await page.route(/^https?:/, route => {
    if (route.request().url()==='http://fixture.invalid/') return route.fulfill({contentType:'text/html',
      body:'<div id="root" style="display:flex;height:96vh"><div></div></div><style>#chat,#studio{display:flex;width:50%;min-width:0}#chat>div{width:100%}</style>'});
    requests.push(route.request().url());
    return route.abort();
  });
  await page.goto('http://fixture.invalid/');
  await page.evaluate(() => {
    localStorage.setItem('presencekit.language','en-US');
    const artifact=(c,filename,mime,kind)=>({id:c.repeat(32),filename,mime,preview_v1:{version:1,kind},size:96});
    const staticHtml='<h1>Static start</h1>'+'<p>Static paragraph.</p>'.repeat(150)+'<p>STATIC TAIL</p>';
    const pageOne='<h1>Stars begin</h1>🐱'+'<p>Stars in view.</p>'.repeat(150)+'<script>';
    const pageTwo='window.PWNED = 1</script><img src="https://outside.invalid/track"><p>STARS TAIL</p>';
    const liveHtml='<h1>Morning constellation</h1><canvas></canvas><script>window.PWNED=2</script>';
    const markdown='# Chat first line\n\n'+'A paragraph to scroll.\n\n'.repeat(180)+'[inactive](https://outside.invalid/)\n\nCHATTED TAIL';
    const docs={['a'.repeat(32)]:staticHtml,['b'.repeat(32)]:markdown,['c'.repeat(32)]:liveHtml};
    const spaceFile={id:'space-file', type:'file', title:'Star exhibition', ref:'stars.html', revision:5};
    const widget={id:'widget', type:'widget', title:'Morning card', data:{kind:'html_artifact',artifact_id:'c'.repeat(32)}};
    const featured=[spaceFile,widget];
    const items=[...featured,...['gallery.html','scene.js'].map(ref=>({id:ref,type:'file',ref}))];
    const space={id:'studio',name:'Studio work',layout:'list',revision:6,items};
    const projected={version:1,revision:5,title:'Regular layout fallback',theme:'rose',columns:1,
      sections:[{title:'Gallery',items:featured.map(item=>({item_id:item.id,preview:'full',span:1}))}]};
    const project={version:1,revision:6,entry:'gallery.html',files:{'gallery.html':'<script src="scene.js"></script>','scene.js':'let sample=1;'}};
    window.chatFixtures=[
      artifact('a','chat-static.html','text/html','html'),artifact('b','chat-long.md','text/markdown','markdown'),
      artifact('d','chat-only-download.pdf','application/pdf','pdf'),
    ];
    window.requests=[];
    window.offsets=[]; window.saved=[]; window.openings=[];
    window.__TAURI_INTERNALS__={invoke:async (cmd,args)=>{
      window.requests.push(cmd);
      switch(cmd) {
        case 'load_ui_prefs': return '{"character.active":{"id":"fixture-role"}}';
        case 'save_ui_prefs': return;
        case 'list_studio_spaces': return {spaces:[space]};
        case 'get_studio_space':
          if(args.spaceId!=='studio'||args.charId!=='fixture-role') throw Error('wrong scope');
          return {...space,view_v1:projected,view_project_v1:project};
        case 'reality_connection_key': return 'fixture-connection';
        case 'open_reality_session': return {session_id:'fixture-session',char_id:args.charId,owner_id:'fixture-owner',domain:'reality',expires_at:Date.now()/1000+300,connection_key:'fixture-connection'};
        case 'read_chat_artifact_source':
          if(args.sessionId!=='fixture-session'||args.connectionKey!=='fixture-connection') throw Error('wrong session');
          return docs[args.artifactId];
        case 'read_studio_space_file': {
          if(args.itemId!==spaceFile.id || args.charId!=='fixture-role') throw Error('wrong file scope');
          const offset=args.offset??0;
          window.offsets.push(offset);
          if(!offset) return {content:pageOne,truncated:true,item:spaceFile,next_offset:Array.from(pageOne).length};
          if(offset!==Array.from(pageOne).length) throw Error('wrong cursor');
          return {content:pageTwo,truncated:false,item:spaceFile};
        }
        case 'offline_preview_open': {
          window.openings.push(args);
          if (!window.workerReady) throw Error('Synthetic runtime failure');
          const canvas=document.createElement('canvas');
          canvas.width=args.width; canvas.height=args.height;
          window.frame={session:'retry-session',width:args.width,height:args.height,
            jpeg:canvas.toDataURL('image/jpeg').split(',')[1]};
          return window.frame;
        }
        case 'offline_preview_event':
          window.previewEvents=(window.previewEvents??0)+1;
          if (args.event.op==='click') window.clicked=args;
          return window.frame;
        case 'offline_preview_close': window.workerReady=false; return;
        case 'save_studio_file_original':window.saved.push(args.itemId);return true;
        case 'plugin:dialog|save': return 'synthetic-download';
        case 'download_chat_artifact':window.saved.push(args.artifactId);return;
        case 'get_conversation_state': return {visibility:[],withdrawn_requests:[]};
        default: throw Error('Unexpected fixture IPC: '+cmd);
      }
    }};
  });
  for (const file of out.outputFiles) {
    if(file.path.endsWith('.css')) await page.addStyleTag({content:file.text});
    else await page.addScriptTag({content:file.text});
  }
  const chat=page.locator('#chat'), studio=page.locator('#studio');
  const card=(scope,title)=>scope.getByText(title,{exact:true}).locator('../..');
  const chatPreview=title=>card(chat,title).getByRole('button',{name:'Preview',exact:true});
  const openStudio=title=>studio.locator('article').filter({hasText:title}).getByRole('button',{name:/preview/i});
  const focused=locator=>locator.evaluate(el=>document.activeElement===el);
  const closing=dialog=>dialog.getByRole('button',{name:'Close',exact:true});

  await studio.getByRole('heading',{name:'Regular layout fallback'}).waitFor();
  const projects=await page.evaluate(()=>window.openings);
  assert.deepEqual(projects.map(p=>p.entry),['gallery.html']);
  assert.deepEqual(Object.keys(projects[0].files),['gallery.html','scene.js']);

  const markdownButton=chatPreview('chat-long.md');
  await markdownButton.click();
  const markdown=page.getByRole('dialog',{name:'chat-long.md'});
  await markdown.getByRole('heading',{name:'Chat first line'}).waitFor();
  const scroller=markdown.locator('.file-document-reading');
  await scroller.hover();
  await page.mouse.wheel(0,20000);
  await page.waitForFunction(()=>document.querySelector('.file-document-reading')?.scrollTop>300);
  assert.equal(await scroller.evaluate(el=>Math.abs(el.scrollHeight-el.clientHeight-el.scrollTop)<3),true);
  assert.equal(await markdown.getByRole('link').count(),0);
  await page.keyboard.press('Escape');
  await markdown.waitFor({state:'detached'});
  assert.equal(await focused(markdownButton),true);

  const staticButton=chatPreview('chat-static.html');
  await staticButton.click();
  const staticDialog=page.getByRole('dialog',{name:'chat-static.html'});
  const staticFrame=staticDialog.frameLocator('iframe');
  await staticFrame.getByRole('heading',{name:'Static start'}).waitFor();
  const staticBody=staticFrame.locator('body');
  await staticBody.hover({position:{x:20,y:45}});
  await page.mouse.wheel(0,20000);
  await staticBody.evaluate(el=>{if(el.ownerDocument.scrollingElement.scrollTop<100) return Promise.reject(Error('static HTML did not scroll'));});
  assert.equal(await staticFrame.getByText('STATIC TAIL').isVisible(),true);
  assert.equal(await staticDialog.getByRole('button',{name:/source/i}).count(),0);
  assert.equal(await staticDialog.getByRole('status').count(),0);
  await staticFrame.getByText('STATIC TAIL').click();
  // The opaque, scriptless iframe cannot forward escape to its host.
  await closing(staticDialog).click();
  await staticDialog.waitFor({state:'detached'});
  assert.equal(await focused(staticButton),true);

  const fileButton=openStudio('Star exhibition');
  await fileButton.click();
  const fileDialog=page.getByRole('dialog',{name:'Star exhibition'});
  await fileDialog.getByRole('status').filter({hasText:'Interactive preview unavailable'}).waitFor();
  const attempts = await page.evaluate(()=>window.openings.length);
  await fileDialog.getByRole('button',{name:'Retry'}).click();
  await page.waitForFunction(before=>window.openings.length===before+1, attempts);
  const staticFallback=fileDialog.frameLocator('iframe');
  await staticFallback.getByText('STARS TAIL').waitFor();
  const fallbackBody=staticFallback.locator('body');
  await fallbackBody.hover({position:{x:20,y:45}});
  await page.mouse.wheel(0,20000);
  await fallbackBody.evaluate(el=>{if(el.ownerDocument.scrollingElement.scrollTop<100) return Promise.reject(Error('Studio HTML did not scroll'));});
  assert.equal(await staticFallback.locator('script').count(),0);
  assert.equal(await fileDialog.getByRole('button',{name:/source/i}).count(),0);
  const opens=await page.evaluate(()=>window.openings);
  assert.equal(opens[1].entry,'index.html');
  assert.match(opens[1].files['index.html'], /<script>window.PWNED = 1<\/script>/);
  assert.equal(await page.evaluate(()=>window.offsets.length),2);
  const download=fileDialog.locator('header button[title]').first();
  assert.equal(await download.locator('svg').count(),1);
  await download.click();
  assert.deepEqual(await page.evaluate(()=>window.saved),['space-file']);
  await page.evaluate(()=>{
    window.workerReady=true;
    const decode=window.createImageBitmap;
    window.decodeCount=0;
    window.createImageBitmap=(...args)=>{window.decodeCount++;return decode(...args);};
  });
  await fileDialog.getByRole('button',{name:'Retry'}).click();
  await fileDialog.locator('canvas[data-offline-preview=ready]').click();
  await page.waitForFunction(()=>window.clicked?.session==='retry-session');
  assert.equal(await fileDialog.locator('iframe').count(),0);
  await page.waitForFunction(()=>window.previewEvents>=3);
  assert.equal(await page.evaluate(()=>window.decodeCount),1,'identical frames decoded again');
  await page.mouse.click(2,2);
  await fileDialog.waitFor({state:'detached'});
  assert.equal(await focused(fileButton),true);
  await page.waitForFunction(()=>!window.workerReady);
  const closedAt=await page.evaluate(()=>window.previewEvents);

  const widgetButton=openStudio('Morning card');
  await widgetButton.click();
  const widgetDialog=page.getByRole('dialog',{name:'Morning card'});
  await widgetDialog.frameLocator('iframe').getByRole('heading',{name:'Morning constellation'}).waitFor();
  assert.equal(await widgetDialog.frameLocator('iframe').locator('script').count(),0);
  await page.keyboard.press('Escape');
  await widgetDialog.waitFor({state:'detached'});
  assert.equal(await focused(widgetButton),true);
  await page.waitForTimeout(550);
  assert.equal(await page.evaluate(()=>window.previewEvents),closedAt,'preview kept polling after exit');
  assert.deepEqual(requests,[]);
  assert.deepEqual(errors,[]);
  console.log('PASS: chat/Studio entry, scroll to end in Markdown and static/paginated HTML, dialog dismissal and focus restoration, download icon, native fallback and project payload gates.');
} finally { await browser.close(); }
