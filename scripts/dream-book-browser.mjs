// Offline IPC fixture for the actual Ribbon → DreamWindow route, with a private Vite server.
import fs from 'node:fs';
const common = fs.readFileSync('scripts/client-fixes-browser.mjs', 'utf8').replaceAll('\r\n', '\n');
const bootstrap = common.slice(0, common.indexOf('try {\n await page.goto'))
  .replace("channel:'msedge'", process.env.DREAM_TEST_CHROMIUM ? 'channel:undefined' : "channel:'msedge'");
const fixture = process.argv.includes('--seaside') ? `
 const homes=JSON.parse(sessionStorage.getItem('fixture.seaside')||'[]');
 const state=()=>window.stay ? {status:'DREAM_ACTIVE',dream_mode:'sandbox',dream_id:window.stay,
    long_home_id:window.resident,handoff:{version:1,revision:1,messages:[]}} : {status:'REALITY_CHAT'};
 if(cmd==='dream_get_state')return state();
 if(cmd==='dream_cast_world'){
   if(!args?.body)return {worlds:[],homes_version:1,homes};
   const request=args.body.home;
   if(!request)throw Error('missing instance action');
   let home=homes.find(h=>h.id===request.id);
   if(request.action==='create'){
     if(!request.request_id||!request.idea||window.lastCreate===request.request_id)throw Error('invalid create');
     window.lastCreate=request.request_id;
     home={id:'home_'+String(homes.length+1).repeat(32),version:1,revision:1,idea:request.idea,
       world:'cast_'+'1'.repeat(24),identity:'灯塔守望员',day:1,weather:'晴',house:'木屋',furniture:[],
       plant:'空地',neighbor:0,schedule:'码头散步',paused:false,offline:'pause',openings:['晨风','潮声']};
     homes.push(home);
   }else{
     if(!home||home.revision!==request.revision||window.stay&&window.resident!==home.id)throw Error('HTTP 409');
     switch(request.action){
       case 'plant':home.plant='向日葵种子';break;
       case 'furnish':home.furniture.push('藤椅');break;
       case 'move':home.house='白塔小楼';break;
       case 'visit':home.neighbor++;break;
       case 'advance':home.day++;home.plant='向日葵新芽';break;
       case 'daily':home.offline='daily';break;
       case 'freeze':home.offline='pause';break;
       case 'pause':home.paused=true;break;
       case 'resume':home.paused=false;break;
       default:throw Error('unknown home action');
     }
     home.revision++;
   }
   sessionStorage.setItem('fixture.seaside',JSON.stringify(homes));
   return {home};
 }
 if(cmd==='dream_enter'){
   const selected=args.cast?.home;
   const home=homes.find(h=>h.id===selected?.id);
   if(!home||home.paused||args.cast.world!==home.world||selected.revision!==home.revision||
      ![0,1].includes(selected.opening)||args.cast.opening!==''||args.cast.traits.length)throw Error('unsafe home selection');
   window.resident=home.id;
   window.stay=crypto.randomUUID();
   return {ok:true,...state()};
 }
 if(cmd==='dream_exit'){window.stay=null;return {closed_now:true,archive_ok:true};}
` : process.argv.includes('--handoff') ? `
 if(cmd==='dream_get_state'&&window.remote){
   window.reads=(window.reads||0)+1;
   return {status:'DREAM_ACTIVE',dream_id:'remote',dream_mode:'sandbox',handoff:structuredClone(window.remote)};
 }
 if(cmd==='dream_get_state')return {status:'REALITY_CHAT'};
 if(cmd==='dream_scene_action'){
   const state=window.remote;
   if(args.fork||args.body.dream_id!=='remote'||args.body.expected_revision!==state.revision)throw Error('wrong session or revision');
   const append=(message,reply)=>{
     state.messages.push({role:'user',content:message},{role:'assistant',content:reply});
     state.revision++;
   };
   if(state.revision===7){
     append('从手机出发','抵达港口');
     throw Error('HTTP 409: conflict');
   }
   if(state.revision===8){
     append(args.body.message,'港口亮起灯');
     throw Error('offline');
   }
   append(args.body.message,'看见远方的船');
   return {dream_id:'remote',reply:'看见远方的船'};
 }
` : process.argv.includes('--novel') ? `
 const dream_id='reading'+(window.bookNumber||0);
 const card={version:1,dream_id,turn:1,token:(window.expiry ||= Math.floor(Date.now()/1000)+480)+'.'+'a'.repeat(64),
   presentation:'station-v1',chapter:'夜班列车',time:'夜间',location:'北站',status:[],
   choices:[{id:'ask',action:'fill',label:'问路',text:'车站在哪？'}]};
 if(cmd==='list_live2d_models')return [];
 if(cmd==='dream_get_state')return window.booksOpen?{status:'DREAM_ACTIVE',dream_id,dream_mode:'sandbox',scene_label:'北站',scene_card:card}:{status:'REALITY_CHAT'};
 if(cmd==='dream_enter'){window.booksOpen=true;return {ok:true,dream_id,dream_mode:'sandbox',scene_card:card};}
 if(cmd==='dream_exit'){window.booksOpen=false;window.bookNumber=1;return {closed_now:true,archive_ok:true};}
 if(cmd==='dream_chat'){
   if(args.message==='断网')throw Error('offline');
   if(args.message==='下一站'){
     await new Promise(resolve=>window.releaseLate=resolve);
     return {dream_id,reply:'迟到的消息',force_exited:true};
   }
   const client=(await import('/src/shared/api/ws.ts')).wsClient;
   const emit=(type,delta)=>client._handleMessage(JSON.stringify({type,msg_id:'stream-novel',char_id:'fixture-character',delta}));
   const first='灯塔亮了。'+'水面映着灯影。'.repeat(100);
   const last='记得把车票带上。';
   emit('message_stream_start');
   emit('message_stream_delta','<env>'+first+'</env>');
   await new Promise(resolve=>window.finishNovel=resolve);
   emit('message_stream_delta','<say>'+last+'</say>');
   emit('message_stream_end');
   return {dream_id,scene_card:card,reply:first+last,segments:[{type:'env',text:first},{type:'say',text:last}]};
 }
` : process.argv.includes('--home') ? `
 if(cmd==='dream_get_state'){
   if(window.offline)throw Error('offline');
   if(window.branch)return {status:'DREAM_ACTIVE',dream_id:'sleep_b741c593',handoff:{version:1,revision:17,messages:[]},dream_mode:'sandbox',scene_label:'湖畔的树',
     scene_card:{version:1,turn:17,chapter:'第十七夜',time:'傍晚',location:'湖心岛',status:[],choices:[]}};
   return {status:'REALITY_CHAT'};
 }
 if(cmd==='dream_get_capabilities')throw Error('HTTP 404');
 if(cmd==='dream_list_scenarios')return {scenarios:[]};
 if(cmd==='dream_list_worlds'||cmd==='dream_cast_world')return {worlds:[]};
 if(cmd==='dream_list_archive')return {items:window.mixed?[
   {dream_id:'old1',char_id:'fixture-character',summary_title:'海边落日',summary_preview:'夕阳下的沙滩',dream_mode:'sandbox',valid_turns:5},
   {dream_id:'old2',char_id:'alternate-character',summary_title:'雪山夜色',summary_preview:'林间那场大雪',dream_mode:'sandbox',valid_turns:2}]:[],has_more:false};
 if(cmd==='get_prompt_assets'&&window.switched)return {characters:[{id:'alternate-character',label:'青云'}],active:{active_character:'alternate-character'},lorebooks:[],jailbreaks:[],dream_presets:[],world_cards:[]};
` : process.argv.includes('--adapter') ? `
 const visible={label:'车票',value:'三号车厢'};
 const card={version:1,dream_id:'adapter',turn:1,token:(window.cardExpiry ||= Math.floor(Date.now()/1000)+480)+'.'+'a'.repeat(64),
   chapter:'夜车',location:'南站',time:'夜间',status:[visible,{label:'天气',value:'雨'}],secret:'不应出现',
   draft_adapter:{version:1,rows:[visible]},choices:[{id:'ask',label:'问路',action:'fill',text:'怎么走？'}]};
 if(cmd==='dream_get_state')return window.entered?{status:'DREAM_ACTIVE',dream_id:'adapter',dream_mode:'sandbox',scene_card:card}:{status:'REALITY_CHAT'};
 if(cmd==='dream_enter'){window.entered=true;return {ok:true,dream_id:'adapter',dream_mode:'sandbox',scene_card:card};}
` : process.argv.includes('--station') ? `
 const stationCard = () => {
   const turn = window.stationTurn || 1;
   return {version:1,dream_id:'station',turn,token:(window.stationExpiry ||= Math.floor(Date.now()/1000)+480)+'.'+String(turn).repeat(64),
     presentation:turn===3?'unknown-v9':'station-v1',chapter:'雨夜车站',location:'候车厅',time:'夜晚',
     status:[{label:'验票',value:turn===1?'未检':'已检'}],
     choices:turn===1?[{id:'ask',action:'fill',label:'询问班次',text:'几点开车？'},{id:'var_check',action:'state',label:'检票',text:''}]:
       turn===2?[{id:'go',action:'send',label:'登车',text:'走进车厢。'}]:[{id:'ask',action:'fill',label:'找座位',text:'我的座位在哪里？'}]};
 };
 if(cmd==='dream_get_state')return window.entered?{status:'DREAM_ACTIVE',dream_id:'station',dream_mode:'sandbox',scene_card:stationCard()}:{status:'REALITY_CHAT'};
 if(cmd==='dream_enter'){window.entered=true;return {ok:true,dream_id:'station',dream_mode:'sandbox',scene_card:stationCard()};}
 if(cmd==='dream_scene_action'){
   const card=stationCard(),choice=args.body.choice;
   if(args.fork||args.body.dream_id!=='station'||choice.turn!==card.turn||choice.token!==card.token||
      choice.id!==(card.turn===1?'var_check':'go'))throw Error('wrong station choice');
   if(card.turn===1)await new Promise(resolve=>{window.finishCheck=resolve;});
   window.stationTurn=card.turn+1;
   return {dream_id:'station',reply:card.turn===1?'闸机亮了。':'车窗上蒙着雾。',scene_card:stationCard()};
 }
` : process.argv.includes('--ending') ? `
 const ending={id:'return',kind:'normal',title:'晨雾散去',text:'山路尽头是家。',art:'dawn'};
 const pace=window.pace||{mode:'guided',paused:false,version:1};
 const scenario={script_id:'rain',current_stage_id:'hall',graph:{version:1,pace,clues:['袖口有墨迹'],read:true,items:['badge'],ending:window.concluded?ending:undefined}};
 if(cmd==='dream_get_state')return {status:window.entered?'DREAM_ACTIVE':'REALITY_CHAT',dream_id:window.entered?'line':null,
   dream_mode:window.entered?'scenario':null,scenario:window.entered?scenario:undefined,galleries:{rain:{endings:[ending],read:['hall'],rewards:['badge']}}};
 if(cmd==='dream_list_scenarios')return {scenarios:[{id:'rain',title:'雨夜庄园',graph_version:1}]};
 if(cmd==='dream_scene_action'&&args.body.pace){
   if(args.body.dream_id!=='line'||args.fork||args.body.pace.version!==pace.version)throw Error('invalid pace change');
   window.pace={...args.body.pace,version:pace.version+1};return {dream_id:'line',pace:window.pace};
 }
 if(cmd==='dream_scene_action'){window.entered=true;return {ok:true,dream_id:'line',dream_mode:'scenario'};}
 if(cmd==='dream_chat'){window.concluded=true;return {dream_id:'line',reply:'窗外，晨雾正在消散。'};}
 if(cmd==='dream_list_archive')return {items:[{dream_id:'old1',char_id:'fixture-character',summary_title:'前一夜',summary_preview:'未拆开的信',dream_mode:'scenario',valid_turns:2}]};
 if(cmd==='dream_get_archive')return {dream_id:'old1',char_id:'fixture-character',metadata:{dream_id:'old1',char_id:'fixture-character',dream_mode:'scenario'},
   messages:[{role:'assistant',content:'拿起信。'}],scenario_graph_version:1,branchable_turns:[1]};
` : process.argv.includes('--save') ? `
 const card={version:1,dream_id:'manor',turn:1,token:(Math.floor(Date.now()/1000)+480)+'.'+'a'.repeat(64),
   chapter:'雨夜庄园',time:'傍晚',location:'前厅',status:[{label:'钥匙',value:window.key?'有':'无'}],
   choices:window.key?[]:[{id:'var_take',label:'拿钥匙',action:'state',text:''}],can_save:true};
 if(cmd==='dream_get_state')return window.entered?{status:'DREAM_ACTIVE',dream_id:'manor',dream_mode:'sandbox',scene_card:card}:{status:'REALITY_CHAT'};
 if(cmd==='dream_enter'){window.entered=true;return {ok:true,dream_id:'manor',dream_mode:'sandbox',scene_card:card};}
 if(cmd==='dream_scene_action'){
   if(args.fork)return {ok:true,dream_id:'branch',dream_mode:'sandbox'};
   if(args.body.choice.id==='save')return {dream_id:'manor',saved:true,scene_card:card};
   if(args.body.choice.id==='var_take'){window.key=true;return {dream_id:'manor',scene_card:{...card,choices:[],status:[{label:'钥匙',value:'有'}]}};}
 }
 if(cmd==='dream_list_archive')return {items:[{dream_id:'old1',char_id:'fixture-character',summary_title:'旧庄园',summary_preview:'庄园的钥匙',dream_mode:'sandbox',valid_turns:2}],has_more:false};
 if(cmd==='dream_get_archive')return {dream_id:'old1',char_id:'fixture-character',metadata:{dream_id:'old1',char_id:'fixture-character',dream_mode:'sandbox'},
   messages:[{role:'assistant',content:'钥匙还在桌上。'}],branchable_turns:[1],saves:[{turn:1,slot:2}],readonly_reason:window.locked?'缺少旧世界素材':undefined};
` : process.argv.includes('--rpg') ? `
 if(cmd==='dream_scene_action'&&args.body.improv){
   const req=args.body.improv;
   if(!args.fork||args.body.dream_mode!=='rpg'||args.body.script_id||args.body.rpg_party)throw Error('invalid improv');
   if(req.op==='list')return window.legacy?{ok:true}:{ok:true,modules:window.saved?[window.saved]:[]};
   if(req.op==='generate'){
     if(req.theme==='invalid')return {ok:false};
     if(req.theme!=='雪山悬案'||req.minutes!==90||req.difficulty!=='hard'||req.exclude.join(',')!=='超自然,魔法')throw Error('bad prompt');
     window.draft={id:'improv_'+(window.discarded?'b':'a').repeat(32),version:1,title:'雪线之外',summary:'营地空无一人',culprit:'隐藏答案'};
     return {ok:true,preview:window.draft};
   }
   if(req.id!==window.draft.id)throw Error('wrong draft');
   if(req.op==='cancel'){window.draft=null;window.discarded=true;return {ok:true};}
   if(req.op==='confirm'){window.saved=window.draft;window.draft=null;return {ok:true,preview:window.saved};}
 }
 if(cmd==='dream_scene_action' && args.body.rpg_party){
   window.entered=true;
   window.party=structuredClone(args.body.rpg_party);
   delete window.party.character.background;
   for(const c of [window.party.player,window.party.character])Object.assign(c,{hp:10+c.attributes.body,sanity:10+c.attributes.mind,statuses:[]});
   return {ok:true,dream_id:'snow1',dream_mode:'rpg'};
 }
 if(cmd==='dream_get_state')return {rpg_rules:window.party?{version:1,id:window.saved?'d20':'d100'}:undefined,rpg_party:window.party,status:window.entered?'DREAM_ACTIVE':'REALITY_CHAT',dream_mode:window.entered?'rpg':null,dream_id:window.entered?'snow1':null};
 if(cmd==='dream_get_capabilities')return {supported_modes:['scenario','rpg'],rpg:{available:true}};
 if(cmd==='dream_list_scenarios')return {scenarios:[{id:'rain',title:'雨夜庄园',rpg_rules:${process.argv.includes('--party') ? "{version:2,id:'d100'}" : 'undefined'}},...(window.deleted?[]:[{id:'snow',title:'雪山来信',rpg_points:${process.argv.includes('--party') ? 9 : 'undefined'},rpg_rules:${process.argv.includes('--party') ? "{version:1,id:'d100'}" : 'undefined'}}])]};
 if(cmd==='dream_enter'){window.entered=true;return {ok:true,dream_id:'snow1',dream_mode:'rpg'};}
 if(${process.argv.includes('--views')}&&!window.views)window.views={version:1,place:'basement',together:false,auto_left:2,
   places:['basement','attic'],private_facts:[{id:'p1',value:'地下室照片'},{id:'p2',value:'日记本'}],witnessed:[],other:'阁楼证明'};
 if(${process.argv.includes('--map')}&&window.views&&!window.views.map)window.views.map={
   version:1,visited:['basement'],routes:[{to:'attic',locked:false}],supplies:1,ground:[],offers:[],
   inventory:[{id:'ration',label:'口粮',kind:'food',equipped:false,tradable:false}],quests:[{id:'q',label:'寻找出口',done:0,total:2}]};
 if(${process.argv.includes('--table')}){
   if(!window.views){
     window.views={version:1,place:'cellar',together:false,auto_left:2,places:['lodge','cellar','radio'],
       private_facts:[{id:'p1',value:'暗房底片'},{id:'p2',value:'登记簿'}],witnessed:[],other:'同行者的隐藏证物',
       map:{version:1,visited:['lodge','cellar'],routes:[{to:'lodge',locked:false}],supplies:3,ground:[],offers:[],
         inventory:[{id:'coat',label:'防风外套',kind:'gear',equipped:true,tradable:false}],quests:[{id:'signal',label:'追查求救信号',done:2,total:3}]}};
     window.rows=[{lane:'kp',kind:'message',content:'私聊暗号雪松'},{lane:'shared',kind:'resolution',content:'风雪封山'}];
     window.rev=3;
   }
   if(cmd==='dream_rpg_correction'||cmd==='dream_rpg_turn'){
     const b=args.body,v=window.views;
     if(b.dream_id!=='snow1'||b.expected_scene_revision!==window.rev)throw Error('stale table turn');
     if(window.conflict){
       window.conflict=false;
       window.rev++;
       window.rows.push({lane:'shared',kind:'resolution',content:'暴风雪加剧'});
       throw Error('HTTP 409|code=RPG_REVISION_CONFLICT');
     }
     let content;
     if(cmd==='dream_rpg_correction'&&b.operation==='clarify'&&b.text==='改用绳索')content='修正确认';
     else if(b.lane==='kp'&&b.action==='move'&&b.message==='lodge'){
       v.place='lodge';v.together=true;v.map.supplies--;v.map.routes=[];
     }else if(b.lane==='kp'&&b.action==='share'&&v.together&&b.message==='p1'){
       v.witnessed.push(v.private_facts.shift().value);
     }else if(b.lane==='kp'&&b.message==='调查暗房')content='检定失败 87 / 40';
     else if(b.lane==='character'&&b.message==='抵挡袭击')content='战斗结束，体力剩余 7';
     else throw Error('unexpected table action');
     window.rev++;
     if(content)window.rows.push({lane:'shared',kind:'resolution',content,correlation_id:b.request_id});
     return {status:'completed',request_id:b.request_id,dice_roll_ids:b.message==='调查暗房'?['dice_1']:[]};
   }
 }
 if(cmd==='dream_rpg_state')return {session:{views:window.views,dream_id:'snow1',scene_revision:window.rev||3,status:'active'}};
 if(cmd==='dream_rpg_transcript')return {items:window.rows||[]};
 if(cmd==='dream_rpg_turn'){
   if(!args.body)throw Error('missing body');
   if(window.failure)return {status:'failed',request_id:args.body.request_id,error:window.failure};
   if(window.conflict){window.conflict=false;window.rev=5;throw Error('HTTP 409|code=RPG_REVISION_CONFLICT');}
   if(window.views&&args.body.action){
     const {action,message,lane,expected_scene_revision}=args.body;
     const v=window.views;
     if(lane!=='kp'||expected_scene_revision!==window.rev)throw Error('wrong view lane or revision');
     const map=v.map;
     if(action==='move'&&message==='attic'){
       v.place=message;v.together=true;
       if(map){
         map.supplies--;map.visited.push(message);map.quests[0].done++;
         map.routes=[{to:'basement',locked:true}];map.ground=[{id:'coat',label:'外套'}];map.offers=[{id:'key',label:'铜钥匙'}];
       }
     }
     else if(map&&action==='pickup'&&message==='coat')map.inventory.push({...map.ground.pop(),kind:'gear',equipped:false,tradable:false});
     else if(map&&action==='equip'&&message==='coat'){
       const coat=map.inventory.find(i=>i.id==='coat');coat.equipped=!coat.equipped;
     }
     else if(map&&action==='consume'&&message==='ration'){map.supplies+=3;map.inventory=map.inventory.filter(i=>i.id!==message);}
     else if(map&&action==='take'&&message==='key'){
       map.inventory.push({...map.offers.pop(),kind:'key',equipped:false,tradable:true});map.routes[0].locked=false;
     }
     else if(map&&action==='give'&&message==='key'){
       map.inventory=map.inventory.filter(i=>i.id!==message);map.offers=[{id:'key',label:'铜钥匙'}];map.routes[0].locked=true;
     }
     else if(action==='share'&&v.together&&message==='p1'){v.witnessed=['地下室照片'];v.private_facts.shift();}
     else if(action==='auto'&&message==='auto'&&v.auto_left){
       if(!window.autoStarted){
         window.autoStarted=true;
         return new Promise(resolve=>{window.late=()=>resolve({status:'failed',error:'cancelled'});});
       }
       v.auto_left--;
     }else if(action==='stop'&&message==='stop')return {status:'completed'};
     else throw Error('invalid view command');
     window.rev++;return {status:'completed'};
   }
   if(window.views)window.views.auto_left=2;
   if(!window.rows){
     window.rev=4;
     if(window.party)Object.assign(window.party.player,{hp:9,statuses:['擦伤']});
     window.rows=[{lane:'shared',kind:'resolution',content:'门开了',correlation_id:args.body.request_id}];
     throw Error('timeout');
   }
   return {status:'completed',request_id:args.body.request_id};
 }
` : `
 if(cmd==='dream_get_state') return {status:window.stageStatus||'REALITY_CHAT', dream_id:window.stageStatus?'sleep1':null,scene_label:'雨夜末班车',dream_mode:'sandbox'};
 if(cmd==='dream_list_scenarios')return {scenarios:[{id:'rain',title:'雨夜末班车'}]};
 if(cmd==='dream_get_settings')return {};
 if(cmd==='dream_cast_world'&&args?.body)return {revision:'review',versions:[],saved:args.body.confirm==='review'};
 if(cmd==='dream_cast_world' && !args?.body){
   const performances=['self','role','immersive','full','npc'].map((id,i)=>({
     id,identity:i===4?'庄园守夜人':'访客',memory:i<2,relationship:i<2?'familiar':'stranger',
     capabilities:['choices','status'],lucid:i<2,recall:i<2,
   }));
   const world={world:'manor',label:'雨夜庄园',openings:[{ref:'door',text:'轻轻敲门'}],
     traits:[{ref:'quiet',text:'轻声细语'}],capabilities:['choices','status']};
   return {worlds:[{...world,performances},{...world,world:'cabin',label:'旧雪屋'}]};
 }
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
 page.setDefaultTimeout(15000); page.setDefaultNavigationTimeout(120000);
 const more=()=>page.locator('.dream-actions > summary').click();
 const extras=()=>page.locator('.dream-extras > summary').click();
 await page.route('**/*', route => new URL(route.request().url()).hostname==='127.0.0.1' ? route.continue() : route.abort());
 await page.goto('http://127.0.0.1:15293');
 await page.locator('.dream-entry__button').waitFor({timeout:90000});
 await page.locator('.dream-entry__button').click();
 await page.locator('.dream-cover__enter').waitFor({timeout:90000});
 check(!await page.locator('.dream-bookbar__wake').count(),'Wake on idle');
 await page.locator('.dream-bookbar > button').click();
 await page.locator('.dream-theme').waitFor({state:'detached'});
 check(!await page.locator('.dream-afterglow').count(),'Afterglow on idle');
 await page.locator('.dream-entry__button').click();
 await page.locator('.dream-cover__enter').waitFor({timeout:90000});
 if(process.argv.includes('--seaside')){
   const panel=page.locator('.dream-long-home');
   const expand=async()=>{
     if(await page.locator('.dream-extras:not([open])').count())await extras();
     await panel.locator('summary').waitFor();
     if(!await panel.evaluate(el=>el.open))await panel.locator('summary').click();
   };
   const btn=name=>panel.getByRole('button',{name,exact:true});
   const homes=()=>page.evaluate(()=>JSON.parse(sessionStorage.getItem('fixture.seaside')||'[]'));
   const create=async idea=>{
     await panel.getByLabel('一句话创建').fill(idea);
     await btn('创建新家').click();
     await btn('回家').waitFor();
   };
   const visit=async opening=>{
     await panel.getByLabel('开场',{exact:true}).selectOption(String(opening));
     await btn('回家').click();
     await page.locator('.dream-chat__textarea').waitFor();
     await btn('回家').waitFor({state:'detached'});
     await expand();
     check(await page.evaluate(()=>window.calls.findLast(c=>c.cmd==='dream_enter').args.cast.home.opening)===opening,'wrong opening');
   };
   const leave=async()=>{
     await more(); await page.getByRole('button',{name:'直接退出',exact:true}).click();
     await page.locator('.dream-theme').waitFor({state:'detached'});
     await page.reload();
     await page.locator('.dream-entry__button').click({timeout:90000});
     await page.locator('.dream-extras > summary').waitFor({timeout:90000});
     await expand();
   };
   await expand();
   await create('我住在灯塔旁。');
   await visit(1);
   for(const name of ['种花','搬家','添置家具','拜访邻居'])await btn(name).click();
   const [first]=await homes();
   check(first.offline==='pause'&&first.neighbor===1&&first.day===1&&first.furniture.length===1,'incorrect initial stay');
   await leave();
   await visit(0);
   const restored=await panel.innerText();
   for(const value of ['白塔小楼','藤椅','向日葵种子','灯塔守望员'])check(restored.includes(value),'missing '+value);
   await btn('推进一天').dblclick();
   await panel.getByText(/向日葵新芽/).first().waitFor();
   check((await homes())[0].day===2,'duplicate settlement');
   await btn('离线计时').click();
   await btn('离线暂停').click();
   await btn('暂停世界').click();
   await btn('恢复世界').waitFor();
   check((await homes())[0].paused,'pause not saved');
   await btn('恢复世界').click();
   await leave();
   await create('我住在海湾。');
   await page.waitForFunction(()=>JSON.parse(sessionStorage.getItem('fixture.seaside')).length===2);
   const [old,fresh]=await homes();
   check(old.id!==fresh.id&&old.world===fresh.world&&old.neighbor===1&&old.day===2&&
     fresh.day===1&&fresh.neighbor===0&&!fresh.furniture.length&&fresh.plant==='空地','instance leak');
   await panel.getByLabel('选择住处').selectOption(old.id);
   await panel.getByText(/向日葵新芽/).first().waitFor();
   check(!errors.length,errors.join(';'));
   console.log('PASS seaside: two homes, two openings, persistent furniture, offline policy and day settlement');
 }else if(process.argv.includes('--handoff')){
   await page.locator('.dream-bookbar > button').click();
   await page.locator('.dream-theme').waitFor({state:'detached'});
   await page.evaluate(()=>window.remote={version:1,revision:7,messages:[
     {role:'user',content:'打开地图'},{role:'assistant',content:'标出了港口'}]});
   await page.locator('.dream-entry__button').click();
   const draft=page.locator('.dream-chat__textarea');
   const line=text=>page.locator('.dream-msg').getByText(text,{exact:true});
   const click=()=>page.locator('.dream-chat__send-btn').click();
   const writes=()=>page.evaluate(()=>window.calls.filter(c=>['dream_chat','dream_enter','dream_scene_action'].includes(c.cmd)).length);
   await line('标出了港口').waitFor();
   await draft.fill('继续前进');
   await click();
   await line('抵达港口').waitFor();
   check(await draft.inputValue()==='继续前进'&&await writes()===1,'lost draft or replayed conflict');
   await click();
   await line('港口亮起灯').waitFor();
   check(await writes()===2,'offline receipt replayed');
   await draft.fill('登高望远');
   await click();
   await line('看见远方的船').waitFor();
   for(let i=0;i<2;i++){
     const count=await page.evaluate(()=>window.reads);
     await more(); await page.getByRole('button',{name:'刷新本场'}).click();
     await page.waitForFunction(n=>window.reads>n,count);
   }
   check(await writes()===3,'poll resumed with a write');
   for(const text of ['标出了港口','抵达港口','港口亮起灯','继续前进','看见远方的船'])
     check(await line(text).count()===1,'duplicated or lost '+text);
   await page.evaluate(()=>window.remote={version:2,revision:11,messages:[]});
   await more(); await page.getByRole('button',{name:'刷新本场'}).click();
   await page.getByText(/还没读到本场最新进度/).waitFor();
   check(await draft.isDisabled()&&await writes()===3,'unsupported handoff allowed writes');
   check(!errors.length,errors.join(';'));
   console.log('PASS handoff: remote branch, conflict, lost response, read-only fallback');
 }else if(process.argv.includes('--novel')){
   const enter=page.locator('.dream-cover__enter'),chat=page.locator('.dream-chat__textarea');
   const top=async name=>{await more(); await page.locator('.dream-bookbar__actions').getByRole('button',{name,exact:true}).click();};
   const reader=page.locator('.dream-reader__page'), novel=page.locator('.dream-novel');
   const paragraph=novel.locator('.dream-novel__body p[data-role]');
   const body=page.locator('.dream-msg__segments');
   const turns=()=>page.evaluate(()=>window.calls.filter(c=>c.cmd==='dream_chat'||c.cmd==='dream_scene_action').length);
   const say=async text=>{await chat.fill(text);await page.locator('.dream-chat__send-btn').click();};
   const complete=text=>text.split('灯塔亮了').length===2&&text.split('水面映着灯影').length===101&&text.split('记得把车票带上').length===2;
   await enter.click();
   const assets=page.locator('.dream-scene-assets');
   await assets.locator('summary').click();
   const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
   for(const label of ['背景','服装立绘']){
     await assets.getByLabel(label,{exact:true}).setInputFiles({name:label+'.png',mimeType:'image/png',buffer:png});
     await assets.getByText(label+'.png',{exact:true}).waitFor();
   }
   await assets.locator('select').selectOption('happy');
   await assets.locator('summary').click();
   await say('出发');
   await body.getByText(/灯塔亮了/).first().waitFor();
   await top('小说');
   await paragraph.filter({hasText:'灯塔亮了'}).waitFor();
   await top('立绘');
   await reader.filter({hasText:'灯塔亮了'}).waitFor();
   await page.locator('img.dream-reader__model[src^="blob:"]').waitFor();
   check(await page.locator('.dream-reader__backdrop').evaluate(el=>el.style.backgroundImage.includes('blob:')),'missing scene background');
   await top('阅读');
   check((await body.innerText()).includes('灯塔亮了'),'stream missing in chat');
   await page.evaluate(()=>window.finishNovel());
   await body.getByText(/记得把车票带上/).first().waitFor();
   check(complete(await body.innerText()),'chat lost or duplicated a segment');
   await chat.fill('留在草稿');
   await top('小说');
   const input=novel.locator('textarea');
   check(await input.inputValue()==='留在草稿'&&complete((await paragraph.allTextContents()).join('')),'novel draft or content mismatch');
   await novel.locator('h2').first().waitFor();
   await input.dispatchEvent('keydown',{isComposing:true,key:'Enter',code:'Enter',bubbles:true});
   check(await input.inputValue()==='留在草稿'&&await turns()===1,'IME submitted a draft');
   await paragraph.filter({hasText:'记得把车票带上'}).click();
   await top('立绘');
   await reader.filter({hasText:'记得把车票带上'}).waitFor();
   check(await page.locator('.dream-portrait-input input').inputValue()==='留在草稿','portrait draft missing');
   const read=name=>page.locator('.dream-reader').getByRole('button',{name,exact:true}).click();
   await read('上一句');
   await read('显示全文');
   check((await reader.innerText()).split('水面映着灯影').length===101,'portrait skipped content');
   await read('自动');
   await read('暂停');
   await read('最新');
   await page.locator('.dream-scene-card > summary').click();
   for(const name of ['车票','前往站台','返回正文'])await page.locator('.dream-card-template').getByRole('button',{name,exact:true}).click();
   await page.locator('.dream-scene-card > summary').click();
   await top('阅读');
   check(await chat.inputValue()==='留在草稿'&&await turns()===1,'reader sent a turn or lost draft');
   await say('断网');
   await page.getByText(/这句话没能送达/).first().waitFor();
   check(complete(await body.innerText()),'offline text lost');
   await say('下一站');
   await page.waitForFunction(()=>!!window.releaseLate);
   await top('直接退出');
   await page.locator('.dream-theme').waitFor({state:'detached'});
   await page.locator('.dream-entry__button').click();
   await enter.click();
   await chat.waitFor();
   await page.evaluate(()=>window.releaseLate());
   await top('小说');
   await novel.waitFor();
   check(!/灯塔亮了|迟到的消息/.test(await novel.innerText())&&await turns()===3,'late reply contaminated new session');
   check(!errors.length,errors.join(';'));
   console.log('PASS novel: one long turn across three views, offline and late reply probes',await turns());
 }else if(process.argv.includes('--home')){
   const home=page.locator('.dream-home'), nav=name=>home.getByRole('button',{name,exact:true});
   const entry=page.locator('.dream-entry__button');
   const close=async()=>{
     await page.locator('.dream-bookbar > button').first().click();
     await page.locator('.dream-theme').waitFor({state:'detached'});
   };
   check(!await home.count()&&!await page.locator('.dream-long-home').count(),'extra routes mounted on entry');
   await extras();
   for(const width of [1280,390]){
     await page.setViewportSize({width,height:width===390?780:900});
     await nav('导入与管理世界').focus();
     await page.keyboard.press('Tab');
     check(await home.evaluate(node=>node.contains(document.activeElement)&&node.scrollWidth<=node.clientWidth+1&&
       [...node.querySelectorAll('button')].every(button=>{const r=button.getBoundingClientRect();return r.width>0&&r.left>=0&&r.right<=innerWidth+1;})),'home keyboard or layout '+width);
     await page.screenshot({path:'.tmp/dream-home-'+width+'.png'});
   }
   await page.locator('.dream-cover__choices select').first().selectOption('scenario');
   await page.waitForFunction(()=>document.querySelector('select[aria-label="选择剧本"]')?.textContent.includes('暂无剧本'));
   check(await page.locator('.dream-cover__enter').isDisabled()&&!await page.locator('.dream-cover option[value="rpg"]').count()&&!await nav('回忆图鉴').count(),'empty legacy catalog exposed unsupported entry');
   await page.setViewportSize({width:1280,height:900});
   await nav('回看梦境').click();
   await page.getByText('还没有可回放的梦境。').waitFor();
   await page.locator('.dream-replay-sidebar .dream-side-placeholder__close').click();
   await page.evaluate(()=>window.mixed=true);
   await nav('回看梦境').click();
   await page.getByText('海边落日',{exact:true}).waitFor();
   check(!await page.getByText('雪山夜色',{exact:true}).count(),'foreign archive shown');
   await page.evaluate(async()=>{
     window.switched=true;
     (await import('/src/shared/activeCharacter.ts')).setActiveCharacterInfo({id:'alternate-character',name:'青云',avatarRevision:0});
   });
   await page.getByText('海边落日',{exact:true}).waitFor({state:'detached'});
   await page.locator('.dream-cover').getByText(/青云/).first().waitFor();
   if(!await page.locator('.dream-replay-sidebar').isVisible()){if(!await home.count())await extras();await nav('回看梦境').click();}
   await page.getByText('雪山夜色',{exact:true}).waitFor();
   check(!await page.getByText('海边落日',{exact:true}).count(),'stale archive after switch');
   await page.locator('.dream-replay-sidebar .dream-side-placeholder__close').click();
   await close();
   await page.evaluate(()=>window.offline=true);
   await entry.click();
   await page.getByText(/暂时连不上/).waitFor();
   await close();
   await entry.click();
   const retry=page.locator('.dream-theme').getByRole('button',{name:'重试',exact:true});
   await retry.waitFor();
   await page.evaluate(()=>{window.offline=false;window.branch=true;});
   await retry.click();
   await page.locator('.dream-chat__textarea').fill('未发送的草稿');
   await more();
   await page.locator('.dream-actions').getByText('刷新本场').waitFor();
   await more();
   await page.locator('.dream-chat__textarea').waitFor();
   check(await page.locator('.dream-chat__textarea').inputValue()==='未发送的草稿'&&
     (await page.locator('.dream-scene-card summary').first().innerText()).includes('湖心岛'),'lost active branch');
   check(!await page.evaluate(()=>window.calls.some(c=>['dream_enter','dream_chat','dream_scene_action','dream_resume','dream_wake'].includes(c.cmd))),'home started or changed a session');
   check(!errors.length,errors.join(';'));
   console.log('PASS home 1280/390 keyboard, old server, empty library, character switch, offline restart, branch');
 }else if(process.argv.includes('--ending')){
   await page.locator('.dream-cover__choices select').first().selectOption('scenario');
   await page.getByLabel('选择剧本').selectOption('rain');
   await page.getByText('结局与插图',{exact:true}).click();
   await page.getByText('山路尽头是家。').waitFor();
   check(await page.locator('.dream-gallery svg').count()===1,'unearned gallery entry');
   await page.locator('.dream-cover__enter').click();
   await page.getByText('已读',{exact:true}).waitFor();
   const actions=()=>page.evaluate(()=>window.calls.filter(c=>c.cmd==='dream_scene_action').map(c=>c.args));
   const enter=(await actions())[0];
   check(enter.fork && enter.body.scenario_graph_version===1 && enter.body.script_id==='rain' && enter.body.dream_mode==='scenario','missing graph version');
   const pace=page.getByLabel('主线节奏');
   check(await pace.inputValue()==='guided','missing default');
   await pace.selectOption('free');
   await page.waitForFunction(()=>document.querySelector('.dream-route select')?.value==='free');
   await page.getByRole('button',{name:'暂停主线'}).click();
   await page.getByRole('button',{name:'恢复主线'}).click();
   await page.getByRole('button',{name:'暂停主线'}).waitFor();
   check(!await page.evaluate(()=>window.calls.some(c=>c.cmd==='dream_chat')),'pace sent a turn');
   const writes=(await actions()).length;
   await page.locator('.dream-chat__textarea').fill('走进晨雾');
   await page.locator('.dream-chat__send-btn').click();
   await page.getByText('山路尽头是家。').waitFor();
   await more(); await page.locator('.dream-actions button').first().click();
   await page.getByRole('button',{name:'跳过已读'}).click();
   check(await page.evaluate(()=>window.calls.filter(c=>c.cmd==='dream_chat').length)===1 && (await actions()).length===writes,'skip submitted turn');
   await page.reload();
   await page.locator('.dream-entry__button').click();
   await page.locator('.dream-open-book').click();
   await page.getByText('前一夜',{exact:true}).click();
   await page.getByText('从这里另开一场梦').click();
   await page.getByRole('button',{name:'另开一场',exact:true}).click();
   await page.waitForFunction(()=>window.calls.some(c=>c.cmd==='dream_scene_action'));
   const fork=(await actions())[0];
   check(fork.fork && fork.body.scenario_graph_version===1 && fork.body.fork.dream_id==='old1' && fork.body.fork.turn===1,'graph fork mismatch');
   check(!errors.length,errors.join(';'));
   console.log('PASS ending');
 }else if(process.argv.includes('--adapter')){
   await page.evaluate(()=>{
     const RealWorker=window.Worker;
     window.adapterRows=[];window.terminated=0;
     window.Worker=class extends RealWorker {
       postMessage(rows,...rest){
         window.adapterRows.push(rows);
         if(!window.stall)super.postMessage(rows,...rest);
       }
       terminate(){window.terminated++;super.terminate();}
     };
   });
   await page.locator('.dream-cover__enter').click();
   await page.locator('.dream-scene-card > summary').click();
   const box=page.locator('.dream-card-adapter'), draft=page.locator('.dream-chat__textarea');
   const click=name=>box.getByRole('button',{name,exact:true}).click();
   const run=async()=>{await click('授权本卡一次');await click('用公开变量填入草稿');};
   await click('授权本卡一次');
   check(await page.evaluate(()=>window.adapterRows.length===0),'worker before user request');
   await click('用公开变量填入草稿');
   await box.getByText(/已填入草稿/).waitFor();
   check(await draft.inputValue()==='车票 · 三号车厢','wrong adapter text');
   check(await page.evaluate(()=>JSON.stringify(window.adapterRows)===JSON.stringify([[{label:'车票',value:'三号车厢'}]])&&window.terminated===1),'worker received nonpublic input or remained active');
   await draft.fill('保留草稿');
   await page.evaluate(()=>window.stall=true);
   await run();
   await click('撤销授权');
   await box.getByText(/已撤销授权/).waitFor();
   check(await page.evaluate(()=>window.terminated===2),'worker survived revoke');
   await run();
   await box.getByText(/等待超时/).waitFor();
   check(await page.evaluate(()=>window.terminated===3),'worker survived timeout');
   await page.evaluate(()=>window.Worker=undefined);
   await run();
   await box.getByText(/隔离环境不可用/).waitFor();
   check(await draft.inputValue()==='保留草稿','failed helper overwrote draft');
   await page.getByRole('button',{name:/问路/}).click();
   check(await draft.inputValue()==='怎么走？','native choice blocked');
   await draft.fill('继续故事');
   check(await draft.inputValue()==='继续故事'&&!await page.evaluate(()=>window.calls.some(c=>['dream_chat','dream_scene_action'].includes(c.cmd))),'draft unexpectedly submitted');
   check(!errors.length,errors.join(';'));
   console.log('PASS adapter');
 }else if(process.argv.includes('--station')){
   await page.locator('.dream-cover__enter').click();
   const card=page.locator('.dream-scene-card'),rich=card.locator('.dream-card-template');
   const open=name=>rich.getByRole('button',{name,exact:true}).click();
   const writes=()=>page.evaluate(()=>window.calls.filter(c=>['dream_scene_action','dream_chat'].includes(c.cmd)));
   const draft=page.locator('.dream-chat__textarea');
   await page.locator('.dream-scene-card > summary').click();
   await open('车票');
   await open('前往站台');
   await open('返回正文');
   await open('再看车票');
   await open('前往站台');
   await rich.getByRole('button',{name:/询问班次/}).click();
   check(await draft.inputValue()==='几点开车？'&&!(await writes()).length,'station navigation or draft sent a turn');
   const elapsed=await card.locator('.dream-card-duration').first().innerText();
   check(/[0-9]/.test(elapsed),'missing station timing');
   const start=performance.now();
   const old=await rich.getByRole('button',{name:/检票/}).elementHandle();
   await old.dblclick();
   await page.waitForFunction(()=>!!window.finishCheck);
   check((await writes()).length===1,'double submission');
   await page.evaluate(()=>window.finishCheck());
   await page.locator('.dream-msg').getByText('闸机亮了。',{exact:true}).first().waitFor();
   await old.evaluate(node=>node.click());
   check((await writes()).length===1,'retired station button still active');
   await card.getByRole('button',{name:'关闭富文本'}).click();
   await card.getByText(/已关闭富文本/).waitFor();
   check(!await rich.isVisible(),'rich station still visible');
   await card.getByRole('button',{name:'开启富文本'}).click();
   await card.getByRole('button',{name:/登车/}).click();
   await page.locator('.dream-msg').getByText('车窗上蒙着雾。',{exact:true}).first().waitFor();
   await card.getByText(/未知模板/).waitFor();
   check(!await rich.isVisible(),'unknown template rendered');
   await card.getByRole('button',{name:/找座位/}).click();
   check(await draft.inputValue()==='我的座位在哪里？'&&(await writes()).length===2,'native fallback failed');
   check(!errors.length,errors.join(';'));
   console.log('PASS station',elapsed,'interaction and fallback',Math.round(performance.now()-start),'ms');
 }else if(process.argv.includes('--save')){
   await page.locator('.dream-cover__enter').click();
   await page.locator('.dream-scene-card > summary').click();
   await page.getByRole('button',{name:'保存进度'}).click();
   await page.getByText(/进度已保存/).waitFor();
   await page.getByRole('button',{name:/拿钥匙/}).click();
   await page.getByText('钥匙 · 有').waitFor();
   const actions=await page.evaluate(()=>window.calls.filter(c=>c.cmd==='dream_scene_action').map(c=>c.args));
   check(actions.length===2 && !actions[0].fork && actions[0].body.choice.id==='save' && actions[0].body.dream_id==='manor' &&
      actions[0].body.choice.turn===1 && actions[0].body.choice.token && actions[1].body.choice.id==='var_take','save consumed action');
   await page.reload();
   await page.locator('.dream-entry__button').click();
   await page.evaluate(()=>window.locked=true);
   const replay=async()=>{
     await page.locator('.dream-open-book').click();
     await page.getByText('旧庄园',{exact:true}).click();
     await page.getByText('钥匙还在桌上。').first().waitFor();
   };
   await replay();
   await page.getByText('缺少旧世界素材').waitFor();
   check(!await page.getByText('从这里另开一场梦').count(),'read-only offered a fork');
   await page.keyboard.press('Escape');
   await page.evaluate(()=>window.locked=false);
   await replay();
   await page.getByLabel('选择存档').selectOption({label:'第 1 轮 · 手动存档 2'});
   await page.getByText('从这里另开一场梦').click();
   await page.getByRole('button',{name:'另开一场',exact:true}).click();
   await page.waitForFunction(()=>window.calls.some(c=>c.cmd==='dream_scene_action'&&c.args.fork));
   const body=await page.evaluate(()=>window.calls.find(c=>c.cmd==='dream_scene_action'&&c.args.fork).args.body);
   check(body.fork.dream_id==='old1' && body.fork.turn===1 && body.fork.slot===2 && body.char_id==='fixture-character','wrong slot');
   check(!await page.evaluate(()=>window.calls.some(c=>c.cmd==='dream_chat')),'unexpected chat');
   check(!errors.length,errors.join(';'));
   console.log('PASS save');
 }else if(process.argv.includes('--transforms')){
   await page.getByLabel('梦境设置',{exact:true}).click();
   await page.locator('.dream-prefs__tab').filter({hasText:'世界'}).click();
   const card={name:'Actor',first_mes:'月台有灯',extensions:{regex_scripts:[
     {findRegex:'/^Alex/g',replaceString:'A!'}, {findRegex:'(a+)+',replaceString:'BLOCKED'},
     {findRegex:'A',replaceString:'UNSELECTED'}]}};
   await page.locator('.dream-modal__body input[type=file][multiple]').first().setInputFiles({
     name:'rule.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(card))});
   await page.locator('summary').filter({hasText:'选角与另存世界'}).click();
   await page.getByLabel('世界名',{exact:true}).fill('月台');
   await page.locator('summary').filter({hasText:'文本转换'}).click();
   const rule=n=>page.getByRole('checkbox',{name:'rule.json · extensions.regex_scripts.'+n});
   check(await rule(1).isDisabled(),'unsupported nested pattern');
   await rule(0).check();
   await page.getByLabel('本地试填消息').fill('{{char}} PRIVATE_SAMPLE');
   await page.getByText('助手展示 · A! PRIVATE_SAMPLE',{exact:true}).waitFor();
   await page.getByText('发给模型 · Alex PRIVATE_SAMPLE',{exact:true}).waitFor();
   await rule(2).check(); await rule(2).uncheck();
   const published=()=>page.evaluate(()=>window.calls.filter(c=>c.cmd==='dream_cast_world'&&c.args?.body).map(c=>c.args.body));
   check((await published()).length===0,'local preview made a request');
   await page.getByText('发送选中项并预览',{exact:true}).click();
   await page.getByText('确认另存',{exact:true}).click();
   await page.getByText('已保存，可在单人梦境封面选择',{exact:true}).waitFor();
   const calls=await published(), rules=calls[1].plan.transforms;
   check(rules.length===1&&rules[0].pattern==='^Alex'&&rules[0].stage==='display','rule selection');
   check(!/BLOCKED|UNSELECTED|PRIVATE_SAMPLE/.test(JSON.stringify(calls)),'sent unselected text');
   console.log('PASS transforms');
 }else if(process.argv.includes('--lore')){
   await page.getByLabel('梦境设置',{exact:true}).click();
   await page.locator('.dream-prefs__tab').filter({hasText:'世界'}).click();
   const book={entries:[{content:'月台有灯',keys:['钟声']},{content:'钟声响起',keys:['月台']},
     {content:'DISABLED_PRIVATE',keys:['钟声'],enabled:false}]};
   await page.locator('.dream-modal__body input[type=file][multiple]').first().setInputFiles({
     name:'bell.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(book))});
   await page.locator('summary').filter({hasText:'选角与另存世界'}).click();
   await page.getByLabel('世界名',{exact:true}).fill('夜班车');
   await page.getByLabel('启用世界书增强').check();
   await page.getByLabel('本地试填正文或关键词').fill('钟声 PRIVATE_SAMPLE');
   await page.getByText('动态条数 2/32').waitFor();
   const published=()=>page.evaluate(()=>window.calls.filter(c=>c.cmd==='dream_cast_world'&&c.args?.body).map(c=>c.args.body));
   check((await published()).length===0,'local preview made a request');
   await page.getByText('发送选中项并预览',{exact:true}).click();
   await page.getByText('确认另存',{exact:true}).click();
   await page.getByText('已保存，可在单人梦境封面选择',{exact:true}).waitFor();
   const calls=await published();
   check(calls.length===2&&calls[1].confirm==='review'&&calls[1].plan.lore.depth===2,'world save');
   check(!/DISABLED_PRIVATE|PRIVATE_SAMPLE/.test(JSON.stringify(calls)),'sent unselected text');
   console.log('PASS lore');
 }else if(process.argv.includes('--cast')){
   const world=page.getByLabel('选角与另存世界'), performance=page.getByLabel('出演方式');
   await world.selectOption('manor');
   await performance.selectOption('role',{timeout:2000});
   await page.getByText(/熟人.*保留现实记忆/).waitFor();
   await performance.selectOption('npc');
   await page.getByText(/庄园守夜人/).waitFor();
   await page.getByText(/陌生人.*不读取现实记忆/).waitFor();
   await page.getByText(/不知梦.*醒后不回忆/).waitFor();
   await page.getByText(/可用互动.*选项.*状态/).waitFor();
   await page.getByLabel('轻声细语').check();
   await page.getByRole('button',{name:'保存选角'}).click();
   await world.selectOption('cabin');
   check(!await performance.count(),'legacy version exposed performance controls');
   await world.selectOption('manor');
   check(await performance.inputValue()==='npc' && await page.getByLabel('轻声细语').isChecked(),'choice not restored');
   const switchTo=async id=>page.evaluate(async id=>{
     const {setActiveCharacterInfo}=await import('/src/shared/activeCharacter.ts');
     setActiveCharacterInfo({id,name:id,avatarRevision:0});
   },id);
   await switchTo('visitor');
   await page.waitForFunction(()=>document.querySelector('.dream-cover select:nth-of-type(1)[aria-label="选角与另存世界"]')?.value==='');
   await world.selectOption('manor');
   check(!await performance.inputValue() && !await page.getByLabel('轻声细语').isChecked(),'character leak');
   await switchTo('fixture-character');
   await world.selectOption('manor');
   await page.screenshot({path:'.tmp/cast.png'});
   await page.locator('.dream-cover__enter').click();
   await page.waitForFunction(()=>window.calls.some(c=>c.cmd==='dream_enter'));
   const {cast}=await page.evaluate(()=>window.calls.find(c=>c.cmd==='dream_enter').args);
   check(Object.keys(cast).sort().join(',')==='opening,performance,traits,world','unexpected cast fields');
   check(cast.world==='manor' && cast.performance==='npc' && cast.opening==='door' && cast.traits.join()==='quiet','wrong cast');
   check(!errors.length,errors.join(';'));
   console.log('PASS cast');
 }else{
 await page.locator('.dream-cover select').first().selectOption('scenario');
 await page.locator('.dream-cover select').nth(1).selectOption('rain');
 if(process.argv.includes('--rpg')){
   const mode=page.locator('.dream-cover select').first(), story=page.locator('.dream-cover select').nth(1);
   await mode.selectOption('rpg');
   if(process.argv.includes('--party')){
     await story.selectOption('rain');
     await page.getByText('此规则包暂不支持',{exact:false}).waitFor({timeout:4000});
     check(await page.locator('.dream-cover__enter').isDisabled(),'unsupported rule version');
   }
   await story.selectOption('snow',{timeout:3000});
   await page.evaluate(()=>window.deleted=true);
   await mode.selectOption('scenario');
   await page.waitForFunction(()=>document.querySelectorAll('.dream-cover select')[1]?.options.length===2);
   check(await page.locator('.dream-cover__enter').isDisabled() && !await story.inputValue(),'deleted story fallback');
   await page.evaluate(()=>window.deleted=false);
   await mode.selectOption('rpg');
   if(process.argv.includes('--improv')){
     const button=name=>page.getByRole('button',{name,exact:true});
     const open=button('即兴开团'), back=button('返回已有剧本'), generate=button('生成草案');
     await page.evaluate(()=>window.legacy=true);
     await open.click();
     await page.getByText('即兴开团暂不可用',{exact:false}).waitFor();
     check(!await generate.count(),'unsupported generation');
     await back.click();
     await page.evaluate(()=>window.legacy=false);
     await open.click();
     await page.getByLabel('题材').fill('invalid');
     await generate.click();
     await page.getByText('草案未通过校验',{exact:false}).waitFor();
     await back.click();
     check(await story.inputValue()==='snow','lost existing story');
     await open.click();
     await page.getByLabel('题材').fill('雪山悬案');
     await page.getByLabel('难度').selectOption('hard');
     await page.getByLabel('时长（分钟）').selectOption('90');
     await page.getByLabel('禁用元素',{exact:false}).fill('超自然，魔法');
     await generate.click();
     await page.getByText('营地空无一人').waitFor();
     check(!await page.getByText('隐藏答案').count()&&!await page.locator('.dream-cover__enter').count(),'unsafe draft');
     await button('取消草案').click();
     await generate.click();
     await button('确认并保存').click();
     await page.locator('[data-party-rules=d20]').waitFor();
     check(await page.evaluate(()=>window.discarded&&window.saved&&!window.entered),'premature entry');
     await back.click();
     await open.click();
     await button('雪线之外').click();
     await page.locator('[data-party-rules=d20]').waitFor();
     await page.locator('[data-party-confirm]').check();
   }
   if(process.argv.includes('--party')){
     const rules=await page.locator('[data-party-rules=d100]').innerText();
     check(['D100 调查','低值成功','先手','2 HP'].every(s=>rules.includes(s)),'missing rule summary');
     const confirm=page.locator('[data-party-confirm]');
     const enter=page.locator('.dream-cover__enter');
     const player=page.locator('[data-party-card=player]');
     await player.locator('[name=job]').fill('气象员');
     await player.locator('[name=background]').fill('独自登过山顶');
     await confirm.check();
     const skill=player.locator('[name=observe]');
     const original=await skill.inputValue();
     await skill.selectOption('5');
     check(await enter.isDisabled() && !await confirm.isChecked(),'invalid or unconfirmed party');
     await skill.selectOption(original);
     await confirm.check();
   }
   await page.locator('.dream-cover__enter').click();
   if(process.argv.includes('--party')){
     const roster=page.locator('[data-party-roster]');
     await roster.locator('summary').click();
     const text=await roster.innerText();
     check(text.includes('D100 调查')&&text.includes('低值成功')&&text.includes('2 HP'),'missing active rules');
     check(text.includes('气象员')&&!text.includes('独自登过山顶'),'party projection');
   }
   if(process.argv.includes('--table')){
     const table=page.locator('.dream-rpg'),shared=table.locator('.dream-rpg__public');
     const draft=table.getByPlaceholder('提交回合'),lane=table.locator('select').first();
     const recipient=table.locator('.dream-rpg__recipient');
     const button=name=>table.getByRole('button',{name,exact:true});
     const writes=()=>page.evaluate(()=>window.calls.filter(c=>['dream_rpg_turn','dream_rpg_correction'].includes(c.cmd)).length);
     const submit=async text=>{await draft.fill(text);await draft.press('Enter');};
     await shared.getByText('风雪封山',{exact:true}).waitFor();
     check(!/私聊暗号|登记簿|暗房底片/.test(await shared.innerText()),'private data in public preview');
     await lane.selectOption('kp');
     check((await recipient.innerText()).includes('主持人私聊'),'wrong recipient');
     await submit('调查暗房');
     await button('跳过动画').click();
     await shared.getByText(/检定失败 87/).first().waitFor();
     check(await writes()===1,'skip rerolled');
     await draft.fill('只给主持人');
     await button('修正').click();
     check(!await draft.inputValue()&&(await recipient.innerText()).includes('公开修正'),'correction exposed draft');
     await submit('改用绳索');
     await shared.getByText('修正确认',{exact:true}).waitFor();
     check(await draft.inputValue()==='只给主持人','correction lost private draft');
     await page.setViewportSize({width:390,height:760});
     await button('桌面工具').click();
     await table.locator('[data-rpg-map] summary').click();
     await table.getByText('追查求救信号 2/3',{exact:false}).waitFor();
     check(await button('分享这条线索').first().isDisabled(),'shared while separated');
     await button('前往 lodge').click();
     await table.getByText('lodge · 已会合').waitFor();
     await button('分享这条线索').first().click();
     await table.getByText('暗房底片',{exact:true}).waitFor({state:'detached'});
     await button('同行者 · 同场目击').click();
     check((await table.locator('[data-witnessed]').innerText()).trim()==='暗房底片','wrong witness scope');
     await page.setViewportSize({width:1280,height:900});
     await lane.selectOption('character');
     check(!await draft.inputValue()&&(await recipient.innerText()).includes('同行者'),'private draft in companion lane');
     check(!/私聊暗号|登记簿|隐藏证物/.test(await table.innerText()),'private preview on companion tab');
     await draft.fill('抵挡袭击');
     await lane.selectOption('kp');
     check(await draft.inputValue()==='只给主持人','lost KP draft');
     await lane.selectOption('character');
     check(await draft.inputValue()==='抵挡袭击','lost companion draft');
     await page.evaluate(()=>window.conflict=true);
     await draft.press('Enter');
     await shared.getByText('暴风雪加剧',{exact:true}).waitFor();
     await button('确认重发').click();
     await shared.getByText(/战斗结束/).first().waitFor();
     check(await writes()===6,'unexpected table submissions');
     await more(); await more();
     await shared.getByText(/战斗结束/).first().waitFor();
     check(await writes()===6&&await page.evaluate(()=>window.calls.filter(c=>c.cmd==='dream_enter').length===1),'restoring the table repeated a turn');
     check(!errors.length,errors.join(';'));
     console.log('PASS table: private drafts, check, correction, share, revision conflict, combat and session restore');
   }else{
   const input=page.locator('.dream-rpg input');
   await input.fill('敲门');await input.press('Enter');
   await page.getByText('门开了',{exact:true}).waitFor();
   if(process.argv.includes('--party')){
     await page.locator('[data-party-roster] article').first().getByText(/HP 9 · SAN .*擦伤/).waitFor({timeout:4000});
   }
   const calls=await page.evaluate(()=>window.calls);
   if(process.argv.includes('--party')){
     const req=calls.find(c=>c.cmd==='dream_scene_action').args.body;
     check(req.script_id==='snow'&&req.rpg_party.version===1&&req.rpg_party.player.job==='气象员','wrong party');
   }else if(process.argv.includes('--improv')){
     const body=calls.find(c=>c.cmd==='dream_scene_action'&&c.args.body.rpg_party).args.body;
     check(body.script_id==='improv_'+'b'.repeat(32)&&!body.improv,'wrong saved module');
     for(const card of [body.rpg_party.player,body.rpg_party.character]){
       check(Object.values({...card.attributes,...card.skills}).reduce((a,b)=>a+b,0)===9,'wrong improv budget');
     }
   }else check(calls.find(c=>c.cmd==='dream_enter').args.scriptId==='snow','wrong script');
   const turns=calls.filter(c=>c.cmd==='dream_rpg_turn');
   check(turns[0].args.body.expected_scene_revision===3 && turns[0].args.body.dream_id==='snow1','session mismatch');
   check(new Set(turns.map(c=>c.args.body.request_id)).size===1,'duplicate roll');
   await page.evaluate(()=>window.conflict=true);
   await input.fill('调查');await input.press('Enter');
   await page.getByText(/场景已变化/).first().waitFor();
   check(await input.inputValue()==='调查','lost draft');
   await input.press('Enter');
   await page.waitForFunction(()=>window.calls.some(c=>c.cmd==='dream_rpg_turn'&&c.args.body.expected_scene_revision===5));
   for(const [code,label] of [['RPG_KP_TIMEOUT','主持人未及时回应'],['RPG_KP_OUTPUT_INVALID','主持人的裁决格式有误'],['RPG_INVALID_SCENE_REFERENCE','场景不允许这次行动']]){
     await page.evaluate(error=>window.failure=error,code);
     await input.fill('查看照片');await input.press('Enter');
     await page.getByText(label,{exact:false}).waitFor({timeout:3000});
     check(await input.inputValue()==='查看照片' && await input.isEditable(),'failed action lost');
   }
   check(await page.evaluate(()=>window.calls.filter(c=>c.cmd==='dream_rpg_turn'&&c.args.body.message==='查看照片').length)===3,'automatic retry');
   check(!errors.length,errors.join(';'));
   if(process.argv.includes('--views')){
     await page.evaluate(()=>window.failure=null);
     const views=page.locator('[data-rpg-views]');
     const button=name=>views.getByRole('button',{name,exact:true});
     check(await button('分享这条线索').first().isDisabled(),'remote share');
     await button('同行者 · 同场目击').click();
     check(!/地下室照片|阁楼证明/.test(await views.innerText()),'leaked private facts');
     await button('我的调查').click();
     await button('前往 attic').click();
     await views.getByText('attic · 已会合').waitFor();
     await button('分享这条线索').first().click();
     await views.getByText('地下室照片').waitFor({state:'detached'});
     await button('同行者 · 同场目击').click();
     check((await views.locator('[data-witnessed]').innerText()).trim()==='地下室照片','shared more than selected');
     const auto=button('让同行者行动一次');
     await auto.click();
     await page.waitForFunction(()=>!!window.late);
     await button('中断并等待').click();
     await views.getByText('同行者正在等待').waitFor();
     await page.evaluate(()=>window.late());
     check(await input.inputValue()==='查看照片','lost manual draft');
     await auto.click();
     await views.getByText('剩余次数 1').waitFor();
     await auto.click();
     await views.getByText('剩余次数 0').waitFor();
     check(await auto.isDisabled()&&await input.isEditable(),'manual play blocked at cap');
     await input.press('Enter');
     await views.getByText('剩余次数 2').waitFor();
     check(await page.evaluate(()=>window.calls.filter(c=>c.args?.body?.action==='auto').length)===3,'unexpected automatic turns');
     check(!/阁楼证明|行动未确认/.test(await page.locator('.dream-rpg').innerText()),'late or private action rendered');
   }
   check(!errors.length,errors.join(';'));
   if(process.argv.includes('--map')){
     const turns=()=>page.evaluate(()=>window.calls.filter(c=>c.cmd==='dream_rpg_turn').length);
     const before=await turns();
     const map=page.locator('[data-rpg-map]');
     const action=name=>map.getByRole('button',{name,exact:true});
     check(!await map.count(),'inventory visible on companion tab');
     await page.getByRole('button',{name:'我的调查',exact:true}).click();
     await map.locator('summary').click();
     await map.getByText('寻找出口 1/2',{exact:false}).waitFor();
     check(await turns()===before,'browsing caused a turn');
     check(await action('前往 basement · 已上锁').isDisabled(),'missing gate');
     await action('收下 铜钥匙').click();
     await action('交给同行者 铜钥匙').waitFor();
     check(await action('前往 basement').isDisabled(),'no supplies gate');
     await action('食用（补给 +3） 口粮').click();
     await map.getByText('补给 3',{exact:true}).waitFor();
     check(await action('前往 basement').isEnabled(),'route still blocked');
     await action('交给同行者 铜钥匙').click();
     await action('收下 铜钥匙').waitFor();
     check(await action('前往 basement · 已上锁').isDisabled()&&!await action('交给同行者 铜钥匙').count(),'key duplicated');
     await action('拾取 外套').click();
     await action('装备 外套').click();
     await action('卸下 外套').click();
     await action('装备 外套').waitFor();
     check(await turns()===before+6,'unexpected item turns');
   }
   console.log('PASS RPG');
   }
 } else {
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
 await more(); await page.locator('.dream-actions button').first().click();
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
 await more(); await page.locator('.dream-actions button').first().click();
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
 }
 }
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
