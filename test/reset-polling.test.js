import { expect, test } from 'bun:test';
import { startDashboardPolling } from '../src/components/reset-polling';

test('hidden tabs pause polling, cancel stale requests and resume only once', async () => {
  const originalFetch = globalThis.fetch;
  const page = new EventTarget();
  const timers = new Map();
  const requests = [];
  const snapshots = [];
  let errors = 0;
  const visibility = hidden => {
    page.hidden = hidden;
    page.dispatchEvent(new Event('visibilitychange'));
  };
  const refresh = () => [...timers].find(([, ms]) => ms === 60_000)[0]();
  globalThis.document = page;
  globalThis.window = {
    setInterval(fn, ms) { timers.set(fn, ms); return fn; },
    clearInterval(fn) { timers.delete(fn); },
  };
  globalThis.fetch = (path, { signal }) => new Promise(resolve => {
    requests.push({ path, signal, resolve });
  });

  let stop;
  try {
    visibility(true);
    stop = startDashboardPolling({
      onTick() {},
      onSnapshot: data => snapshots.push(data),
      onError: () => errors++,
    });
    expect(requests).toHaveLength(0);
    expect(timers.size).toBe(0);

    visibility(false);
    visibility(false);
    expect(requests[0].path).toBe('/api/resets');
    expect(timers.size).toBe(2);
    await refresh();
    expect(requests).toHaveLength(1);

    visibility(true);
    expect(timers.size).toBe(0);
    expect(requests[0].signal.aborted).toBe(true);
    visibility(false);
    expect(requests).toHaveLength(2);
    requests[0].resolve(Response.json({ id: 'stale' }));
    await Bun.sleep(0);
    await refresh();
    expect(requests).toHaveLength(2);
    requests[1].resolve(Response.json({ id: 'current' }));
    await Bun.sleep(0);
    expect(snapshots).toEqual([{ id: 'current' }]);
    expect(errors).toBe(0);

    const retry = refresh();
    requests[2].resolve(new Response(null, { status: 502 }));
    await retry;
    expect(errors).toBe(1);
    void refresh();
    stop();
    expect(requests[3].signal.aborted).toBe(true);
    visibility(false);
    expect(timers.size).toBe(0);
    expect(requests).toHaveLength(4);
  } finally {
    stop?.();
    globalThis.fetch = originalFetch;
    delete globalThis.window;
    delete globalThis.document;
  }
});
