import Database from 'better-sqlite3';
import { MIGRATIONS } from './schema.js';

export type EvidenceType = 'commit' | 'screenshot' | 'note' | 'log';
export type ColumnKind = 'backlog' | 'doing' | 'done';

export interface BoardRow { id: string; name: string; createdAt: string; }
export interface ColumnRow { id: string; boardId: string; name: string; kind: ColumnKind; position: number; }
export interface TaskRow {
  id: string; boardId: string; columnId: string; title: string; description: string;
  repoPath: string | null; createdAt: string; updatedAt: string; doneAt: string | null;
}
export interface EvidenceRow {
  id: string; taskId: string; type: EvidenceType; title: string; content: string;
  filePath: string | null; meta: Record<string, unknown>; createdAt: string;
}

export function migrate(db: Database.Database): void {
  db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_at TEXT NOT NULL
  )`);
  const applied = new Set(
    (db.prepare('SELECT version FROM schema_migrations').all() as { version: number }[]).map(r => r.version)
  );
  const insert = db.prepare('INSERT INTO schema_migrations(version, name, applied_at) VALUES (?, ?, ?)');
  for (const m of MIGRATIONS) {
    if (applied.has(m.version)) continue;
    const run = db.transaction(() => {
      db.exec(m.sql);
      insert.run(m.version, m.name, new Date().toISOString());
    });
    run();
  }
}

export function openDatabase(path: string): Database.Database {
  const db = new Database(path);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  migrate(db);
  return db;
}

// Row mappers
/* eslint-disable @typescript-eslint/no-explicit-any */
export function mapBoard(r: any): BoardRow {
  return { id: r.id, name: r.name, createdAt: r.created_at };
}
export function mapColumn(r: any): ColumnRow {
  return { id: r.id, boardId: r.board_id, name: r.name, kind: r.kind, position: r.position };
}
export function mapTask(r: any): TaskRow {
  return {
    id: r.id, boardId: r.board_id, columnId: r.column_id, title: r.title,
    description: r.description, repoPath: r.repo_path, createdAt: r.created_at,
    updatedAt: r.updated_at, doneAt: r.done_at
  };
}
export function mapEvidence(r: any): EvidenceRow {
  let meta: Record<string, unknown> = {};
  try { meta = JSON.parse(r.meta ?? '{}'); } catch { meta = {}; }
  return {
    id: r.id, taskId: r.task_id, type: r.type, title: r.title, content: r.content,
    filePath: r.file_path, meta, createdAt: r.created_at
  };
}
