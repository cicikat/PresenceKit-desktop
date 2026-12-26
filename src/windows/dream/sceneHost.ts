import type { SceneAction, SceneCard, SceneChoice } from '../../shared/api/sceneCard';
import type { ResourceReport } from './resourceInspector';

const actions = { ask: 'fill', go: 'send', mark: 'state' } as const;
type Visible = { role: string; text: string };
export function sceneHost(card: SceneCard, current: string, messages: Visible[], now = Date.now) {
  const choices = card.choices.map(c => ({...c}));
  const expires = Number(card.token?.split('.')[0]) * 1000;
  const used = new Set<string>();
  let revoked = false;
  const active = () => !!current && current === card.dream_id && !revoked &&
    !!card.token && /^\d{1,12}\.[a-f0-9]{64}$/.test(card.token) && expires > now();
  const visible = messages.filter(m => m.role === 'user' || m.role === 'her').slice(-2)
    .map(m => ({ role:m.role, text:m.text.slice(0,512) }));
  return {
    revoke() { revoked = true; },
    view() { return active() ? visible.map(m=>({...m})) : []; },
    select(request: SceneAction): SceneChoice | undefined {
      const c = request?.choice;
      if (!active() || !c || Object.keys(request).sort().join() !== 'choice,dream_id' ||
          Object.keys(c).sort().join() !== 'id,token,turn' ||
          request.dream_id !== current || c.token !== card.token || c.turn !== card.turn ||
          typeof c.id !== 'string' || used.has(c.id)) return;
      const item = choices.find(row=>row.id === c.id);
      const expected = /^var_[a-zA-Z0-9_-]{1,64}$/.test(c.id) && item?.text === '' ? 'state' :
        Object.prototype.hasOwnProperty.call(actions,c.id) ? actions[c.id as keyof typeof actions] : undefined;
      if (!item || !expected || expected !== item.action ||
          typeof item.text !== 'string' || item.text.length > 128 || /[<>]/.test(item.text)) return;
      used.add(c.id);
      if (item.action !== 'fill') revoked = true;
      return {...item};
    },
  };
}

export function dependencies(report: ResourceReport) {
  const rows = report.entries.filter(r => r.enabled);
  const features = new Set(rows.flatMap(r => r.features));
  const tags = rows.flatMap(r => r.tags.map(t => t.toLowerCase()));
  if (tags.includes('menu') || rows.some(r=>r.kind === 'opening')) features.add('menu');
  if (rows.some(r => /\bmvu\b|<UpdateVariable\b|_\.(?:set|add|insert|delete)\s*\(/i.test(r.text + ' ' + r.path))) features.add('mvu');
  if (tags.includes('status')) features.add('status');
  if (report.kind === 'script') features.add('standalone');
  return [...features];
}

export const stationExample = {
  spec:'chara_card_v2', spec_version:'2.0',
  data:{name:'旅客',scenario:'雨夜车站，{{char}}和{{user}}一起等车。',first_mes:'广播响起，最后一班车即将到站。',
    alternate_greetings:['检票口还亮着一盏小灯。'],
    character_book:{entries:[{constant:true,content:'<menu>选择开场</menu><status>随身物品</status>'}]}}
};
