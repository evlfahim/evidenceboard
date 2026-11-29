import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { mapBoard, mapColumn, mapTask, mapEvidence } from './db.js';
import type { BoardRow, ColumnRow, TaskRow, EvidenceRow, ColumnKind } from './db.js';

export interface CreateTaskInput {
  title: string;
  description?: string;
  repoPath?: string | null;
  columnId?: string;
}

export interface UpdateTaskInput {
  title?: string;
  description?: string;
  repoPath?: string | null;
}

export interface ListTasksOptions {
  columnId?: string;
  repoPath?: string;
  query?: string;
  evidenceType?: EvidenceRow['type'];
  dateFrom?: string;
  dateTo?: string;
}

export class BoardStore {
  constructor(private readonly db: Database.Database) {}

  createBoard(name: string): BoardRow {
    if (!name || !name.trim()) throw new Error('Board name is required');
    const id = randomUUID();
    const now = new Date().toISOString();
    const run = this.db.transaction(() => {
      this.db.prepare('INSERT INTO boards(id,name,created_at) VALUES (?,?,?)').run(id, name.trim(), now);
      const cols: { name: string; kind: ColumnKind; position: number }[] = [
        { name: 'Backlog', kind: 'backlog', position: 0 },
        { name: 'Doing', kind: 'doing', position: 1 },
        { name: 'Done', kind: 'done', position: 2 }
      ];
      const ins = this.db.prepare('INSERT INTO columns(id,board_id,name,kind,position) VALUES (?,?,?,?,?)');
      for (const c of cols) ins.run(randomUUID(), id, c.name, c.kind, c.position);
    });
    run();
    return this.getBoard(id)!;
  }

  getBoard(id: string): BoardRow | null {
    const row = this.db.prepare('SELECT * FROM boards WHERE id=?').get(id);
    return row ? mapBoard(row) : null;
  }

  listBoards(): BoardRow[] {
    return (this.db.prepare('SELECT * FROM boards ORDER BY created_at ASC').all() as any[]).map(mapBoard);
  }

  listColumns(boardId: string): ColumnRow[] {
    return (this.db.prepare('SELECT * FROM columns WHERE board_id=? ORDER BY position ASC').all(boardId) as any[]).map(mapColumn);
  }

  getColumn(id: string): ColumnRow | null {
    const row = this.db.prepare('SELECT * FROM columns WHERE id=?').get(id);
    return row ? mapColumn(row) : null;
  }

  createTask(boardId: string, input: CreateTaskInput): TaskRow {
    if (!input.title || !input.title.trim()) throw new Error('Task title is required');
    const board = this.getBoard(boardId);
    if (!board) throw new Error(`Board not found: ${boardId}`);
    let columnId = input.columnId;
    if (!columnId) {
      const backlog = this.db.prepare("SELECT id FROM columns WHERE board_id=? AND kind='backlog' LIMIT 1").get(boardId) as { id: string } | undefined;
      if (!backlog) throw new Error('Board has no backlog column');
      columnId = backlog.id;
    } else {
      const col = this.getColumn(columnId);
      if (!col || col.boardId !== boardId) throw new Error(`Column not found in board: ${columnId}`);
    }
    const id = randomUUID();
    const now = new Date().toISOString();
    const col = this.getColumn(columnId)!;
    const doneAt = col.kind === 'done' ? now : null;
    this.db.prepare(
      'INSERT INTO tasks(id,board_id,column_id,title,description,repo_path,created_at,updated_at,done_at) VALUES (?,?,?,?,?,?,?,?,?)'
    ).run(id, boardId, columnId, input.title.trim(), input.description ?? '', input.repoPath ?? null, now, now, doneAt);
    return this.getTask(id)!;
  }

  getTask(id: string): TaskRow | null {
    const row = this.db.prepare('SELECT * FROM tasks WHERE id=?').get(id);
    return row ? mapTask(row) : null;
  }

