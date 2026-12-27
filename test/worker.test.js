import { expect, test } from 'bun:test';
import app from '../worker/index';

test('reset history comes from upstream and only populates the edge cache on a miss', async () => {
  const originalFetch = globalThis.fetch;
  const originalCaches = globalThis.caches;
  const upstream = [];
  const cache = new Map();
  globalThis.fetch = async url => {
    const path = new URL(url).pathname;
    upstream.push(path);
    return Response.json({
      data: path.endsWith('/status') ? {} : [
        { id: 'reset-1', reset_type: 'regular', announced_at: '2026-12-25T22:49:48Z' },
      ],
    });
  };
  globalThis.caches = {
    default: {
      match: async key => cache.get(key.url)?.clone(),
      put: async (key, response) => cache.set(key.url, response),
    },
  };
  const jobs = [];
  const ctx = { waitUntil: job => jobs.push(job) };
  try {
    const health = await app.request('/api/health', {}, {}, ctx);
    expect(await health.json()).toEqual({ ok: true, service: 'codex-resets' });
    for (let i = 0; i < 2; i++) {
      const response = await app.request('/api/resets', {}, {}, ctx);
      expect(response.status).toBe(200);
      const snapshot = await response.json();
      expect(snapshot.resets.map(item => item.id)).toEqual(['reset-1']);
      await Promise.all(jobs);
    }
    expect(upstream).toEqual(['/api/v1/status', '/api/v1/resets']);
    expect(cache.size).toBe(1);
    expect(jobs).toHaveLength(1);
  } finally {
    globalThis.fetch = originalFetch;
    if (originalCaches === undefined) delete globalThis.caches;
    else globalThis.caches = originalCaches;
  }
});
