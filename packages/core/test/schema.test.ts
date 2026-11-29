import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase, migrate, mapTask, mapEvidence } from '../src/index.js';
import type Database from 'better-sqlite3';

let dir: string;
let db: Database.Database;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'eb-schema-'));
  db = openDatabase(join(dir, 'test.db'));
});
afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('migrations', () => {
  it('creates all tables and records migration', () => {
    const tables = (db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all() as { name: string }[]).map(r => r.name);
    expect(tables).toContain('boards');
    expect(tables).toContain('columns');
    expect(tables).toContain('tasks');
    expect(tables).toContain('evidence');
    expect(tables).toContain('schema_migrations');
    const rows = db.prepare('SELECT version FROM schema_migrations').all() as { version: number }[];
    expect(rows.map(r => r.version)).toContain(1);
  });

  it('is idempotent', () => {
    migrate(db);
    migrate(db);
    const rows = db.prepare('SELECT version FROM schema_migrations').all() as { version: number }[];
    expect(rows.filter(r => r.version === 1)).toHaveLength(1);
  });

  it('enforces foreign keys and cascade delete', () => {
    db.prepare('INSERT INTO boards(id,name,created_at) VALUES (?,?,?)').run('b1','Board',new Date().toISOString());
    db.prepare('INSERT INTO columns(id,board_id,name,kind,position) VALUES (?,?,?,?,?)').run('c1','b1','Backlog','backlog',0);
    db.prepare('INSERT INTO tasks(id,board_id,column_id,title,created_at,updated_at) VALUES (?,?,?,?,?,?)').run('t1','b1','c1','Task',new Date().toISOString(),new Date().toISOString());
    db.prepare('INSERT INTO evidence(id,task_id,type,title,created_at) VALUES (?,?,?,?,?)').run('e1','t1','note','n',new Date().toISOString());
    db.prepare('DELETE FROM boards WHERE id=?').run('b1');
    expect(db.prepare('SELECT COUNT(*) c FROM tasks').get()).toEqual({ c: 0 });
    expect(db.prepare('SELECT COUNT(*) c FROM evidence').get()).toEqual({ c: 0 });
  });

  it('rejects invalid evidence type', () => {
    db.prepare('INSERT INTO boards(id,name,created_at) VALUES (?,?,?)').run('b1','B',new Date().toISOString());
    db.prepare('INSERT INTO columns(id,board_id,name,kind,position) VALUES (?,?,?,?,?)').run('c1','b1','Backlog','backlog',0);
    db.prepare('INSERT INTO tasks(id,board_id,column_id,title,created_at,updated_at) VALUES (?,?,?,?,?,?)').run('t1','b1','c1','T',new Date().toISOString(),new Date().toISOString());
    expect(() => db.prepare('INSERT INTO evidence(id,task_id,type,title,created_at) VALUES (?,?,?,?,?)').run('e1','t1','bogus','n',new Date().toISOString())).toThrow();
  });

  it('maps rows to typed objects', () => {
    db.prepare('INSERT INTO boards(id,name,created_at) VALUES (?,?,?)').run('b1','B',new Date().toISOString());
    db.prepare('INSERT INTO columns(id,board_id,name,kind,position) VALUES (?,?,?,?,?)').run('c1','b1','Backlog','backlog',0);
    const now = new Date().toISOString();
    db.prepare('INSERT INTO tasks(id,board_id,column_id,title,created_at,updated_at) VALUES (?,?,?,?,?,?)').run('t1','b1','c1','T',now,now);
    db.prepare('INSERT INTO evidence(id,task_id,type,title,content,meta,created_at) VALUES (?,?,?,?,?,?,?)').run('e1','t1','commit','c','body','{"sha":"abc"}',now);
    const task = mapTask(db.prepare('SELECT * FROM tasks WHERE id=?').get('t1'));
    expect(task.title).toBe('T');
    expect(task.doneAt).toBeNull();
    const ev = mapEvidence(db.prepare('SELECT * FROM evidence WHERE id=?').get('e1'));
    expect(ev.meta).toEqual({ sha: 'abc' });
  });
});
