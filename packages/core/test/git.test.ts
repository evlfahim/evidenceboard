import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { openDatabase } from '../src/db.js';
import { BoardStore } from '../src/board.js';
import { isGitRepo, listCommits, attachCommitsToTask } from '../src/git.js';

let dir: string;
let repo: string;
let db: any;
let store: BoardStore;

function git(cwd: string, args: string[]) {
  execFileSync('git', args, { cwd, stdio: 'ignore' });
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'eb-git-'));
  repo = join(dir, 'repo');
  execFileSync('git', ['init', '-q', repo]);
  git(repo, ['config', 'user.email', 'test@example.com']);
  git(repo, ['config', 'user.name', 'Test']);
  writeFileSync(join(repo, 'a.txt'), 'one\n');
  git(repo, ['add', '.']);
  git(repo, ['commit', '-q', '-m', 'feat: add login flow']);
  writeFileSync(join(repo, 'b.txt'), 'two\n');
  git(repo, ['add', '.']);
  git(repo, ['commit', '-q', '-m', 'fix: handle empty session']);
  db = openDatabase(join(dir, 'board.db'));
  store = new BoardStore(db);
});

afterEach(() => {
  db.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('git scanner', () => {
  it('detects git repo and lists commits', () => {
    expect(isGitRepo(repo)).toBe(true);
    expect(isGitRepo(dir)).toBe(false);
    const commits = listCommits(repo);
    expect(commits.length).toBe(2);
    expect(commits[0].subject).toBe('fix: handle empty session');
    expect(commits[0].hash).toMatch(/^[0-9a-f]{40}$/);
  });

  it('attaches matching commits to a task', () => {
    const board = store.createBoard('B');
    const task = store.createTask(board.id, { title: 'login flow', repoPath: repo });
    const res = attachCommitsToTask(store, task.id);
    expect(res.matched).toBe(1);
    expect(res.attached.length).toBe(1);
    expect(res.attached[0].type).toBe('commit');
    expect(res.attached[0].meta.hash).toBeTruthy();
    const ev = store.listEvidence(task.id);
    expect(ev.length).toBe(1);
  });

  it('is idempotent and skips already-attached commits', () => {
    const board = store.createBoard('B');
    const task = store.createTask(board.id, { title: 'session', repoPath: repo });
    const r1 = attachCommitsToTask(store, task.id);
    const r2 = attachCommitsToTask(store, task.id);
    expect(r1.attached.length).toBe(1);
    expect(r2.attached.length).toBe(0);
    expect(r2.skipped).toBe(1);
    expect(store.listEvidence(task.id).length).toBe(1);
  });

  it('throws when no repo is available', () => {
    const board = store.createBoard('B');
    const task = store.createTask(board.id, { title: 'x' });
    expect(() => attachCommitsToTask(store, task.id)).toThrow(/repoPath/);
  });
});

describe('git scanner hint/range', () => {
  it('matches by explicit hint keyword', () => {
    const board = store.createBoard('B');
    const task = store.createTask(board.id, { title: 'unrelated', repoPath: repo });
    const res = attachCommitsToTask(store, task.id, undefined, { hint: 'session' });
    expect(res.matched).toBe(1);
    expect(res.attached[0].title).toBe('fix: handle empty session');
  });

  it('supports explicit commit range', () => {
    const board = store.createBoard('B');
    const task = store.createTask(board.id, { title: 'unrelated', repoPath: repo });
    const res = attachCommitsToTask(store, task.id, undefined, { range: 'HEAD~1..HEAD', hint: 'session' });
    expect(res.matched).toBe(1);
    expect(res.attached[0].title).toBe('fix: handle empty session');
  });
});