  listTasks(boardId: string, opts: ListTasksOptions = {}): TaskRow[] {
    const clauses = ['board_id=?'];
    const params: unknown[] = [boardId];
    if (opts.columnId) { clauses.push('column_id=?'); params.push(opts.columnId); }
    if (opts.repoPath) { clauses.push('repo_path=?'); params.push(opts.repoPath); }
    if (opts.query) { clauses.push('(title LIKE ? OR description LIKE ?)'); const q = `%${opts.query}%`; params.push(q, q); }
    if (opts.dateFrom) { clauses.push('created_at >= ?'); params.push(opts.dateFrom); }
    if (opts.dateTo) { clauses.push('created_at <= ?'); params.push(opts.dateTo); }
    if (opts.evidenceType) {
      clauses.push('EXISTS (SELECT 1 FROM evidence e WHERE e.task_id = tasks.id AND e.type = ?)');
      params.push(opts.evidenceType);
    }
    const sql = `SELECT * FROM tasks WHERE ${clauses.join(' AND ')} ORDER BY created_at ASC`;
    return (this.db.prepare(sql).all(...params) as any[]).map(mapTask);
  }

  listRepos(boardId: string): string[] {
    const rows = this.db.prepare("SELECT DISTINCT repo_path FROM tasks WHERE board_id=? AND repo_path IS NOT NULL AND repo_path != '' ORDER BY repo_path ASC").all(boardId) as { repo_path: string }[];
    return rows.map(r => r.repo_path);
  }

  listEvidenceTypes(boardId: string): EvidenceRow['type'][] {
    const rows = this.db.prepare("SELECT DISTINCT e.type AS type FROM evidence e JOIN tasks t ON t.id = e.task_id WHERE t.board_id=? ORDER BY e.type ASC").all(boardId) as { type: EvidenceRow['type'] }[];
    return rows.map(r => r.type);
  }

  updateTask(id: string, patch: UpdateTaskInput): TaskRow {
    const task = this.getTask(id);
    if (!task) throw new Error(`Task not found: ${id}`);
    const title = patch.title !== undefined ? patch.title.trim() : task.title;
    if (!title) throw new Error('Task title is required');
    const description = patch.description !== undefined ? patch.description : task.description;
    const repoPath = patch.repoPath !== undefined ? patch.repoPath : task.repoPath;
    const now = new Date().toISOString();
    this.db.prepare('UPDATE tasks SET title=?, description=?, repo_path=?, updated_at=? WHERE id=?')
      .run(title, description, repoPath, now, id);
    return this.getTask(id)!;
  }

  moveTask(id: string, columnId: string): TaskRow {
    const task = this.getTask(id);
    if (!task) throw new Error(`Task not found: ${id}`);
    const col = this.getColumn(columnId);
    if (!col) throw new Error(`Column not found: ${columnId}`);
    if (col.boardId !== task.boardId) throw new Error('Column belongs to a different board');
    const now = new Date().toISOString();
    const doneAt = col.kind === 'done' ? (task.doneAt ?? now) : null;
    this.db.prepare('UPDATE tasks SET column_id=?, updated_at=?, done_at=? WHERE id=?')
      .run(columnId, now, doneAt, id);
    return this.getTask(id)!;
  }

  deleteTask(id: string): boolean {
    const res = this.db.prepare('DELETE FROM tasks WHERE id=?').run(id);
    return res.changes > 0;
  }

  deleteEvidence(id: string): boolean {
    const res = this.db.prepare('DELETE FROM evidence WHERE id=?').run(id);
    return res.changes > 0;
  }

  listEvidence(taskId: string): EvidenceRow[] {
    return (this.db.prepare('SELECT * FROM evidence WHERE task_id=? ORDER BY created_at ASC').all(taskId) as any[]).map(mapEvidence);
  }

  addEvidence(input: { id?: string; taskId: string; type: EvidenceRow['type']; title: string; content?: string; filePath?: string | null; meta?: Record<string, unknown>; createdAt?: string }): EvidenceRow {
    const task = this.getTask(input.taskId);
    if (!task) throw new Error(`Task not found: ${input.taskId}`);
    const id = input.id ?? randomUUID();
    const now = input.createdAt ?? new Date().toISOString();
    this.db.prepare(
      'INSERT INTO evidence(id,task_id,type,title,content,file_path,meta,created_at) VALUES (?,?,?,?,?,?,?,?)'
    ).run(id, input.taskId, input.type, input.title, input.content ?? '', input.filePath ?? null, JSON.stringify(input.meta ?? {}), now);
    return this.listEvidence(input.taskId).find(e => e.id === id)!;
  }
}
