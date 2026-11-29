import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import type { BoardStore } from './board.js';
import type { EvidenceRow } from './db.js';

export interface CommitInfo {
  hash: string;
  shortHash: string;
  subject: string;
  author: string;
  date: string;
  message: string;
}

export interface ScanOptions {
  limit?: number;
  /** Keyword to match against commit subject/message (case-insensitive). */
  hint?: string;
  /** Explicit git revision range, e.g. "HEAD~5..HEAD" or "main..feature". */
  range?: string;
}

const SEP = '\x1f'; // unit separator
const REC = '\x1e'; // record separator

function git(repoPath: string, args: string[]): string {
  return execFileSync('git', args, {
    cwd: repoPath,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe']
  });
}

export function isGitRepo(repoPath: string): boolean {
  try {
    const out = git(repoPath, ['rev-parse', '--is-inside-work-tree']);
    return out.trim() === 'true';
  } catch {
    return false;
  }
}

export function listCommits(repoPath: string, opts: ScanOptions = {}): CommitInfo[] {
  const limit = opts.limit ?? 50;
  const range = opts.range?.trim();
  const out = git(repoPath, [
    'log',
    ...(range ? [range] : []),
    `--max-count=${limit}`,
    `--pretty=format:%H${SEP}%h${SEP}%an${SEP}%aI${SEP}%s${SEP}%B${REC}`
  ]);
  const records = out.split(REC).map(s => s.trim()).filter(Boolean);
  const commits: CommitInfo[] = [];
  for (const rec of records) {
    const parts = rec.split(SEP);
    if (parts.length < 5) continue;
    const [hash, shortHash, author, date, subject, ...rest] = parts;
    commits.push({
      hash,
      shortHash,
      author,
      date,
      subject,
      message: rest.join(SEP).trim() || subject
    });
  }
  return commits;
}

function commitMatchesTask(commit: CommitInfo, taskTitle: string, taskId: string): boolean {
  const hay = `${commit.subject}\n${commit.message}`.toLowerCase();
  const title = taskTitle.trim().toLowerCase();
  if (title && hay.includes(title)) return true;
  if (taskId && hay.includes(taskId.toLowerCase())) return true;
  return false;
}

export interface AttachResult {
  attached: EvidenceRow[];
  skipped: number;
  matched: number;
}

export function attachCommitsToTask(
  store: BoardStore,
  taskId: string,
  repoPath?: string | null,
  opts: ScanOptions = {}
): AttachResult {
  const task = store.getTask(taskId);
  if (!task) throw new Error(`Task not found: ${taskId}`);
  const repo = repoPath ?? task.repoPath;
  if (!repo) throw new Error('Task has no repoPath; provide one');
  if (!isGitRepo(repo)) throw new Error(`Not a git repository: ${repo}`);

  const existing = store.listEvidence(taskId).filter(e => e.type === 'commit');
  const existingHashes = new Set(existing.map(e => String((e.meta as any)?.hash ?? '')));

  const commits = listCommits(repo, opts);
  const hint = opts.hint?.trim().toLowerCase();
  const matched = commits.filter(c => hint
    ? `${c.subject}\n${c.message}`.toLowerCase().includes(hint)
    : commitMatchesTask(c, task.title, task.id));
  const attached: EvidenceRow[] = [];
  let skipped = 0;
  const now = new Date().toISOString();
  for (const c of matched) {
    if (existingHashes.has(c.hash)) { skipped++; continue; }
    const id = randomUUID();
    store.addEvidence({
      id,
      taskId,
      type: 'commit',
      title: c.subject,
      content: c.message,
      filePath: null,
      meta: { hash: c.hash, shortHash: c.shortHash, author: c.author, date: c.date, repoPath: repo },
      createdAt: now
    });
    attached.push(store.listEvidence(taskId).find(e => e.id === id)!);
  }
  return { attached, skipped, matched: matched.length };
}
