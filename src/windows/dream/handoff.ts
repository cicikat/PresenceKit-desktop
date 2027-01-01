import { parseIncremental } from '../../shared/api/incrementalNarrativeParser';
import type { DreamMessage, DreamState } from '../../shared/api/dream-types';

type Line = { opening?:boolean; msg_id?:string; role: 'user'|'assistant'; content: string };
export interface Handoff { version:1; revision:number; messages:Line[] }

export function snapshot(state:DreamState|null):Handoff|undefined {
  const raw = state?.handoff as Handoff|undefined;
  if (!state?.dream_id || !['sandbox','scenario','mirror'].includes(state.dream_mode ?? state.mode ?? '') ||
    state.status !== 'DREAM_ACTIVE' || raw?.version!==1 || !Number.isSafeInteger(raw.revision) || raw.revision<0 ||
    !Array.isArray(raw.messages) || raw.messages.length>12 || (raw.messages.length%2 && raw.messages[0]?.opening !== true)) return;
  let remaining = 6000;
  for (const [i,row] of raw.messages.entries()) {
    if (row?.role !== ((i+raw.messages.length)%2 ? 'assistant':'user') || typeof row.content !== 'string' ||
        row.content.length>12000 || (remaining-=Array.from(row.content).length)<0) return;
  }
  return raw;
}

// Keep the local, richer segments and bookmark IDs for matching turns. A
// bounded server tail can start mid-history after several mobile turns.
export function mergeTail(local:DreamMessage[], remote:Handoff) {
  const visible = local.filter(m=>m.role!=='system');
  let rows = remote.messages;
  const opening = rows[0];
  // A local first turn can finish before the opening poll arrives.
  if (opening?.opening && visible[0]?.role === 'user') {
    local = [{id:opening.msg_id ?? 'opening-'+remote.revision,role:'her',text:opening.content,
      segments:parseIncremental(opening.content)}, ...local];
    rows = rows.slice(1);
  }
  let overlap = Math.min(visible.length,rows.length);
  while (overlap && !rows.slice(0,overlap).every(({role,content},i)=>{
    const item=visible[visible.length-overlap+i];
    return item.role===(role==='assistant'?'her':'user') && (item.text===content ||
      (i<2 && item.text.endsWith(content)));
  })) overlap--;
  if (overlap===rows.length) return local;
  const incoming = rows.slice(overlap).map(({role,content,msg_id},i):DreamMessage=>({
    id:msg_id ?? 'handoff-'+remote.revision+'-'+(i+overlap),role:role==='assistant'?'her':'user',text:content,
    ...(role==='assistant' ? {segments:parseIncremental(content)} : {}),
  }));
  return [...local,...incoming].slice(-120);
}
