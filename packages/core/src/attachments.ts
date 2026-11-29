import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import type { BoardStore } from './board.js';
import type { EvidenceRow } from './db.js';

export interface ManifestEntry {
  id: string;
  type: EvidenceRow['type'];
  title: string;
  file: string; // relative path within the task dir
  size: number;
  createdAt: string;
}

export interface TaskManifest {
  taskId: string;
  entries: ManifestEntry[];
}

function sanitize(name: string): string {
  const cleaned = name.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '');
  return cleaned || 'file';
}

export class EvidenceFiles {
  constructor(private readonly dataDir: string) {}

  taskDir(taskId: string): string {
    return join(this.dataDir, 'evidence', taskId);
  }

  private manifestPath(taskId: string): string {
    return join(this.taskDir(taskId), 'manifest.json');
  }

  private ensureTaskDir(taskId: string): string {
    const dir = this.taskDir(taskId);
    mkdirSync(dir, { recursive: true });
    return dir;
  }

  readManifest(taskId: string): TaskManifest {
    const p = this.manifestPath(taskId);
    if (!existsSync(p)) return { taskId, entries: [] };
    try {
      const parsed = JSON.parse(readFileSync(p, 'utf8'));
      if (parsed && Array.isArray(parsed.entries)) return { taskId, entries: parsed.entries };
    } catch { /* fall through */ }
    return { taskId, entries: [] };
  }

  private writeManifest(taskId: string, entries: ManifestEntry[]): void {
    const dir = this.ensureTaskDir(taskId);
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ taskId, entries }, null, 2));
  }

  private addEntry(taskId: string, entry: ManifestEntry): void {
    const m = this.readManifest(taskId);
    m.entries = m.entries.filter(e => e.id !== entry.id);
    m.entries.push(entry);
    m.entries.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    this.writeManifest(taskId, m.entries);
  }

  private removeEntry(taskId: string, id: string): void {
    const m = this.readManifest(taskId);
    m.entries = m.entries.filter(e => e.id !== id);
    this.writeManifest(taskId, m.entries);
  }

  private filePathFor(taskId: string, id: string, filename: string): string {
    return join(this.taskDir(taskId), `${id}-${sanitize(filename)}`);
  }

  attachScreenshot(store: BoardStore, taskId: string, sourcePath: string, title?: string): EvidenceRow {
    const src = resolve(sourcePath);
    if (!existsSync(src)) throw new Error(`Screenshot not found: ${sourcePath}`);
    const id = randomUUID();
    this.ensureTaskDir(taskId);
    const dest = this.filePathFor(taskId, id, basename(src));
    copyFileSync(src, dest);
    const rel = `${id}-${sanitize(basename(src))}`;
    const ev = store.addEvidence({
      id, taskId, type: 'screenshot',
      title: title ?? basename(src),
      content: '',
      filePath: rel,
      meta: { originalName: basename(src), size: statSync(dest).size }
    });
    this.addEntry(taskId, { id, type: 'screenshot', title: ev.title, file: rel, size: statSync(dest).size, createdAt: ev.createdAt });
    return ev;
  }

  attachLog(store: BoardStore, taskId: string, sourcePath: string, title?: string): EvidenceRow {
    const src = resolve(sourcePath);
    if (!existsSync(src)) throw new Error(`Log file not found: ${sourcePath}`);
    const id = randomUUID();
    this.ensureTaskDir(taskId);
    const dest = this.filePathFor(taskId, id, basename(src));
    copyFileSync(src, dest);
    const rel = `${id}-${sanitize(basename(src))}`;
    const content = readFileSync(dest, 'utf8');
    const ev = store.addEvidence({
      id, taskId, type: 'log',
      title: title ?? basename(src),
      content,
      filePath: rel,
      meta: { originalName: basename(src), size: statSync(dest).size }
    });
    this.addEntry(taskId, { id, type: 'log', title: ev.title, file: rel, size: statSync(dest).size, createdAt: ev.createdAt });
    return ev;
  }

  attachLogContent(store: BoardStore, taskId: string, content: string, title = 'log'): EvidenceRow {
    const id = randomUUID();
    this.ensureTaskDir(taskId);
    const rel = `${id}-log.log`;
    const dest = join(this.taskDir(taskId), rel);
    writeFileSync(dest, content);
    const ev = store.addEvidence({
      id, taskId, type: 'log',
      title,
      content,
      filePath: rel,
      meta: { size: Buffer.byteLength(content) }
    });
    this.addEntry(taskId, { id, type: 'log', title, file: rel, size: Buffer.byteLength(content), createdAt: ev.createdAt });
    return ev;
  }

  attachNote(store: BoardStore, taskId: string, title: string, content: string): EvidenceRow {
    if (!title || !title.trim()) throw new Error('Note title is required');
    const id = randomUUID();
    this.ensureTaskDir(taskId);
    const rel = `${id}-note.md`;
    const dest = join(this.taskDir(taskId), rel);
    writeFileSync(dest, content);
    const ev = store.addEvidence({
      id, taskId, type: 'note',
      title: title.trim(),
      content,
      filePath: rel,
      meta: { size: Buffer.byteLength(content) }
    });
    this.addEntry(taskId, { id, type: 'note', title: ev.title, file: rel, size: Buffer.byteLength(content), createdAt: ev.createdAt });
    return ev;
  }

  readAttachment(taskId: string, evidenceId: string): string {
    const m = this.readManifest(taskId);
    const entry = m.entries.find(e => e.id === evidenceId);
    if (!entry) throw new Error(`Attachment not found: ${evidenceId}`);
    const p = join(this.taskDir(taskId), entry.file);
    if (!existsSync(p)) throw new Error(`Attachment file missing: ${entry.file}`);
    return readFileSync(p, 'utf8');
  }

  resolvePath(taskId: string, evidenceId: string): string {
    const m = this.readManifest(taskId);
    const entry = m.entries.find(e => e.id === evidenceId);
    if (!entry) throw new Error(`Attachment not found: ${evidenceId}`);
    return join(this.taskDir(taskId), entry.file);
  }

  removeAttachment(store: BoardStore, taskId: string, evidenceId: string): boolean {
    const m = this.readManifest(taskId);
    const entry = m.entries.find(e => e.id === evidenceId);
    if (!entry) return false;
    const p = join(this.taskDir(taskId), entry.file);
    if (existsSync(p)) {
      try { unlinkSync(p); } catch { /* ignore */ }
    }
    this.removeEntry(taskId, evidenceId);
    store.deleteEvidence(evidenceId);
    return true;
  }


  writeAttachment(taskId: string, evidenceId: string, filename: string, content: Buffer | string): string {
    const dir = this.ensureTaskDir(taskId);
    const rel = `${evidenceId}-${sanitize(filename)}`;
    const dest = join(dir, rel);
    writeFileSync(dest, content);
    return rel;
  }


  addManifestEntry(taskId: string, entry: ManifestEntry): void {
    this.addEntry(taskId, entry);
  }

  listFiles(taskId: string): string[] {
    const dir = this.taskDir(taskId);
    if (!existsSync(dir)) return [];
    return readdirSync(dir).filter(f => f !== 'manifest.json');
  }
}
