import { useContext, useId, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { SmoothReplyText } from '../smoothReplyText';
import { ReplyRevealContext } from '../components/ReplyRevealProvider';

const noSubscription = () => () => {};
const zero = () => 0;

export function useSmoothReply(
  target: string,
  animateOnMount: boolean,
  finished = true,
  order = 0,
  forceComplete = false,
): { text: string; waiting: boolean } {
  // Keep eligibility across live -> canonical -> history reconciliation.
  // Already-loaded history must never replay when mounted or refreshed.
  const animate = useRef(animateOnMount && !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const completedRef = useRef(!animate.current);
  const revealedRef = useRef(!animate.current);
  const buffer = useRef(new SmoothReplyText());
  const [visible, setVisible] = useState(animate.current ? '' : target);
  const queue = useContext(ReplyRevealContext);
  const key = useId();
  const shouldSubscribe = animate.current && !completedRef.current;
  const revision = useSyncExternalStore(
    shouldSubscribe ? (queue?.subscribe ?? noSubscription) : noSubscription,
    queue?.snapshot ?? zero,
    zero,
  );

  useLayoutEffect(() => () => { queue?.remove(key); }, [queue, key]);
  useLayoutEffect(() => {
    if (!animate.current) return;
    if (completedRef.current) {
      queue?.remove(key);
      return;
    }
    const model = buffer.current;
    model.update(target, performance.now());
    if (forceComplete && finished) {
      completedRef.current = true;
      revealedRef.current = true;
      setVisible(model.finish());
      queue?.remove(key);
      return;
    }
    if (target.length > 0 && finished && !model.pending && (!queue || revealedRef.current || queue.canReveal(key))) {
      completedRef.current = true;
      revealedRef.current = true;
      setVisible(model.text);
      queue?.remove(key);
      return;
    }
    queue?.update(key, order, !model.pending && finished);
    setVisible(model.text);
    // Later bubbles stay entirely absent until every previous bubble has
    // both finished receiving and finished revealing its text.
    if (queue && !revealedRef.current && !queue.canReveal(key)) return;
    revealedRef.current = true;
    let frame = 0;
    const tick = (now: number) => {
      const nextText = model.tick(now);
      setVisible(nextText);
      if (target.length > 0 && finished && !model.pending && (!queue || revealedRef.current || queue.canReveal(key))) {
        completedRef.current = true;
        queue?.remove(key);
        return;
      }
      queue?.update(key, order, !model.pending && finished);
      if (model.pending) frame = requestAnimationFrame(tick);
    };
    const finishIfHidden = () => {
      if (document.hidden) {
        cancelAnimationFrame(frame);
        setVisible(model.finish());
        if (target.length > 0 && finished) {
          completedRef.current = true;
          queue?.remove(key);
        } else {
          queue?.update(key, order, finished);
        }
      }
    };
    if (document.hidden) finishIfHidden();
    else if (model.pending) frame = requestAnimationFrame(tick);
    document.addEventListener('visibilitychange', finishIfHidden);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('visibilitychange', finishIfHidden);
    };
  }, [target, finished, order, forceComplete, queue, key, revision]);

  if (!animate.current || completedRef.current) return { text: target, waiting: false };
  if (forceComplete && finished) return { text: target, waiting: false };
  const waiting = !revealedRef.current && !!queue && !queue.canReveal(key);
  // A corrected canonical target must not flash the stale raw prefix for a frame.
  return { text: target.startsWith(visible) ? visible : '', waiting };
}