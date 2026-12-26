import type { StoryPace } from './dreamGallery';
import { invokeGated } from './authGate';
import type { DreamEnterResponse, DreamChatResponse } from './dream-types';

export type SceneChoice = { id: string; action: 'fill' | 'send' | 'state'; label: string; text: string };
export type SceneCard = { version: 1; dream_id?: string; turn: number; token?: string; can_save?: boolean;
  presentation?: 'journal-v1' | 'station-v1'; unsupportedTemplate?: true; ignoredMvu?: true;
  draft_adapter?: { version: 1; rows: { label: string; value: string }[] };
  chapter: string; time: string; location: string;
  status: { label: string; value: string }[]; choices: SceneChoice[] };
export type SceneAction = { dream_id: string; choice: { turn: number; token: string; id: string } };

const text = (v: unknown) => typeof v === 'string' && v.length <= 128 && !/[<>]/.test(v);
export function adapterRows(card: SceneCard) {
  const adapter = card.draft_adapter;
  if (!adapter || adapter.version !== 1 || Object.keys(adapter).sort().join() !== 'rows,version' ||
    !Array.isArray(adapter.rows) || !adapter.rows.length || adapter.rows.length > 7 ||
    adapter.rows.some(r => !r || Object.keys(r).sort().join() !== 'label,value' || !text(r.label) ||
      !text(r.value) || !card.status.some(s => s.label === r.label && s.value === r.value))) return;
  return adapter.rows.map(({label,value}) => ({label,value}));
}

export function sceneCard(raw: unknown, session?: string): SceneCard | undefined {
  const c = raw as SceneCard;
  if (!c || c.version !== 1 || !Number.isSafeInteger(c.turn) || c.turn < 0 ||
    ![c.chapter,c.time,c.location].every(text) || !Array.isArray(c.status) || c.status.length > 8 ||
    c.status.some(s => !s || !text(s.label) || !text(s.value))) return;
  const view: SceneCard = {version:1, turn:c.turn, chapter:c.chapter, location:c.location, time:c.time,
    status:c.status.map(({label,value}) => ({label,value})), choices:[]};
  const canSave = c.can_save === true && c.turn > 0;
  if (!session || (!c.choices?.length && !canSave)) return view;
  if (c.dream_id !== session || typeof c.token !== 'string' || !/^\d{1,12}\.[a-f0-9]{64}$/.test(c.token)
    || !Array.isArray(c.choices) || c.choices.length > 8 ||
    c.choices.some(i => !i || ![i.id,i.label,i.text].every(text) || !['fill','send','state'].includes(i.action))) return;
  if (c.choices.length) {
    const rows = adapterRows(c);
    if (rows) view.draft_adapter = {version:1, rows};
    if (c.presentation === 'journal-v1' || c.presentation === 'station-v1') view.presentation = c.presentation;
    else if (c.presentation !== undefined) view.unsupportedTemplate = true;
    if ('mvu' in c) view.ignoredMvu = true;
  }
  return {...view, ...(canSave ? {can_save:true} : {}), dream_id:session, token:c.token, choices:c.choices.map(({id,label,text,action})=>({id,label,text,action}))};
}
export const forkDream = (dream_id:string, char_id:string, turn:number, slot?:number, graphVersion?:1) =>
  invokeGated<DreamEnterResponse>('dream_scene_action',{fork:true, body:{char_id,...(graphVersion === 1 ? {scenario_graph_version:1} : {}),fork:{dream_id,turn,...(slot === undefined ? {} : {slot})}}});
export const changeStoryPace = (dream_id:string, pace:StoryPace) =>
  invokeGated<{dream_id:string;pace:StoryPace}>('dream_scene_action',{fork:false,body:{dream_id,pace}});
export const chooseScene = (body:SceneAction) =>
  invokeGated<DreamChatResponse>('dream_scene_action',{fork:false,body});
