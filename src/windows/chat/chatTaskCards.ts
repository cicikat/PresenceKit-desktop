import type { ChatMsg } from './chatPanelUtils';
import { normalizeChatArtifacts } from '../../shared/api/chatArtifacts';
import { safeChatPrefix } from './chatReconciliation';

const statuses = ['queued','running','waiting_user','succeeded','failed','cancelled','unknown'] as const;
type Status = typeof statuses[number];
export type ChatTask = {
  task_id:string; request_id:string; turn_id:string; status:Status; revision:number;
  created_at:number; updated_at:number; summary:string;
  reply?: { msg_id:string; turn_id:string; content:string; ts:number; delivered_at?:number|null; artifacts:unknown[] };
};
export type TaskMessage = ChatMsg & { task?: ChatTask };
export const isOpen = (task: ChatTask) => !['succeeded','failed','cancelled'].includes(task.status);

export function readTasks(raw:unknown): ChatTask[] {
  const rows = (raw as {tasks?:unknown})?.tasks;
  if (!Array.isArray(rows)) throw new Error('Missing task projection');
  const cards = new Map<string,ChatTask>();
  for (const row of rows) {
    if (!row || !/^[a-f0-9]{32}$/.test(row.task_id) || !Number.isSafeInteger(row.revision)
        || !statuses.includes(row.status) || !Number.isFinite(row.created_at)
        || !Number.isFinite(row.updated_at) || typeof row.summary !== 'string'
        || typeof row.request_id !== 'string' || !row.request_id || typeof row.turn_id !== 'string') continue;
    const reply = row.reply;
    if (reply && (!/^[a-f0-9]{32}$/.test(reply.msg_id) || !/^[a-f0-9]{32}$/.test(reply.turn_id)
        || !Number.isFinite(reply.ts) || typeof reply.content !== 'string'
        || safeChatPrefix(reply.content) !== reply.content || !Array.isArray(reply.artifacts))) continue;
    if ((cards.get(row.task_id)?.revision ?? 0) < row.revision) cards.set(row.task_id, row);
  }
  return [...cards.values()];
}

export function withTaskCards(messages:ChatMsg[], cards:ChatTask[], offline:boolean): TaskMessage[] {
  if (!cards.length) return messages;
  const visible:TaskMessage[] = [...messages];
  const add = (row:TaskMessage, floor:number) => {
    const later = visible.findIndex((item,i) => i >= floor && item.time > row.time);
    visible.splice(later < 0 ? visible.length : later, 0, row);
  };
  for (const card of cards) {
    const {task_id:id, request_id:req, turn_id:turn, reply} = card;
    const start = visible.findIndex(m => m.role === 'user' && (m.id === req || m.requestId === req || (turn && m.turnId === turn)));
    if (start >= 0) {
      const original = visible[start];
      if (original.delivery === 'unknown' || original.delivery === 'interrupted_unknown')
        visible[start] = {...original,delivery:undefined,retryDraft:undefined};
    }
    const cardId = 'task:' + id;
    if (!visible.some(m => m.id === cardId)) {
      const task = offline && isOpen(card) ? {...card,status:'unknown' as const} : card;
      add({id:cardId,role:'system',text:'',time:card.created_at*1000,task},start+1);
    }
    if (!reply || visible.some(m => m.wsMsgId === reply.msg_id || m.turnId === reply.turn_id)) continue;
    const anchor = visible.findIndex(m => m.id === cardId);
    const closing = visible.reduce((last,m,i) => m.role === 'assistant' && (m.requestId === req || (turn && m.turnId === turn)) ? i : last,-1);
    add({id:'task-reply:'+reply.msg_id,role:'assistant',text:reply.content,time:reply.ts*1000,
      wsMsgId:reply.msg_id,turnId:reply.turn_id,artifacts:normalizeChatArtifacts(reply.artifacts)},Math.max(anchor,closing)+1);
  }
  return visible;
}
