import { describe, it, expect, vi } from 'vitest';
import { checkServer, healthUrl, boardUrl } from '../src/server-check.js';

describe('healthUrl/boardUrl', () => {
  it('builds urls from port', () => {
    expect(healthUrl(4317)).toBe('http://localhost:4317/api/health');
    expect(boardUrl(4317)).toBe('http://localhost:4317');
  });
});

describe('checkServer', () => {
  it('returns ok when server responds 200', async () => {
    const fetchImpl = vi.fn(async () => new Response('{"ok":true}', { status: 200 }));
    const r = await checkServer('http://localhost:4317/api/health', fetchImpl as any);
    expect(r.ok).toBe(true);
    expect(r.status).toBe(200);
  });

  it('returns not-ok on non-2xx', async () => {
    const fetchImpl = vi.fn(async () => new Response('err', { status: 500 }));
    const r = await checkServer('http://localhost:4317/api/health', fetchImpl as any);
    expect(r.ok).toBe(false);
    expect(r.status).toBe(500);
  });

  it('returns not-ok with error when fetch throws', async () => {
    const fetchImpl = vi.fn(async () => { throw new Error('ECONNREFUSED'); });
    const r = await checkServer('http://localhost:4317/api/health', fetchImpl as any);
    expect(r.ok).toBe(false);
    expect(r.error).toContain('ECONNREFUSED');
  });
});
