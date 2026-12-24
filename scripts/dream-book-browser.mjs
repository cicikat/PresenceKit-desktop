// Offline IPC fixture for the actual Ribbon → DreamWindow route, with a private Vite server.
import fs from 'node:fs';
const common = fs.readFileSync('scripts/client-fixes-browser.mjs', 'utf8').replaceAll('\r\n', '\n');
const bootstrap = common.slice(0, common.indexOf('try {\n await page.goto'));
const fixture = `
 if(cmd==='dream_get_state') return {status:window.stageStatus||'REALITY_CHAT', dream_id:window.stageStatus?'sleep1':null,scene_label:'雨夜末班车',dream_mode:'sandbox'};
 if(cmd==='dream_list_scenarios')return {scenarios:[{id:'rain',title:'雨夜末班车'}]};
 if(cmd==='dream_get_capabilities')return {supported_modes:['scenario','sandbox','mirror'],rpg:{available:false}};
 if(cmd==='dream_enter'){window.stageStatus='DREAM_ACTIVE';return {ok:true};}
 if(cmd==='dream_chat')return {reply:'雨水沿着车窗淌下来。你想坐靠窗的位置吗？',segments:[
   {type:'env',text:'雨水沿着车窗淌下来。'},{type:'say',text:'你想坐靠窗的位置吗？'}]};
 if(cmd==='dream_wake'){
   if(window.stageStatus==='DREAM_CLOSING'){window.stageStatus='REALITY_CHAT';return {retained:false,closed_now:true,archive_ok:true};}
   if(window.stageStatus==='DREAM_EXIT_REQUESTED'){window.stageStatus='DREAM_CLOSING';throw new Error('HTTP 409');}
   window.stageStatus='DREAM_EXIT_REQUESTED';return {retained:true,dream_id:'sleep1',retention_text:'等一下，车还没来。'};
 }
 if(cmd==='dream_resume'){window.stageStatus='DREAM_ACTIVE';return {ok:true,resumed:true};}
 if(cmd==='dream_list_archive')return {items:[{dream_id:'old1',char_id:'fixture-character',summary_title:'海边的信',summary_preview:'退潮后，沙子里留下了一封信。',world_name:'海岸',dream_mode:'sandbox',valid_turns:5,started_at:1797000000}],has_more:false};
 if(cmd==='dream_get_archive')return {dream_id:'old1',char_id:'fixture-character',metadata:{dream_id:'old1',char_id:'fixture-character',summary_title:'海边的信'},messages:[{role:'assistant',content:'信封是空的。'}]};
 if(cmd==='list_live2d_models')return [];
`;
const checks = `
const server=await createServer({server:{host:'127.0.0.1',port:15293,strictPort:true,hmr:false}});
try {
 await server.listen();
 page.setDefaultTimeout(10000);
 await page.route('**/*', route => new URL(route.request().url()).hostname==='127.0.0.1' ? route.continue() : route.abort());
 await page.goto('http://127.0.0.1:15293');
 await page.locator('.dream-entry__button').waitFor();
 await page.locator('.dream-entry__button').click();
 await page.locator('.dream-cover__enter').waitFor();
 check(!await page.locator('.dream-bookbar__wake').count(),'Wake on idle');
 await page.locator('.dream-bookbar > button').click();
 await page.locator('.dream-theme').waitFor({state:'detached'});
 check(!await page.locator('.dream-afterglow').count(),'Afterglow on idle');
 await page.locator('.dream-entry__button').click();
 await page.locator('.dream-cover__enter').waitFor();
 await page.locator('.dream-cover select').first().selectOption('scenario');
 await page.locator('.dream-cover select').nth(1).selectOption('rain');
 await page.screenshot({path:'.tmp/dream-cover.png'});
 await page.locator('.dream-open-book').click();
 await page.getByText('海边的信',{exact:true}).click();
 await page.getByText('信封是空的。').first().waitFor();
 await page.keyboard.press('Escape');
 await page.locator('.dream-cover__enter').click();
 await page.locator('.dream-chat__textarea').fill('下一站是哪里？');
 await page.locator('.dream-chat__send-btn').click();
 await page.getByText(/雨水沿着车窗/).first().waitFor();
 await page.locator('.dream-chat__textarea').fill('这句还没有发出去。');
 await page.locator('.dream-bookbar__actions button').first().click();
 await page.locator('.dream-portrait-input input').waitFor();
 const turns=()=>page.evaluate(()=>window.calls.filter(x=>x.cmd==='dream_chat').length);
 const before=await turns();
 await page.getByText(/雨水沿着车窗/).waitFor();
 await page.locator('.dream-reader__next').click();
 if(!await page.locator('.dream-reader__page[data-role=her]').count()) await page.locator('.dream-reader__next').click();
 await page.getByText(/你想坐靠窗/).waitFor();
 await page.getByText('上一句',{exact:true}).click();
 await page.getByText('最新',{exact:true}).click();
 check(await turns()===before,'reader submitted a turn');
 await page.locator('.dream-bookbar__actions button').first().click();
 await page.locator('.dream-chat__textarea').waitFor();
 check(await page.locator('.dream-chat__textarea').inputValue()==='这句还没有发出去。','lost draft');
 await page.locator('.dream-bookbar__scene').click();
 await page.locator('.dream-drawer').waitFor();
 await page.keyboard.press('Escape');
 check(!await page.evaluate(()=>window.calls.some(x=>x.cmd==='dream_wake')),'Esc woke a dream');
 await page.waitForTimeout(550);
 await page.screenshot({path:'.tmp/dream-reading.png'});
 await page.locator('.dream-bookbar__wake').click();
 await page.getByText('等一下，车还没来。').waitFor();
 await page.screenshot({path:'.tmp/dream-stay.png'});
 await page.locator('.dream-decision button').first().click();
 await page.locator('.dream-bookbar__wake').click();
 await page.locator('.dream-decision button').last().click();
 await page.getByText(/正在收尾|Still closing/).waitFor();
 check(await page.locator('.dream-chat__textarea').inputValue()==='这句还没有发出去。','lost draft during close');
 await page.locator('.dream-decision button').click();
 await page.locator('.dream-theme').waitFor({state:'detached'});
 const calls=await page.evaluate(()=>window.calls.filter(x=>['dream_enter','dream_wake','dream_resume'].includes(x.cmd)));
 check(calls[0].args.dreamMode==='scenario' && calls[0].args.scriptId==='rain','wrong story');
 check(calls.filter(c=>c.cmd==='dream_wake').length===4,'duplicate wake');
 check(!errors.length,errors.join(';'));
 console.log('PASS',calls);
} catch(error) {
 await page.screenshot({path:'.tmp/dream-failure.png'}); console.log(await page.locator('body').innerText(),errors,await page.evaluate(()=>window.calls.map(x=>x.cmd).slice(-30)));
 throw error;
} finally { await browser.close(); await server.close(); }
`;
const src=bootstrap.replace('window.calls.push({cmd,args});','window.calls.push({cmd,args});'+fixture);
const entry='.tmp/dream-book-check.mjs';
fs.mkdirSync('.tmp', {recursive:true});
fs.writeFileSync(entry, "import { createServer } from 'vite';\n"+src+checks);
await import('../'+entry);
