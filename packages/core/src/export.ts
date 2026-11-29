import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { BoardStore } from './board.js';
import type { EvidenceFiles } from './attachments.js';
import type { BoardRow, ColumnRow, TaskRow, EvidenceRow } from './db.js';

export const EXPORT_VERSION = 1;

export interface ExportedAttachment {
  file: string;
  encoding: 'utf8' | 'base64';
  content: string;
}

export interface ExportedEvidence {
  id: string;
  type: EvidenceRow['type'];
  title: string;
  content: string;
  filePath: string | null;
  meta: Record<string, unknown>;
  createdAt: string;
  attachment?: ExportedAttachment;
}

export interface ExportedTask {
  id: string;
  title: string;
  description: string;
  repoPath: string | null;
  columnKind: string;
  createdAt: string;
  updatedAt: string;
  doneAt: string | null;
  evidence: ExportedEvidence[];
}

export interface BoardExport {
  version: number;
  exportedAt: string;
  board: { name: string };
  columns: { name: string; kind: string; position: number }[];
  tasks: ExportedTask[];
}

const TEXT_EXTS = new Set(['.md', '.log', '.txt', '.json', '.csv', '.js', '.ts', '.html', '.css', '.xml', '.yaml', '.yml', '.sh', '.sql']);

function isTextFile(file: string): boolean {
  const ext = file.slice(file.lastIndexOf('.')).toLowerCase();
  return TEXT_EXTS.has(ext);
}

export function exportBoard(store: BoardStore, files: EvidenceFiles, boardId: string): BoardExport {
  const board = store.getBoard(boardId);
  if (!board) throw new Error(`Board not found: ${boardId}`);
  const columns = store.listColumns(boardId);
  const tasks = store.listTasks(boardId);
  const colById = new Map(columns.map(c => [c.id, c]));

  const exportedTasks: ExportedTask[] = tasks.map(t => {
    const col = colById.get(t.columnId);
    const evidence = store.listEvidence(t.id).map(e => {
      const out: ExportedEvidence = {
        id: e.id, type: e.type, title: e.title, content: e.content,
        filePath: e.filePath, meta: e.meta, createdAt: e.createdAt
      };
      if (e.filePath) {
        try {
          const p = files.resolvePath(t.id, e.id);
          const raw = readFileSync(p);
          out.attachment = isTextFile(e.filePath)
            ? { file: e.filePath, encoding: 'utf8', content: raw.toString('utf8') }
            : { file: e.filePath, encoding: 'base64', content: raw.toString('base64') };
        } catch { /* file missing; keep DB row only */ }
      }
      return out;
    });
    return {
      id: t.id, title: t.title, description: t.description, repoPath: t.repoPath,
      columnKind: col?.kind ?? 'backlog',
      createdAt: t.createdAt, updatedAt: t.updatedAt, doneAt: t.doneAt,
      evidence
    };
  });

  return {
    version: EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    board: { name: board.name },
    columns: columns.map(c => ({ name: c.name, kind: c.kind, position: c.position })),
    tasks: exportedTasks
  };
}

export interface ImportResult {
  board: BoardRow;
  columns: ColumnRow[];
  tasks: TaskRow[];
  evidence: EvidenceRow[];
}

export function importBoard(store: BoardStore, files: EvidenceFiles, data: BoardExport, opts: { name?: string } = {}): ImportResult {
  if (!data || typeof data !== 'object') throw new Error('Invalid export data');
  if (data.version !== EXPORT_VERSION) throw new Error(`Unsupported export version: ${data.version}`);
  if (!data.board || !Array.isArray(data.tasks)) throw new Error('Invalid export: missing board or tasks');

  const board = store.createBoard(opts.name ?? data.board.name ?? 'Imported board');
  const cols = store.listColumns(board.id);
  const colByKind = new Map(cols.map(c => [c.kind, c]));

  const tasks: TaskRow[] = [];
  const evidence: EvidenceRow[] = [];

  for (const t of data.tasks) {
    const col = colByKind.get(t.columnKind as any) ?? cols[0];
    const task = store.createTask(board.id, {
      title: t.title, description: t.description, repoPath: t.repoPath, columnId: col.id
    });
    // Restore timestamps
    const anyStore = store as any;
    if (anyStore.db && typeof anyStore.db.prepare === 'function') {
      anyStore.db.prepare('UPDATE tasks SET created_at=?, updated_at=?, done_at=? WHERE id=?')
        .run(t.createdAt, t.updatedAt, t.doneAt, task.id);
    }

    for (const e of t.evidence ?? []) {
      const newId = randomUUID();
      let filePath: string | null = null;
      if (e.attachment) {
        const originalName = e.attachment.file.replace(/^[^/]+-/, '');
        const content = e.attachment.encoding === 'base64'
          ? Buffer.from(e.attachment.content, 'base64')
          : e.attachment.content;
        filePath = files.writeAttachment(task.id, newId, originalName, content);
        files.addManifestEntry(task.id, {
          id: newId, type: e.type, title: e.title, file: filePath,
          size: Buffer.isBuffer(content) ? content.length : Buffer.byteLength(content),
          createdAt: e.createdAt
        });
      }
      const ev = store.addEvidence({
        id: newId, taskId: task.id, type: e.type, title: e.title,
        content: e.content, filePath, meta: e.meta, createdAt: e.createdAt
      });
      evidence.push(ev);
    }
    tasks.push(store.getTask(task.id)!);
  }

  return { board, columns: cols, tasks, evidence };
}
