import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase, BoardStore, EvidenceFiles, exportBoard, importBoard } from '../src/index.js';

describe('export/import', () => {
  let dir: string;
  let db: any;
  let store: BoardStore;
  let files: EvidenceFiles;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'eb-export-'));
    db = openDatabase(join(dir, 'test.db'));
    store = new BoardStore(db);
    files = new EvidenceFiles(dir);
  });
  afterEach(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it('exports and imports a board with tasks and evidence', () => {
    const board = store.createBoard('Test');
    const task = store.createTask(board.id, { title: 'Task A', description: 'desc', repoPath: '/tmp/repo' });
    files.attachNote(store, task.id, 'Note title', 'note body');
    files.attachLogContent(store, task.id, 'log line 1\nlog line 2', 'Log');

    const data = exportBoard(store, files, board.id);
    expect(data.version).toBe(1);
    expect(data.board.name).toBe('Test');
    expect(data.tasks).toHaveLength(1);
    expect(data.tasks[0].evidence).toHaveLength(2);
    expect(data.tasks[0].evidence[0].attachment).toBeDefined();

    const result = importBoard(store, files, data, { name: 'Imported' });
    expect(result.board.name).toBe('Imported');
    expect(result.tasks).toHaveLength(1);
    const newTask = result.tasks[0];
    expect(newTask.title).toBe('Task A');
    expect(newTask.description).toBe('desc');
    expect(newTask.repoPath).toBe('/tmp/repo');
    expect(result.evidence).toHaveLength(2);
    const note = result.evidence.find(e => e.type === 'note')!;
    expect(note.content).toBe('note body');
    const noteFile = files.resolvePath(newTask.id, note.id);
    expect(noteFile).toBeTruthy();
  });

  it('rejects invalid export data', () => {
    expect(() => importBoard(store, files, { version: 99, board: { name: 'x' }, tasks: [] } as any)).toThrow();
  });
});
