import { randomUUID } from 'node:crypto';

export const CORE_VERSION = '0.1.0';

export interface Board {
  id: string;
  name: string;
  createdAt: string;
}

export function createBoard(name: string): Board {
  return {
    id: randomUUID(),
    name,
    createdAt: new Date().toISOString()
  };
}

export { BoardStore } from './board.js';
export { EvidenceFiles } from './attachments.js';
export type { ManifestEntry, TaskManifest } from './attachments.js';
export { isGitRepo, listCommits, attachCommitsToTask } from './git.js';
export { exportBoard, importBoard, EXPORT_VERSION } from './export.js';
export type { BoardExport, ExportedTask, ExportedEvidence, ExportedAttachment, ImportResult } from './export.js';
export type { CommitInfo, ScanOptions, AttachResult } from './git.js';
export type { CreateTaskInput, UpdateTaskInput, ListTasksOptions } from './board.js';

export { MIGRATIONS } from './schema.js';
export type { Migration } from './schema.js';
export {
  openDatabase, migrate,
  mapBoard, mapColumn, mapTask, mapEvidence
} from './db.js';
export type {
  BoardRow, ColumnRow, TaskRow, EvidenceRow, EvidenceType, ColumnKind
} from './db.js';
