import { expect,it,vi } from 'vitest';
import { sceneHost,dependencies } from './sceneHost';
import type { SceneCard } from '../../shared/api/sceneCard';
import { inspectResources } from './resourceInspector';
import { compileTemplate } from './components/SceneTemplate';
import { fragments } from './castPlan';

const token='1800000000.'+'a'.repeat(64);
const card:SceneCard={version:1,chapter:'A',location:'',time:'',turn:1,dream_id:'station',token,
  choices:[{id:'ask',action:'fill',text:'Question',label:'Ask'}],status:[]};
const action={dream_id:'station',choice:{token,turn:1,id:'ask'}};

it('projects only visible dialogue and rejects unbound, repeated or expired capability requests',()=>{
  const host=sceneHost(card,'station',[{role:'system',text:'secret'},{role:'her',text:'hello'}],()=>1);
  expect(host.view()).toEqual([{role:'her',text:'hello'}]);
  for(const delta of [{id:'request'},{turn:2},{token:'x'.repeat(500)},{extra:1}])
    expect(host.select({...action,choice:{...action.choice,...delta}})).toBeUndefined();
  expect(host.select(action)?.text).toBe('Question');
  expect(host.select(action)).toBeUndefined();
  host.revoke();
  expect(host.view()).toEqual([]);
  expect(sceneHost(card,'other',[],()=>1).select(action)).toBeUndefined();
  expect(sceneHost(card,'station',[],()=>1800000000000).select(action)).toBeUndefined();
});
it('identifies native alternatives without running or uploading the input',async()=>{
  const net=vi.spyOn(globalThis,'fetch');
  try{
    const [report]=await inspectResources([new File([JSON.stringify(stationExample)],'station-example.json')]);
    expect(dependencies(report)).toEqual(expect.arrayContaining(['menu','status']));
    expect(fragments([report]).filter(r=>r.kind==='opening' && r.enabled)).toHaveLength(2);
    expect(net).not.toHaveBeenCalled();
  }finally{net.mockRestore();}
});

it('allows only fixed scene bindings and styles, flags external MVU instructions',async()=>{
  expect(compileTemplate('<strong style="font-weight:600">{{chapter}}</strong>',card)).toHaveLength(1);
  for (const source of ['<div>{{token}}</div>', '<span>{{time}}</span><script></script>',
    '<span onclick="request()">{{location}}</span>', '<div style="background:url(remote)">{{status}}</div>'])
    expect(compileTemplate(source,card)).toBeUndefined();
  const [report] = await inspectResources([new File([JSON.stringify({name:'sample',description:'_.insert(42)'})],'mvu.json')]);
  expect(dependencies(report)).toContain('mvu');
});

const stationExample = {
  spec:'chara_card_v2', spec_version:'2.0',
  data:{name:'旅客',scenario:'雨夜车站，{{char}}和{{user}}一起等车。',first_mes:'广播响起，最后一班车即将到站。',
    alternate_greetings:['检票口还亮着一盏小灯。'],
    character_book:{entries:[{constant:true,content:'<menu>选择开场</menu><status>随身物品</status>'}]}}
};
