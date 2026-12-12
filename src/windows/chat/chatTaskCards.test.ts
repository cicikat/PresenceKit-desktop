import {describe,it,expect,vi} from 'vitest';
import {readTasks,taskRequestIds,withTaskCards,type ChatTask} from './chatTaskCards';
import type {ChatMsg} from './chatPanelUtils';

vi.mock('../../shared/api/authGate',()=>({}));
const task:ChatTask = {task_id:'a'.repeat(32),revision:1,request_id:'req',turn_id:'turn1',summary:'desktop',
  status:'running',created_at:100,updated_at:101};
const reply = {msg_id:'b'.repeat(32),turn_id:'c'.repeat(32),content:'ready',ts:120,
  artifacts:[{id:'d'.repeat(32),filename:'result.txt',size:2,previewable:true}]};
const done:ChatTask={...task,status:'succeeded',revision:2,reply};
const messages:ChatMsg[] = [
  {id:'req',role:'user',text:'do work',time:99000,delivery:'unknown'},
  {id:'r',role:'assistant',text:'working',time:102000,requestId:'req'},
  {id:'second',role:'user',text:'other',time:104000},
];

describe('task inbox replay',()=>{
  it('does not project a retryable delivery failure while offline',()=>{
    const view=withTaskCards(messages,[task],true);
    expect(view[1].task?.status).toBe('unknown');
    expect(view[0].delivery).toBeUndefined();
    expect(messages[0].delivery).toBe('unknown');
    expect(withTaskCards(messages,[task],false)[1].task?.status).toBe('running');
  });
  it('one card, one reply and one artifact survive reconnect and duplicate history',()=>{
    const tasks=readTasks({tasks:[done,task,done]});
    const once=withTaskCards(messages,tasks,false);
    const replay=withTaskCards(once,tasks,false);
    expect(replay).toEqual(once);
    expect(replay.map(m=>m.task?.status??m.text)).toEqual(['do work','succeeded','working','other','ready']);
    expect(replay.flatMap(m=>m.artifacts??[]).map(file=>file.filename)).toEqual(['result.txt']);
    expect(replay.filter(m=>m.wsMsgId===reply.msg_id)).toHaveLength(1);
    expect(withTaskCards(messages,[],false)).toEqual(messages);
  });
  it('never invents a failure and ignores malformed task identities',()=>{
    expect(readTasks({tasks:[{...task,task_id:'bad'},null]})).toEqual([]);
    const failed=withTaskCards(messages,[{...task,status:'failed'}],true);
    expect(failed.filter(m=>m.task?.status==='failed')).toHaveLength(1);
    expect(withTaskCards(messages,[task],true).some(m=>m.task?.status==='failed')).toBe(false);
  });
});

const retry:ChatMsg = {...messages[0],delivery:'failed',requestId:'req',retryDraft:{text:'do work',attachments:[]}};
describe('dispatch evidence is independent of the parent reply',()=>{
  it.each(['queued','running','waiting_user','unknown','succeeded','failed','cancelled'] as const)(
    'a %s task never invites replay of its parent, including offline',status=>{
      const card = {...task,status};
      for(const delivery of ['failed','not_executed','unknown','interrupted_unknown'] as const) {
        const original={...retry,delivery};
        const unrelated={...retry,id:'other',requestId:'other',turnId:task.turn_id};
        const view=withTaskCards([original,unrelated],[card],true);
        expect(view.find(m=>m.id==='req')?.retryDraft).toBeUndefined();
        expect(view.find(m=>m.id==='other')?.retryDraft).toBe(unrelated.retryDraft);
        expect(original.retryDraft).toBeTruthy();
      }
    });
  it('does not mistake a skipped or uncorrelated card for evidence of no dispatch',()=>{
    const newer={tasks:[{...task,status:'future_status'}]};
    expect(readTasks(newer)).toEqual([]);
    expect(taskRequestIds(newer)).toEqual(new Set(['req']));
    expect(taskRequestIds({tasks:[null]})).toBeNull();
    expect(taskRequestIds({tasks:[]})).toEqual(new Set());
  });
  it('requires an inbox read after parent failure, not after a pre-dispatch rejection',()=>{
    const refused:ChatMsg={...retry,id:'refused',requestId:'refused',delivery:'not_executed'};
    const pending=withTaskCards([retry,refused],[],false,new Set());
    expect(pending[0].taskCheckPending).toBe(true);
    expect(pending[1]).toBe(refused);
    expect(withTaskCards([retry],[],false,new Set(['req']))[0]).toBe(retry);
  });
});
