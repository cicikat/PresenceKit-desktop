import { useCallback, useEffect, useRef, useState } from "react";
import type { DreamState } from "../../../shared/api/dream-types";
import { shouldAutoCloseDream, type ObservedDreamStatus } from "../dreamCloseTransition";

type WindowPhase = "loading" | "ready" | "entering" | "active" | "closing" | "ended";

/** Owns the window's lifecycle phase and one-shot close transition. */
export function useDreamLifecycle({
  dreamState,
  retentionText,
  addSystemMsg,
  refreshState,
  onClose,
  pauseClose,
  onPendingWake,
}: {
  dreamState: DreamState | null;
  retentionText: string | null;
  addSystemMsg: (message: string) => void;
  refreshState: () => void;
  onClose: () => void;
  pauseClose: boolean;
  onPendingWake: (dreamId: string) => void;
}) {
  const [phase, setPhase] = useState<WindowPhase>("loading");
  const [phaseError, setPhaseError] = useState<string | null>(null);
  const observedDreamRef = useRef<ObservedDreamStatus | null>(null);
  const closeIssuedRef = useRef(false);

  const closeWindowOnce = useCallback(() => {
    if (closeIssuedRef.current) return;
    closeIssuedRef.current = true;
    void refreshState();
    setPhase("ended");
    // Commit the final Dream message before the parent unmounts this window.
    window.setTimeout(onClose, 0);
  }, [onClose, refreshState]);

  useEffect(() => {
    let cancelled = false;
    if (!dreamState || phase === "entering") return;
    const { status } = dreamState;
    if (status === "DREAM_ACTIVE" || status === "DREAM_EXIT_REQUESTED") {
      const dreamId = String(dreamState.dream_id || "").trim();
      if (dreamId) observedDreamRef.current = { dreamId, status };
      if (status === "DREAM_EXIT_REQUESTED" && dreamId && retentionText === null) onPendingWake(dreamId);
      if (phase !== "active") {
        if (phase === "loading") addSystemMsg("— 已在梦境中 —");
        queueMicrotask(() => {
          if (!cancelled) setPhase("active");
        });
      }
    } else if (status === "DREAM_CLOSING") {
      // An archive can still fail here. Preserve the transcript, not the send affordance.
      if (phase !== "closing") setPhase("closing");
    } else if (status === "REALITY_AFTERGLOW" || status === "REALITY_CHAT") {
      if (pauseClose) return;
      const observed = observedDreamRef.current;
      if (shouldAutoCloseDream(observed, { status, dreamId: dreamState.dream_id })) {
        observedDreamRef.current = null;
        closeWindowOnce();
        return;
      }
      if (phase === "closing") { closeWindowOnce(); return; }
      if (phase === "active" || phase === "ended") {
        if (phase !== "ended") setPhase("ended");
      } else if (phase !== "ready") setPhase("ready");
    } else if (phase !== "ready") {
      setPhase("ready");
    }
    return () => {
      cancelled = true;
    };
  }, [dreamState, phase, retentionText, addSystemMsg, closeWindowOnce, onPendingWake, pauseClose]);

  return { phase, setPhase, phaseError, setPhaseError, closeWindowOnce };
}
