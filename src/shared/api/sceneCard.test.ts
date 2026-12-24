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
