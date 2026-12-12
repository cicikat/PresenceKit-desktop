// Each run reads the current frame, never a buffered frame. Arm only after it settles.
export function startSerialSamples(sample: () => Promise<{ status: string; retry_after_seconds?: number }>, base = 4_000) {
  let stopped = false, failures = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const run = async () => {
    let delay = base;
    try {
      const result = await sample();
      if (result.status === 'ready' || result.status === 'waiting') failures = 0;
      else {
        failures = Math.min(5, failures + 1);
        delay = Math.min(60_000, Math.max(base * 2 ** failures, (result.retry_after_seconds || 0) * 1000));
      }
    } catch {
      failures = Math.min(5, failures + 1);
      delay = Math.min(60_000, base * 2 ** failures);
    }
    if (!stopped) timer = setTimeout(run, delay);
  };
  void run();
  return () => { stopped = true; clearTimeout(timer); };
}

// Both surfaces live in the main WebView. A claim cannot overlap a claim still
// settling on the previous surface (e.g. entering the room during a chat poll).
let polling = false;
export async function withCameraPoll(action: () => Promise<void>) {
  if (polling) return;
  polling = true;
  try { await action(); } finally { polling = false; }
}
