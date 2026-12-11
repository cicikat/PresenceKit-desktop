/** Real production React entry components. Only file IPC, save dialog and labels are replaced with local fixtures. */
import {build} from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const require=createRequire(import.meta.url);
function findPlaywright(){
 if(process.env.PLAYWRIGHT_PACKAGE_JSON) return createRequire(process.env.PLAYWRIGHT_PACKAGE_JSON)('playwright');
 try{return require('playwright')}catch{}
 const cache=process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA,'npm-cache','_npx');
 if(cache && fs.existsSync(cache)){
  const pkg=fs.readdirSync(cache).map(n=>path.join(cache,n,'node_modules','playwright','package.json')).find(f=>fs.existsSync(f));
  if(pkg) return createRequire(pkg)('playwright');
 }
 throw Error('Install Playwright or set PLAYWRIGHT_PACKAGE_JSON');
}
const {chromium}=findPlaywright();
const fixture={
 studio:'export const saveStudioFileOriginal=async(s,i)=>{window.spaceSaved.push([s,i]);return true};export const readStudioSpaceFile=async(s,i,offset)=>{window.offsets.push(offset);const a=window.long;return offset===0?{content:a,truncated:true,item:{revision:1}}:{content:"<p>TAIL</p>",truncated:false,item:{revision:window.revision}}};',
 artifact:'export const normalizeChatArtifacts=x=>x;export const previewChatImage=async()=>{throw Error("unused")}; export const readChatArtifactSource=async id=>{window.reads.push(id);if(id==="f".repeat(32))throw Error("missing");return window.docs[id]}; export const downloadChatArtifact=async(id,path)=>window.saved.push([id,path]);',
 label:'export const useI18n=()=>({t:k=>k}); export const t=k=>k;',
 dialog:'export const save=async()=>"fixture-output";',
};
const out=await build({write:false,bundle:true,loader:{'.css':'empty'},jsx:'automatic',platform:'browser',define:{'process.env.NODE_ENV':'"production"'},stdin:{loader:'tsx',resolveDir:root,contents:
"import {createRoot} from 'react-dom/client';import {Bubble} from './src/windows/chat/components/ChatBubble';import {MuseCanvas} from './src/windows/studio/components/MuseCanvas';import {useChatDraftState} from './src/windows/chat/hooks/useChatDraftState';import {FileDocument} from './src/shared/chat/FileDocument';function App(){ const items=window.items; const chat=useChatDraftState({t:k=>k,messages:[]});return <><section id='chat'><Bubble msg={{role:'assistant',text:'',id:'1',historyDate:'today',artifacts:items}} assistantFontSize={14} userFontSize={14} onPreviewArtifact={chat.onPreviewArtifact} onDownloadArtifact={chat.onDownloadArtifact}/><span role='alert'>{chat.artifactNotice}</span>{chat.artifactPreview && <FileDocument key={chat.artifactPreview.filename} {...chat.artifactPreview} showSource/>}</section><section id='studio'><MuseCanvas space={{id:'s',layout:'list',items:[{id:'long',type:'file',ref:'long.html',title:'Long document'}, ...items.map((it,i)=>({id:it.id,type:'artifact_ref',ref:it.id,title:it.filename,data:i===0?it:{}}))]}} artifactById={new Map(items.slice(1).map(it=>[it.id,it]))}/></section></>}createRoot(document.getElementById('root')).render(<App/>);"},
plugins:[{name:'local-fixtures',setup(b){
 for(const [filter,key] of [[/shared\/api\/studio$/,'studio'],[/shared\/api\/chatArtifacts$/,'artifact'],[/\/i18n$/,'label'],[/^@tauri-apps\/plugin-dialog$/,'dialog']])b.onResolve({filter},()=>({path:key,namespace:'fixture'}));
 b.onLoad({filter:/.*/,namespace:'fixture'},a=>({contents:fixture[a.path]}));
}}]});
const browser=await chromium.launch({channel:process.env.PREVIEW_BROWSER_CHANNEL || (process.platform==='win32'?'msedge':undefined),headless:true});
try{
const page=await browser.newPage({viewport:{width:1280,height:2400}});page.setDefaultTimeout(6000);const requests=[],errors=[];
page.on('pageerror',e=>errors.push(e.message));
await page.route(/^https?:/,r=>{if(r.request().url()==='http://fixture.invalid/')return r.fulfill({contentType:'text/html',body:'<div id="root"></div>'});requests.push(r.request().url());return r.abort()});
await page.goto('http://fixture.invalid/');
await page.evaluate(()=>{
  const artifact=(c,filename,mime,kind)=>({id:c.repeat(32),filename,mime,preview_v1:{version:1,kind},size:96});
  window.items=[artifact('a','piece.html','text/html','html'),artifact('b','note.md','text/markdown','markdown'),artifact('c','letter.pdf','application/pdf','pdf'),artifact('d','thing.glb','model/gltf-binary','model'),artifact('f','missing.txt','text/plain','text')];
  window.docs={['a'.repeat(32)]:'<!doctype html><html><head><style>.dark{background:rgb(1, 2, 3)}</style></head><body class="dark"><h3>Static content</h3><script>document.body.dataset.ran=1</script><canvas></canvas><iframe srcdoc="fixture"></iframe><form action="http://missing.invalid/"><input></form><img src="http://missing.invalid/track"><a href="https://missing.invalid/">external site</a></body></html>', ['b'.repeat(32)]:'# Markdown Title\n\n![alternative](http://missing.invalid/i) [safe label](http://missing.invalid/l)'};
  window.long='<p>\u{1F431} FIRST</p>';window.offsets=[];window.reads=[];window.saved=[];window.spaceSaved=[];window.revision=1;
});
await page.addScriptTag({content:out.outputFiles[0].text});
const studio=page.locator('#studio'),chat=page.locator('#chat'),long=studio.locator('article').filter({hasText:'Long document'});const key=(name)=>({name,exact:true});
const toggle=part=>part.getByRole('button',key('v5.studio.widget.openPreview')).click();
await long.getByRole('button',key('chat.artifacts.download')).click();assert.deepEqual(await page.evaluate(()=>window.spaceSaved),[['s','long']]);
await toggle(long);await long.frameLocator('iframe').getByText('\u{1F431} FIRST').waitFor();
await long.getByRole('button',key('v5.studio.file.loadMore')).click();
await long.frameLocator('iframe').getByText('TAIL').waitFor();
assert.deepEqual(await page.evaluate(()=>window.offsets),[0,Array.from('<p>\u{1F431} FIRST</p>').length]);
assert.equal(await long.getByRole('button',key('v5.studio.file.loadMore')).count(),0);
await long.getByRole('button',key('v5.studio.widget.closePreview')).click();await toggle(long);await page.evaluate(()=>window.revision=2);
await long.getByRole('button',key('v5.studio.file.loadMore')).click();await long.getByText('v5.studio.file.previewUnavailable').waitFor();
for(const [idx,name] of [['a','piece.html'],['b','note.md']]){
 const art=studio.locator('article').filter({hasText:name});await toggle(art);
 const row=chat.getByText(name,{exact:true}).locator('../..');await row.getByRole('button',key('chat.artifacts.preview')).click();
 for(const area of [art,chat]){
  if(idx==='a'){
   const f=area.frameLocator('iframe');await f.getByRole('heading',key('Static content')).waitFor();
   assert.equal(await f.locator('body').getAttribute('data-ran'),null);
   assert.equal(await f.locator('body').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(1, 2, 3)');
   assert.equal(await f.locator('iframe').count(),0);assert.equal(await f.locator('input').isDisabled(),true);
   assert.equal(await f.getByText('external site').getAttribute('href'),null);await area.getByText('filePreview.static').waitFor();
  } else{
   await area.getByRole('heading',key('Markdown Title')).waitFor();assert.equal(await area.getByRole('link',key('safe label')).count(),0);
   await area.getByText('alternative',{exact:true}).waitFor();
  }
 }
}
for(const name of ['letter.pdf','thing.glb']){
 const art=studio.locator('article').filter({hasText:name}),row=chat.getByText(name,{exact:true}).locator('../..');
 for(const area of [art,row]){await area.getByText('filePreview.download').waitFor();await area.getByRole('button',key('chat.artifacts.download')).click();}
}
const missing=studio.locator('article').filter({hasText:'missing.txt'});await toggle(missing);await missing.getByText('v5.studio.widget.previewUnavailable').waitFor();
await chat.getByText('missing.txt',{exact:true}).locator('../..').getByRole('button',key('chat.artifacts.preview')).click();await chat.getByText('chat.artifacts.previewFailed').waitFor();
assert.deepEqual(await page.evaluate(()=>window.saved),['c','c','d','d'].map(c=>[c.repeat(32),'fixture-output']));
assert(!await page.evaluate(()=>window.reads.some(id=>id.startsWith('c')||id.startsWith('d'))));
assert.deepEqual(requests,[]);assert.deepEqual(errors,[]);console.log('PASS: actual chat bubble/hook and studio canvas; shared HTML/Markdown body, isolation, Unicode pagination/revision, binary original-save IPC, missing source.');
}finally{await browser.close()}
