/** Production StudioWindow/getStudioSpace; the desktop runtime IPC is a fixture. */
import {build} from 'esbuild';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const require = createRequire(process.env.PLAYWRIGHT_PACKAGE_JSON || import.meta.url);
const {chromium} = require('playwright');
const out = await build({
  write: false, bundle: true, outdir: 'browser-smoke', platform: 'browser', jsx: 'automatic',
  define: {'process.env.NODE_ENV': '"production"'},
  stdin: {loader: 'tsx', resolveDir: root, contents: `
    import {createRoot} from 'react-dom/client';
    import {initUIPrefs} from './src/shared/uiPreferences';
    import {wsClient} from './src/shared/api/ws';
    import {StudioWindow} from './src/windows/studio/StudioWindow';
    window.refreshStudio = () => wsClient._setState('connected');
    initUIPrefs().then(() => createRoot(document.getElementById('root')).render(
      <StudioWindow navOpen onToggleNav={() => {}} onAskBuild={() => {}} />
    ));
  `},
});

const browser = await chromium.launch({channel: process.env.PREVIEW_BROWSER_CHANNEL || (process.platform === 'win32' ? 'msedge' : undefined), headless: true});
try {
  const page = await browser.newPage({viewport: {width: 1280, height: 850}});
  page.setDefaultTimeout(6000);
  const requests = [], errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route(/^https?:/, route => {
    if (route.request().url() === 'http://fixture.invalid/') {
      return route.fulfill({contentType: 'text/html', body: '<div id="root" style="display:flex;height:96vh"></div>'});
    }
    requests.push(route.request().url());
    return route.abort();
  });
  await page.goto('http://fixture.invalid/');
  await page.evaluate(() => {
    localStorage.setItem('presencekit.language', 'en-US');
    const note = (id,title,text) => ({id, title, revision: 1, type: 'note', data: {text}});
    const file = {id:'file', type:'file', title:'Static fallback', ref:'piece.html', revision:1};
    const placement = (item_id, preview, span=1) => ({item_id,preview,span});
    const detail = {
      id:'studio', name:'Studio work', revision:4, layout:'grid',
      items:[note('letter','Closed envelope','First line.\n\n' + 'Intervening text. '.repeat(55) + '\n\nLAST LINE [outside](https://outside.invalid/) ![alt](https://outside.invalid/img)'), note('excerpt','Excerpt card','SHORT PREVIEW ' + 'a'.repeat(180) + ' EXCERPT TAIL'), note('full','Original card','FULL CARD MARKER'), note('omitted','Omitted','OMITTED CONTENT'), note('untitled',null,'UNTITLED PRIVATE FIRST LINE'), {id:'widget', type:'widget', data:{kind:'html_artifact',artifact_id:'PRIVATE WIDGET REFERENCE'}}, file],
      view_v1:{version:1,revision:3,title:'Letters after rain',theme:'night',columns:3,
        accent:'#FACADA',background:'#151522',foreground:'#FFF1DF',sections:[
          {title:'Correspondence',items:[placement('letter','title',2),placement('excerpt','excerpt')]},
          {title:'Native cards',items:[placement('full','full'),placement('file','full'),placement('untitled','title'),placement('widget','title')]},
        ]},
    };
    const respond = (endpoint,args) => {
      window.calls.push([endpoint,args]);
      const list = () => ({spaces:[{id:detail.id,name:detail.name,revision:detail.revision,view_v1:{...detail.view_v1,title:'LIST MUST NOT CONTROL VIEW'}}]});
      switch (endpoint) {
        case 'load_ui_prefs': return '{"character.active":{"id":"fixture-character"}}';
        case 'save_ui_prefs': return;
        case 'reality_connection_key': return 'studio-fixture';
        case 'open_reality_session': return {session_id:'studio-session',char_id:args.charId,owner_id:'fixture',
          domain:'reality',connection_key:'studio-fixture',expires_at:Date.now()/1000+3600};
        case 'load_studio_library': return {artifacts:Array.from({length:47},(_,i)=>({
          id:'work-'+i, filename:'work-'+i+'.html', mime:'text/html; charset=utf-8', previewable:true, revision:1,
        })),self_items:[]};
        case 'read_chat_artifact_source': return '<h1>'+args.artifactId+'</h1><script>window.pwned=1</script><img src="https://outside.invalid/card">';
        case 'list_studio_spaces': return list();
        case 'get_studio_space': {
          if (args.charId !== 'fixture-character') throw 'HTTP 403: wrong character';
          if (args.spaceId !== 'studio') throw 'HTTP 404: missing';
          if (window.mode === 'denied') throw 'HTTP 403: revoked';
          const space = structuredClone(detail);
          if (window.mode === 'rollback') delete space.view_v1;
          if (window.mode === 'bad') space.view_v1.sections[0].items[0].item_id = 'private-record-not-in-detail';
          return space;
        }
        case 'update_studio_item': {
          assertFixture(args.itemId === 'letter' && args.payload.expected_revision === 1 && args.charId === 'fixture-character');
          const item = detail.items[0];
          item.data.text = args.payload.data.text;
          item.revision++;
          detail.revision++;
          return item;
        }
        case 'offline_preview_open': throw Error('Synthetic offline runtime unavailable');
        case 'read_studio_space_file':
          assertFixture(args.itemId === 'file' && args.charId === 'fixture-character');
          return {item:file, content:'<script>window.pwned=1</script><img src="https://outside.invalid/html"><canvas>interactive</canvas>', truncated:false};
        default: throw Error('Unexpected IPC: '+endpoint);
      }
    };
    function assertFixture(value) { if (!value) throw Error('Unexpected IPC arguments'); }
    window.calls = []; window.mode = 'valid';
    window.__TAURI_INTERNALS__ = { invoke: async (...args) => respond(...args) };
  });
  for (const entry of out.outputFiles) {
    if (entry.path.endsWith('.css')) await page.addStyleTag({content: entry.text});
    else await page.addScriptTag({content: entry.text});
  }

  const design = page.locator('.studio-designed'), host = page.locator('.studio-designed-host');
  await design.getByRole('heading', {name:'Letters after rain'}).waitFor();
  assert.equal(await host.evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(21, 21, 34)');
  assert.equal(await design.getByRole('heading', {name:'Letters after rain'}).evaluate(el => getComputedStyle(el).color), 'rgb(255, 241, 223)');
  const grid = design.locator('.studio-designed-grid').first();
  assert.equal((await grid.evaluate(el => getComputedStyle(el).gridTemplateColumns)).split(' ').length, 3);
  assert.equal(await grid.locator('.studio-designed-placement').first().evaluate(el => getComputedStyle(el).gridColumnStart), 'span 2');
  assert.equal(await design.getByText(/LAST LINE/).count(), 0);
  assert.equal(await design.getByText(/EXCERPT TAIL/).count(), 0);
  assert.equal(await design.getByText(/SHORT PREVIEW/).isVisible(), true);
  assert.equal(await design.getByText('FULL CARD MARKER').isVisible(), true);
  assert.equal(await design.getByText('OMITTED CONTENT').count(), 0);
  assert.equal(await design.getByText('UNTITLED PRIVATE FIRST LINE').count(), 0);
  assert.equal(await design.getByText('PRIVATE WIDGET REFERENCE').count(), 0);
  const unnamed = design.locator('summary').filter({hasText:'Open item'});
  assert.equal(await unnamed.count(), 2);
  await unnamed.first().click();
  await design.locator('article').filter({hasText:'UNTITLED PRIVATE FIRST LINE'}).waitFor();
  await unnamed.first().click();
  await design.getByText('UNTITLED PRIVATE FIRST LINE').first().waitFor({state:'detached'});
  assert.equal(await page.getByText('LIST MUST NOT CONTROL VIEW').count(), 0);
  assert.equal(await page.evaluate(() => window.calls.some(([cmd]) => cmd === 'read_studio_space_file')), false);

  await page.setViewportSize({width: 530, height: 850});
  assert.equal((await grid.evaluate(el => getComputedStyle(el).gridTemplateColumns)).split(' ').length, 1);
  assert.equal(await grid.locator('.studio-designed-placement').first().evaluate(el => getComputedStyle(el).gridColumnStart), 'span 1');
  const letter = design.locator('details').first();
  await letter.locator('summary').press('Enter');
  await letter.getByText(/LAST LINE/).scrollIntoViewIfNeeded();
  assert.equal(await letter.getByRole('link').count(), 0);

  await letter.getByRole('button', {name:'Edit',exact:true}).click();
  await letter.locator('textarea').fill('Edited end of letter');
  await letter.getByRole('button', {name:'Save',exact:true}).click();
  await letter.getByText('Edited end of letter').waitFor();

  const staticCard = design.locator('article').filter({hasText:'Static fallback'});
  await staticCard.locator('button').filter({hasText:'Preview'}).first().click();
  const preview = page.getByRole('dialog', {name:'Static fallback'});
  await preview.getByText(/Interactive preview unavailable/).waitFor();
  await preview.frameLocator('iframe').locator('canvas').waitFor();
  assert.equal(await preview.frameLocator('iframe').locator('script').count(), 0);
  await page.keyboard.press('Escape');
  await preview.waitFor({state:'detached'});

  await host.getByRole('button', {name:'All content'}).click();
  await host.getByText('OMITTED CONTENT').waitFor();
  await host.getByRole('button', {name:'Original layout'}).click();
  await host.getByText('Edited end of letter').waitFor();
  await host.getByRole('button', {name:'Designed view'}).click();
  await design.waitFor();

  for (const mode of ['bad', 'valid', 'rollback', 'valid', 'denied']) {
    await page.evaluate(next => { window.mode = next; window.refreshStudio(); }, mode);
    if (mode === 'valid') await design.waitFor();
    else await design.waitFor({state:'detached'});
    if (mode === 'bad' || mode === 'rollback') await host.getByText('OMITTED CONTENT').waitFor();
  }
  await page.getByRole('button',{name:'Retry',exact:true}).waitFor();
  assert.equal(await page.getByText('Edited end of letter').count(), 0);
  await page.evaluate(() => { window.mode='valid'; });
  await page.getByRole('button',{name:'Retry',exact:true}).click();
  await design.waitFor();
  await page.getByRole('button',{name:/All works & artifacts/}).click();
  const card = page.locator('iframe[title="work-0.html"]');
  await card.contentFrame().getByRole('heading',{name:'work-0',exact:true}).waitFor();
  assert.equal(await card.getAttribute('sandbox'), '');
  assert.equal(await card.contentFrame().locator('script').count(), 0);
  assert.equal(await page.evaluate(()=>window.calls.some(([cmd,args])=>cmd==='read_chat_artifact_source' && args.artifactId==='work-46')),false);
  await page.getByText('work-46.html',{exact:true}).scrollIntoViewIfNeeded();
  await page.locator('iframe[title="work-46.html"]').contentFrame().getByRole('heading',{name:'work-46'}).waitFor();
  await card.waitFor({state:'detached'});
  assert.deepEqual(requests, []);
  assert.deepEqual(errors, []);
  console.log('PASS: Studio entry IPC/role pinning, themed wide and narrow layout, keyboard envelope/full editable text, excerpts, native fallback, revoked/invalid/rolled back details, no external requests.');
} finally {
  await browser.close();
}
