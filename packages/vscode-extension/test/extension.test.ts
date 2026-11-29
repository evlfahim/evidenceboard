import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock vscode module before importing extension
const showInformationMessage = vi.fn();
const showErrorMessage = vi.fn();
const openExternal = vi.fn(async () => true);
const showQuickPick = vi.fn();
const getConfiguration = vi.fn(() => ({ get: (_k: string, d?: any) => d }));

vi.mock('vscode', () => ({
  workspace: {
    workspaceFolders: [{ uri: { fsPath: '/tmp/fake-ws' } }],
    getConfiguration: (...a: any[]) => getConfiguration(...a)
  },
  env: {
    appRoot: '/tmp/app',
    openExternal: (...a: any[]) => openExternal(...a)
  },
  window: {
    showInformationMessage: (...a: any[]) => showInformationMessage(...a),
    showErrorMessage: (...a: any[]) => showErrorMessage(...a),
    showQuickPick: (...a: any[]) => showQuickPick(...a),
    activeTextEditor: undefined,
    activeNotebookEditor: undefined
  },
  Uri: { parse: (s: string) => ({ toString: () => s, fsPath: s }) },
  commands: { registerCommand: vi.fn(() => ({ dispose: vi.fn() })) }
}));

import { checkServer } from '../src/server-check.js';

describe('server check integration', () => {
  beforeEach(() => { vi.clearAllMocks(); });

  it('checkServer returns ok for reachable server', async () => {
    const r = await checkServer('http://127.0.0.1:1/api/health', async () => new Response('{}', { status: 200 }));
    expect(r.ok).toBe(true);
  });
});
