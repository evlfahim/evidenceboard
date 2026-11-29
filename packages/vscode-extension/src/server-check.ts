export interface ServerCheckResult {
  ok: boolean;
  status?: number;
  error?: string;
}

export async function checkServer(
  url: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = 1500
): Promise<ServerCheckResult> {
  try {
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(timeoutMs) });
    return { ok: res.ok, status: res.status };
  } catch (e: any) {
    return { ok: false, error: e?.message ?? String(e) };
  }
}

export function healthUrl(port: number): string {
  return `http://localhost:${port}/api/health`;
}

export function boardUrl(port: number): string {
  return `http://localhost:${port}`;
}
