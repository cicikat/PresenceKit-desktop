import { it,expect } from 'vitest';
import { sceneCard } from './sceneCard';
import { normalizeDreamArchiveDetail } from './dream-replay';

const card = {version:1,dream_id:'station',turn:2,token:'1234567890.'+'a'.repeat(64),chapter:'Station',
  time:'Night',location:'Hall',status:[{label:'Bag',value:'Ticket'}],choices:[{id:'go',label:'Go',action:'send',text:'Walk'}]};

it('rejects mismatched sessions, malformed choices and executable labels',()=>{
  expect(sceneCard(card,'station')?.choices[0].text).toBe('Walk');
  expect(sceneCard(card,'future')).toBeUndefined();
  expect(sceneCard({...card,chapter:'<script>'},'station')).toBeUndefined();
  expect(sceneCard({...card,choices:[{...card.choices[0],action:'run'}]},'station')).toBeUndefined();
});
it('preserves explicit checkpoints and strips interactive authority on replay',()=>{
  const raw={dream_id:'station',char_id:'traveller',metadata:{dream_id:'station',char_id:'traveller'},
    messages:[{role:'assistant',content:'Hello',scene_view:card}],branchable_turns:[1,false,-4,'2']};
  const replay=normalizeDreamArchiveDetail(raw)!;
  expect(replay.branchable_turns).toEqual([1]);
  expect(replay.messages[0].scene_view?.choices).toEqual([]);
  expect(replay.messages[0].scene_view?.token).toBeUndefined();
  expect(normalizeDreamArchiveDetail({...raw,partial_read:true})?.branchable_turns).toBeUndefined();
});

it('keeps save authority only on a live post-turn card even without choices',()=>{
  const live = {...card, can_save:true, choices:[]};
  expect(sceneCard(live,'station')?.can_save).toBe(true);
  expect(sceneCard(live,'other')).toBeUndefined();
  expect(sceneCard(live)?.can_save).toBeUndefined();
  expect(sceneCard({...live,turn:0},'station')?.can_save).toBeUndefined();
  expect(sceneCard({...live,can_save:'true'},'station')?.can_save).toBeUndefined();
});

it('offers only bounded manual slots from complete, restorable archives',()=>{
  const raw = {dream_id:'station',char_id:'traveller',metadata:{dream_id:'station',char_id:'traveller'},
    branchable_turns:[1],saves:[{turn:1,slot:2,private:'never'},{turn:1,slot:9},{turn:1,slot:'3'},
      {turn:0,slot:1},{turn:1,slot:2},{turn:false,slot:1}]};
  expect(normalizeDreamArchiveDetail(raw)?.saves).toEqual([{turn:1,slot:2}]);
  expect(normalizeDreamArchiveDetail({...raw,partial_read:true})?.saves).toBeUndefined();
  const locked = normalizeDreamArchiveDetail({...raw,readonly_reason:'Missing assets'});
  expect(locked?.readonly_reason).toBe('Missing assets');
  expect(locked?.saves).toBeUndefined();
  expect(locked?.branchable_turns).toBeUndefined();
});
