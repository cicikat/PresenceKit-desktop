import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {captureRealitySession, invokeGated, isRealitySessionCurrent} from '../../../shared/api/authGate';
import {onClientConfigChange} from '../../../shared/api/config';
import {classifyHttpError} from '../../../shared/api/httpError';
import {getActiveCharacterInfo, subscribeActiveCharacter} from '../../../shared/activeCharacter';
import {wsClient} from '../../../shared/api/ws';
import type {RealitySessionSnapshot} from '../../../shared/api/sessionScope';
import type {ChatMsg} from '../chatPanelUtils';
import {isOpen, readTasks, taskRequestIds, withTaskCards, type ChatTask} from '../chatTaskCards';

type Inbox = {scope?:RealitySessionSnapshot; cards:ChatTask[]; offline:boolean; checked:ReadonlySet<string>};
const unchecked = new Set<string>();

export function useChatTasks(messages:ChatMsg[], ready:boolean) {
  const [inbox,setInbox] = useState<Inbox>();
  const failedIds = useRef<string[]>([]);
  const trigger = useRef<() => void>(() => {});
  const syncTasks = useCallback(() => trigger.current(),[]);
  useEffect(() => {
    let generation=0, stopped=false, busy=false, pending=false;
    let timer:ReturnType<typeof setTimeout> | undefined;
    let delay=30000;
    const dispatched = new Set<string>();
    let character=getActiveCharacterInfo().id;
    let supported=false;
    const poll = async () => {
      if (stopped) return;
      if (busy) { pending=true; return; }
      clearTimeout(timer);
      busy=true;
      const generationAtStart=generation;
      // A read already in flight when the parent failed cannot disprove dispatch.
      const failures=failedIds.current;
      let reading=false;
      try {
        const scope=await captureRealitySession();
        reading=true;
        const data=await invokeGated('conversation_request',{action:'tasks',identifier:'',body:{}},scope);
        if (await isRealitySessionCurrent(scope) && !stopped && generation===generationAtStart) {
          const cards=readTasks(data);
          delay=cards.some(c=>isOpen(c) && c.status!=='unknown') ? 3500 : 45000;
          supported=true;
          const ids=taskRequestIds(data);
          for (const id of ids ?? cards.map(card=>card.request_id)) dispatched.add(id);
          const checked=ids ? new Set(failures.filter(id=>!dispatched.has(id))) : unchecked;
          setInbox({cards,scope,offline:false,checked});
        }
      } catch (error) {
        if (!stopped && generation===generationAtStart) {
          const code=classifyHttpError(error).status;
          if (reading && !supported && (code===404 || code===405 || code===501)) {
            // A legacy backend has no separate task transport. An explicit
            // failure still allows manual retry, never an automatic resend.
            setInbox({cards:[],offline:true,checked:new Set(failures)});
          } else {
            setInbox(previous=>previous ? {...previous,offline:true,checked:unchecked}:previous);
          }
          delay=Math.min(90000,Math.max(5000,delay*2));
        }
      } finally {
        busy=false;
        if (!stopped) timer=setTimeout(poll,pending?0:delay);
        pending=false;
      }
    };
    const clear=()=>{generation++;supported=false;dispatched.clear();setInbox(undefined);void poll();};
    const identity=subscribeActiveCharacter(info=>{
      if (info.id!==character) {character=info.id;clear();}
    });
    const backend=onClientConfigChange(clear);
    const invalidate=wsClient.on('chat_tasks_changed',syncTasks);
    const visibility=wsClient.on('conversation_changed',syncTasks);
    const reconnect=wsClient.on('state',state=>{if(state==='connected')void poll();});
    trigger.current=()=>void poll();
    void poll();
    return ()=>{stopped=true;clearTimeout(timer);identity();backend();reconnect();invalidate();visibility();trigger.current=()=>{};};
  },[syncTasks]);

  const failures=messages.filter(m=>m.role==='user' && m.delivery==='failed' && m.retryDraft)
    .map(m=>m.requestId||m.id).join('\n');
  useEffect(()=>{
    failedIds.current=failures ? failures.split('\n') : [];
    if (ready && failures) syncTasks();
  },[failures,ready,syncTasks]);

  const last=messages[messages.length-1];
  const lastId=last?.id;
  const lastDelivery=last?.delivery;
  const hasDraft=messages.some(m=>m.delivery==='sending' || m.delivery==='processing');
  useEffect(()=>{
    if (!ready || !lastId || lastDelivery==='failed') return;
    const timer=setTimeout(syncTasks,hasDraft?1800:450);
    return ()=>clearTimeout(timer);
  },[lastId,lastDelivery,hasDraft,ready,syncTasks]);

  const projected=useMemo(()=>withTaskCards(messages,ready && inbox ? inbox.cards : [],inbox?.offline ?? true,inbox?.checked ?? unchecked),
    [ready,messages,inbox]);
  const acknowledged=useRef(new Set<string>());
  useEffect(()=>{
    if (!ready || !inbox?.scope || inbox.offline) return;
    const {scope}=inbox;
    for (const task of inbox.cards) {
      const reply=task.reply;
      if (!reply || reply.delivered_at || !projected.some(m=>m.wsMsgId===reply.msg_id || m.turnId===reply.turn_id)) continue;
      const key=scope.grant.session_id+':'+reply.msg_id;
      if (acknowledged.current.has(key)) continue;
      acknowledged.current.add(key);
      void invokeGated('conversation_request',{action:'task_ack',identifier:'',
        body:{task_id:task.task_id,msg_id:reply.msg_id}},scope).catch(()=>{acknowledged.current.delete(key);});
    }
  },[ready,projected,inbox]);
  return {projected,syncTasks};
}
