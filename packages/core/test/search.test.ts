import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase, BoardStore } from '../src/index.js';

let dir: string; let db: any; let store: BoardStore;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'eb-search-')); db = openDatabase(join(dir, 't.db')); store = new BoardStore(db); });
afterEach(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });

describe('search/filter', () => {
  it('filters by query, repo, evidence type, date', () => {
    const b = store.createBoard('B');
    const t1 = store.createTask(b.id, { title: 'Fix login bug', repoPath: '/r/a' });
    const t2 = store.createTask(b.id, { title: 'Add dashboard', repoPath: '/r/b' });
    store.addEvidence({ taskId: t1.id, type: 'note', title: 'n' });
    store.addEvidence({ taskId: t2.id, type: 'log', title: 'l' });
    expect(store.listTasks(b.id, { query: 'login' }).map(t => t.id)).toEqual([t1.id]);
    expect(store.listTasks(b.id, { repoPath: '/r/b' }).map(t => t.id)).toEqual([t2.id]);
    expect(store.listTasks(b.id, { evidenceType: 'note' }).map(t => t.id)).toEqual([t1.id]);
    expect(store.listTasks(b.id, { dateFrom: '2000-01-01', dateTo: '2999-01-01' })).toHaveLength(2);
    expect(store.listTasks(b.id, { dateFrom: '2999-01-01' })).toHaveLength(0);
    expect(store.listRepos(b.id).sort()).toEqual(['/r/a', '/r/b']);
    expect(store.listEvidenceTypes(b.id).sort()).toEqual(['log', 'note']);
  });
});
