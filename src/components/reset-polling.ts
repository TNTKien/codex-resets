import type { ResetSnapshot } from '../../worker/upstream';

type DashboardCallbacks = {
  onSnapshot: (snapshot: ResetSnapshot) => void;
  onError: () => void;
  onTick: () => void;
};

export function startDashboardPolling({ onSnapshot, onError, onTick }: DashboardCallbacks) {
  let refresh: number | undefined;
  let clock: number | undefined;
  let pending: AbortController | undefined;

  async function load() {
    if (document.hidden || pending) return;
    const request = new AbortController();
    pending = request;
    try {
      const response = await fetch('/api/resets', { signal: request.signal });
      if (!response.ok) throw new Error('unavailable');
      const snapshot = await response.json() as ResetSnapshot;
      if (!request.signal.aborted) onSnapshot(snapshot);
    } catch {
      if (!request.signal.aborted) onError();
    } finally {
      if (pending === request) pending = undefined;
    }
  }

  function pause() {
    window.clearInterval(refresh);
    window.clearInterval(clock);
    refresh = clock = undefined;
    pending?.abort();
    pending = undefined;
  }

  function syncVisibility() {
    if (document.hidden) return pause();
    if (refresh !== undefined) return;
    onTick();
    void load();
    refresh = window.setInterval(load, 60_000);
    clock = window.setInterval(onTick, 30_000);
  }

  document.addEventListener('visibilitychange', syncVisibility);
  syncVisibility();
  return () => {
    document.removeEventListener('visibilitychange', syncVisibility);
    pause();
  };
}
