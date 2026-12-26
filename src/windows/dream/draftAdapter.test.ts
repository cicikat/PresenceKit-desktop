import { afterEach, expect, it, vi } from 'vitest';
import { sceneCard } from '../../shared/api/sceneCard';
import { createDraftAdapter } from './draftAdapter';

const rows = [{label:'Ticket',value:'1'}];
const raw = {version:1, chapter:'Station', location:'Hall', time:'', turn:3, dream_id:'a',
  token:'9999999999.'+'f'.repeat(64), status:[...rows,{label:'Other',value:'2'}],
  choices:[{id:'ask',action:'fill',text:'secret',label:'Ask'}], draft_adapter:{version:1,rows}};
const card = sceneCard(raw,'a')!;
const fill = {action:'fill',text:'Ticket · 1'};
let worker: TestWorker;
class TestWorker {
  constructor() { worker = this; }
  postMessage = vi.fn();
  terminate = vi.fn();
  onmessage!: (event:{data:unknown})=>void;
}
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('strips adapters on replay or invalid projections while keeping native actions',()=>{
  expect(sceneCard(raw)?.draft_adapter).toBeUndefined();
  expect(card.draft_adapter).toEqual({version:1,rows});
  for (const bad of [[], [...Array(8).fill(rows[0])], [{...rows[0],hidden:true}], [{label:'Missing',value:'x'}]]) {
    const view = sceneCard({...raw,draft_adapter:{version:1,rows:bad}},'a');
    expect(view?.draft_adapter).toBeUndefined();
    expect(view?.choices).toHaveLength(1);
  }
});

it('sends only explicit rows and accepts a single exact draft',async()=>{
  vi.stubGlobal('Worker', TestWorker);
  const adapter = createDraftAdapter(card,'a');
  const result = adapter.run(card,'a');
  expect(worker.postMessage.mock.calls).toEqual([[rows]]);
  worker.onmessage({data:fill});
  expect(await result).toEqual({text:fill.text});
  expect(worker.terminate).toHaveBeenCalledOnce();
  expect(await adapter.run(card,'a')).toEqual({reason:'revoked'});
});

it('denies untrusted requests, extra fields, changed text and stale scopes',async()=>{
  vi.stubGlobal('Worker', TestWorker);
  for (const reason of ['file','network','credentials','tools','hidden','crossSession']) {
    const result = createDraftAdapter(card,'a').run(card,'a');
    worker.onmessage({data:{action:reason}});
    expect(await result).toEqual({reason});
  }
  for (const data of [{...fill,other:true},{...fill,text:'different'},{action:'send'},null]) {
    const result = createDraftAdapter(card,'a').run(card,'a');
    worker.onmessage({data});
    expect(await result).toEqual({reason:'invalid'});
  }
  expect(await createDraftAdapter(card,'a').run(card,'b')).toEqual({reason:'crossSession'});
  expect(await createDraftAdapter(card,'a').run({...card,turn:4},'a')).toEqual({reason:'expired'});
  const current = {...card};
  const result = createDraftAdapter(card,'a').run(current,'a');
  current.token = 'stale';
  worker.onmessage({data:fill});
  expect(await result).toEqual({reason:'expired'});
});

it('terminates revoked or stalled instances and never falls back to host execution',async()=>{
  vi.useFakeTimers();
  vi.stubGlobal('Worker', TestWorker);
  const adapter = createDraftAdapter(card,'a');
  const result = adapter.run(card,'a');
  adapter.revoke();
  worker.onmessage({data:fill});
  expect(await result).toEqual({reason:'revoked'});
  expect(worker.terminate).toHaveBeenCalledOnce();
  const stalled = createDraftAdapter(card,'a').run(card,'a');
  vi.advanceTimersByTime(1500);
  expect(await stalled).toEqual({reason:'timeout'});
  expect(worker.terminate).toHaveBeenCalledOnce();
  vi.stubGlobal('Worker', undefined);
  expect(await createDraftAdapter(card,'a').run(card,'a')).toEqual({reason:'unavailable'});
});
