import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from '../src/db.js';
import { BoardStore } from '../src/board.js';
import { EvidenceFiles } from '../src/attachments.js';

describe('EvidenceFiles', () => {
  let dir: string;
  let db: any;
  let store: BoardStore;
  let files: EvidenceFiles;
  let taskId: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'eb-attach-'));
    db = openDatabase(join(dir, 'test.db'));
    store = new BoardStore(db);
    files = new EvidenceFiles(dir);
    const board = store.createBoard('B');
    const task = store.createTask(board.id, { title: 'T' });
    taskId = task.id;
  });

  afterEach(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('attaches a note and writes manifest', () => {
    const ev = files.attachNote(store, taskId, 'My note', 'hello world');
    expect(ev.type).toBe('note');
    expect(ev.content).toBe('hello world');
    const m = files.readManifest(taskId);
    expect(m.entries).toHaveLength(1);
    expect(m.entries[0].id).toBe(ev.id);
    expect(files.readAttachment(taskId, ev.id)).toBe('hello world');
  });

  it('attaches a log from content', () => {
    const ev = files.attachLogContent(store, taskId, 'line1\nline2', 'build log');
    expect(ev.type).toBe('log');
    expect(files.readAttachment(taskId, ev.id)).toBe('line1\nline2');
  });

  it('attaches a screenshot from a file', () => {
    const src = join(dir, 'shot.png');
    writeFileSync(src, 'fake-png-bytes');
    const ev = files.attachScreenshot(store, taskId, src);
    expect(ev.type).toBe('screenshot');
    expect(files.readAttachment(taskId, ev.id)).toBe('fake-png-bytes');
    expect(files.resolvePath(taskId, ev.id)).toContain('evidence');
  });

  it('attaches a log from a file', () => {
    const src = join(dir, 'app.log');
    writeFileSync(src, 'log line');
    const ev = files.attachLog(store, taskId, src);
    expect(ev.type).toBe('log');
    expect(ev.content).toBe('log line');
  });

  it('removes an attachment', () => {
    const ev = files.attachNote(store, taskId, 'n', 'c');
    expect(files.removeAttachment(store, taskId, ev.id)).toBe(true);
    expect(files.readManifest(taskId).entries).toHaveLength(0);
    expect(store.listEvidence(taskId).find(e => e.id === ev.id)).toBeUndefined();
  });

  it('lists files', () => {
    files.attachNote(store, taskId, 'n', 'c');
    files.attachLogContent(store, taskId, 'x');
    expect(files.listFiles(taskId).length).toBe(2);
  });
});
