import { adapterRows, type SceneCard } from '../../shared/api/sceneCard';

const denied = ['file','network','credentials','tools','hidden','crossSession'] as const;
export type AdapterReason = typeof denied[number] | 'invalid' | 'revoked' | 'expired' | 'timeout' | 'unavailable';
type Outcome = {reason:AdapterReason} | {text:string};

function validate(data:unknown, expected:string): Outcome {
  if (!data || typeof data !== 'object') return {reason:'invalid'};
  const {action,text} = data as {action?:unknown;text?:unknown};
  if ('dream_id' in data || 'session' in data) return {reason:'crossSession'};
  const reason = denied.find(key => key === action);
  if (reason) return {reason};
  if (action !== 'fill' || Object.keys(data).sort().join() !== 'action,text' || text !== expected) {
    return {reason:'invalid'};
  }
  return {text:expected};
}

// One explicitly authorized instance handles one click. Only projected rows reach the worker.
export function createDraftAdapter(card:SceneCard, session:string) {
  const {token,turn,dream_id} = card;
  const rows = adapterRows(card);
  const expires = Number(token?.split('.')[0]) * 1000;
  let spent = false;
  let stop: (()=>void) | undefined;

  async function run(current:SceneCard, currentSession:string): Promise<Outcome> {
    if (spent) return {reason:'revoked'};
    spent = true;
    function check(): AdapterReason | undefined {
      if (!session || session !== currentSession || dream_id !== session || current.dream_id !== session) return 'crossSession';
      if (!token || !/^\d{1,12}\.[a-f0-9]{64}$/.test(token) || expires <= Date.now() ||
          token !== current.token || turn !== current.turn) return 'expired';
      if (!current.choices.length || !rows || JSON.stringify(rows) !== JSON.stringify(adapterRows(current))) return 'invalid';
    }
    const reason = check();
    if (reason || !rows) return {reason:reason ?? 'invalid'};
    const expected = rows.map(({label,value}) => label + ' · ' + value).join('\n');
    return new Promise(resolve => {
      let worker:Worker | undefined;
      let timer:ReturnType<typeof setTimeout>;
      function finish(outcome:Outcome) {
        if (!stop) return;
        stop = undefined;
        clearTimeout(timer);
        worker?.terminate();
        resolve(outcome);
      }
      stop = () => finish({reason:'revoked'});
      timer = setTimeout(() => finish({reason:'timeout'}),1500);
      try {
        worker = new Worker(new URL('./draftAdapter.worker.ts',import.meta.url), {type:'module'});
        worker.onerror = worker.onmessageerror = () => finish({reason:'unavailable'});
        worker.onmessage = ({data}) => {
          const stale = check();
          finish(stale ? {reason:stale} : validate(data,expected));
        };
        worker.postMessage(rows);
      } catch {
        finish({reason:'unavailable'});
      }
    });
  }

  return {run, revoke() { spent = true; stop?.(); }};
}
