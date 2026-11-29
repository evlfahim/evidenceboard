import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase, BoardStore } from '../src/index.js';
import type Database from 'better-sqlite3';

let dir: string;
let db: Database.Database;
let store: BoardStore;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'eb-board-'));
  db = openDatabase(join(dir, 'test.db'));
  store = new BoardStore(db);
});
afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('BoardStore', () => {
  it('creates a board with three default columns', () => {
    const b = store.createBoard('My Board');
    expect(b.name).toBe('My Board');
    const cols = store.listColumns(b.id);
    expect(cols.map(c => c.kind)).toEqual(['backlog','doing','done']);
  });

  it('creates a task in the backlog by default', () => {
    const b = store.createBoard('B');
    const t = store.createTask(b.id, { title: '  Write docs  ' });
    expect(t.title).toBe('Write docs');
    const cols = store.listColumns(b.id);
    expect(t.columnId).toBe(cols.find(c => c.kind === 'backlog')!.id);
    expect(t.doneAt).toBeNull();
  });

  it('rejects empty titles', () => {
    const b = store.createBoard('B');
    expect(() => store.createTask(b.id, { title: '  ' })).toThrow();
    expect(() => store.createBoard('')).toThrow();
  });

  it('updates a task', () => {
    const b = store.createBoard('B');
    const t = store.createTask(b.id, { title: 'T' });
    const u = store.updateTask(t.id, { title: 'T2', description: 'd', repoPath: '/repo' });
    expect(u.title).toBe('T2');
    expect(u.description).toBe('d');
    expect(u.repoPath).toBe('/repo');
    expect(u.updatedAt >= t.updatedAt).toBe(true);
  });

  it('moves a task and sets doneAt when moved to done', () => {
    const b = store.createBoard('B');
    const cols = store.listColumns(b.id);
    const done = cols.find(c => c.kind === 'done')!;
    const doing = cols.find(c => c.kind === 'doing')!;
    const t = store.createTask(b.id, { title: 'T' });
    const m = store.moveTask(t.id, done.id);
    expect(m.columnId).toBe(done.id);
    expect(m.doneAt).toBeTruthy();
    const back = store.moveTask(t.id, doing.id);
    expect(back.doneAt).toBeNull();
  });

  it('lists tasks filtered by column and repo', () => {
    const b = store.createBoard('B');
    const cols = store.listColumns(b.id);
    const backlog = cols.find(c => c.kind === 'backlog')!;
    store.createTask(b.id, { title: 'A', repoPath: '/r1' });
    store.createTask(b.id, { title: 'B', repoPath: '/r2' });
    store.createTask(b.id, { title: 'C', repoPath: '/r1' });
    expect(store.listTasks(b.id, { repoPath: '/r1' }).map(t => t.title)).toEqual(['A','C']);
    expect(store.listTasks(b.id, { columnId: backlog.id })).toHaveLength(3);
  });

  it('deletes a task and cascades evidence', () => {
    const b = store.createBoard('B');
    const t = store.createTask(b.id, { title: 'T' });
    db.prepare('INSERT INTO evidence(id,task_id,type,title,created_at) VALUES (?,?,?,?,?)').run('e1', t.id, 'note', 'n', new Date().toISOString());
    expect(store.deleteTask(t.id)).toBe(true);
    expect(store.getTask(t.id)).toBeNull();
    expect(store.listEvidence(t.id)).toHaveLength(0);
    expect(store.deleteTask(t.id)).toBe(false);
  });

  it('throws for unknown board/column/task', () => {
    expect(() => store.createTask('nope', { title: 'x' })).toThrow();
    const b = store.createBoard('B');
    const t = store.createTask(b.id, { title: 'T' });
    expect(() => store.moveTask(t.id, 'nope')).toThrow();
    expect(() => store.updateTask('nope', { title: 'x' })).toThrow();
  });
});
