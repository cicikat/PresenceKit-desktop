import { useContext, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { SmoothReplyText } from '../smoothReplyText';
import { ReplyRevealContext } from '../components/ReplyRevealProvider';

const noSubscription = () => () => {};
const zero = () => 0;

export function useSmoothReply(target: string, animateOnMount: boolean, finished = true, order = 0): { text: string; waiting: boolean } {
  // Keep eligibility across live -> canonical -> history reconciliation.
  // Already-loaded history must never replay when mounted or refreshed.
  const animate = useRef(animateOnMount && !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const buffer = useRef(new SmoothReplyText());
  const [visible, setVisible] = useState(animate.current ? '' : target);
  const queue = useContext(ReplyRevealContext);
  const key = useId();
  const revision = useSyncExternalStore(queue?.subscribe ?? noSubscription, queue?.snapshot ?? zero, zero);

  useLayoutEffect(() => () => { queue?.remove(key); }, [queue, key]);
  useLayoutEffect(() => {
    if (!animate.current) return;
    const model = buffer.current;
    model.update(target, performance.now());
    queue?.update(key, order, !model.pending && finished);
    setVisible(model.text);
    // Later bubbles stay entirely absent until every previous bubble has
    // both finished receiving and finished revealing its text.
    if (queue && !queue.canReveal(key)) return;
    let frame = 0;
    const tick = (now: number) => {
      setVisible(model.tick(now));
      queue?.update(key, order, !model.pending && finished);
      if (model.pending) frame = requestAnimationFrame(tick);
    };
    const finishIfHidden = () => {
      if (document.hidden) {
        cancelAnimationFrame(frame);
        setVisible(model.finish());
        queue?.update(key, order, finished);
      }
    };
    if (document.hidden) finishIfHidden();
    else if (model.pending) frame = requestAnimationFrame(tick);
    document.addEventListener('visibilitychange', finishIfHidden);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', finishIfHidden);
    };
  }, [target, finished, order, queue, key, revision]);

  if (!animate.current) return { text: target, waiting: false };
  // A corrected canonical target must not flash the stale raw prefix for a frame.
  return { text: target.startsWith(visible) ? visible : '', waiting: !!queue && !queue.canReveal(key) };
}