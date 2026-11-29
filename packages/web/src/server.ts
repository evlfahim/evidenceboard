import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFileSync, existsSync, writeFileSync, unlinkSync } from 'node:fs';
import { join, extname, resolve } from 'node:path';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { openDatabase, BoardStore, EvidenceFiles, attachCommitsToTask, isGitRepo, listCommits, exportBoard, importBoard } from '@evidenceboard/core';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const root = resolve(__dirname, '..');
const publicDir = join(root, 'public');
const dataDir = process.env.EVIDENCEBOARD_DATA ?? join(root, 'data');
mkdirSync(dataDir, { recursive: true });
const port = Number(process.env.PORT ?? 4317);

const db = openDatabase(join(dataDir, 'evidenceboard.db'));
const store = new BoardStore(db);
const files = new EvidenceFiles(dataDir);

// Ensure a default board exists
let activeBoardId = store.listBoards()[0]?.id;
if (!activeBoardId) activeBoardId = store.createBoard('Default').id;

function getActiveBoardId(req: IncomingMessage, url: URL): string {
  const q = url.searchParams.get('board');
  if (q && store.getBoard(q)) return q;
  const h = req.headers['x-board-id'];
  if (typeof h === 'string' && store.getBoard(h)) return h;
  return activeBoardId!;
}

function activeBoard(req: IncomingMessage, url: URL) {
  const id = getActiveBoardId(req, url);
  return { id, board: store.getBoard(id)! };
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon'
};

function sendJson(res: ServerResponse, status: number, body: unknown) {
  const data = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(data);
}

function sendError(res: ServerResponse, status: number, message: string) {
  sendJson(res, status, { error: message });
}

async function readBody(req: IncomingMessage): Promise<any> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw) return {};
  try { return JSON.parse(raw); } catch { return {}; }
}

function serveStatic(req: IncomingMessage, res: ServerResponse, pathname: string) {
  let rel = pathname === '/' ? '/index.html' : pathname;
  const filePath = join(publicDir, rel);
  if (!filePath.startsWith(publicDir)) return sendError(res, 403, 'Forbidden');
  if (!existsSync(filePath)) return sendError(res, 404, 'Not found');
  const ext = extname(filePath);
  const data = readFileSync(filePath);
  res.writeHead(200, { 'Content-Type': MIME[ext] ?? 'application/octet-stream' });
  res.end(data);
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
    const path = url.pathname;
    const method = req.method ?? 'GET';

    if (!path.startsWith('/api/')) return serveStatic(req, res, path);

    if (path === '/api/health' && method === 'GET') {
      return sendJson(res, 200, { ok: true, version: '0.1.0' });
    }

    // Boards
    if (path === '/api/boards' && method === 'GET') {
      return sendJson(res, 200, { boards: store.listBoards(), activeId: getActiveBoardId(req, url) });
    }
    const boardSelect = path.match(/^\/api\/boards\/([^/]+)\/select$/);
    if (boardSelect && method === 'POST') {
      const b = store.getBoard(boardSelect[1]);
      if (!b) return sendError(res, 404, 'Board not found');
      activeBoardId = b.id;
      return sendJson(res, 200, { board: b });
    }

    // Board
    if (path === '/api/board' && method === 'GET') {
      const { id: boardId, board } = activeBoard(req, url);
      const columns = store.listColumns(boardId);
      const tasks = store.listTasks(boardId, {
        query: url.searchParams.get('query') ?? undefined,
        repoPath: url.searchParams.get('repo') ?? undefined,
        evidenceType: (url.searchParams.get('type') as any) ?? undefined,
        dateFrom: url.searchParams.get('from') ?? undefined,
        dateTo: url.searchParams.get('to') ?? undefined
      });
      const evidence = new Map<string, any[]>();
      for (const t of tasks) evidence.set(t.id, store.listEvidence(t.id));
      return sendJson(res, 200, { board, columns, tasks, evidence: Object.fromEntries(evidence) });
    }
    if (path === '/api/filters' && method === 'GET') {
      const { id: boardId } = activeBoard(req, url);
      return sendJson(res, 200, { repos: store.listRepos(boardId), evidenceTypes: store.listEvidenceTypes(boardId) });
    }

    // Export/Import
    if (path === '/api/export' && method === 'GET') {
      const { id: boardId } = activeBoard(req, url);
      const data = exportBoard(store, files, boardId);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': 'attachment; filename="evidenceboard-export.json"' });
      return res.end(JSON.stringify(data, null, 2));
    }
    if (path === '/api/import' && method === 'POST') {
      const body = await readBody(req);
      const result = importBoard(store, files, body, { name: body.board?.name ?? 'Imported board' });
      activeBoardId = result.board.id;
      return sendJson(res, 201, { board: result.board, tasks: result.tasks, evidence: result.evidence });
    }

    // Tasks
    if (path === '/api/tasks' && method === 'POST') {
      const body = await readBody(req);
      const { id: boardId } = activeBoard(req, url);
      const task = store.createTask(boardId, { title: body.title, description: body.description, repoPath: body.repoPath, columnId: body.columnId });
      return sendJson(res, 201, task);
    }
    const taskMatch = path.match(/^\/api\/tasks\/([^/]+)$/);
    if (taskMatch && method === 'GET') {
      const task = store.getTask(taskMatch[1]);
      if (!task) return sendError(res, 404, 'Task not found');
      return sendJson(res, 200, { task, evidence: store.listEvidence(task.id) });
    }
    if (taskMatch && method === 'PATCH') {
      const body = await readBody(req);
      const task = store.updateTask(taskMatch[1], body);
      return sendJson(res, 200, task);
    }
    if (taskMatch && method === 'DELETE') {
      const ok = store.deleteTask(taskMatch[1]);
      return sendJson(res, ok ? 200 : 404, { ok });
    }
    const moveMatch = path.match(/^\/api\/tasks\/([^/]+)\/move$/);
    if (moveMatch && method === 'POST') {
      const body = await readBody(req);
      const task = store.moveTask(moveMatch[1], body.columnId);
      return sendJson(res, 200, task);
    }
    const scanMatch = path.match(/^\/api\/tasks\/([^/]+)\/scan$/);
    if (scanMatch && method === 'POST') {
      const body = await readBody(req);
      const result = attachCommitsToTask(store, scanMatch[1], body.repoPath ?? undefined, { hint: body.hint, range: body.range, limit: body.limit });
      return sendJson(res, 200, result);
    }
    const evidenceMatch = path.match(/^\/api\/tasks\/([^/]+)\/evidence$/);
    if (evidenceMatch && method === 'POST') {
      const body = await readBody(req);
      const taskId = evidenceMatch[1];
      let ev;
      if (body.type === 'note') ev = files.attachNote(store, taskId, body.title ?? 'Note', body.content ?? '');
      else if (body.type === 'log') ev = files.attachLogContent(store, taskId, body.content ?? '', body.title ?? 'Log');
      else if (body.type === 'commit') {
        ev = store.addEvidence({ taskId, type: 'commit', title: body.title ?? 'Commit', content: body.content ?? '', meta: body.meta ?? {} });
      } else if (body.type === 'screenshot') {
        const filename = body.filename ?? 'screenshot.png';
        const tmp = join(dataDir, `.tmp-${randomUUID()}-${filename}`);
        if (body.encoding === 'base64') writeFileSync(tmp, Buffer.from(body.content ?? '', 'base64'));
        else writeFileSync(tmp, body.content ?? '');
        try {
          ev = files.attachScreenshot(store, taskId, tmp, body.title);
        } finally {
          try { unlinkSync(tmp); } catch { /* ignore */ }
        }
      } else return sendError(res, 400, 'Unknown evidence type');
      return sendJson(res, 201, ev);
    }
    const evidenceDel = path.match(/^\/api\/tasks\/([^/]+)\/evidence\/([^/]+)$/);
    if (evidenceDel && method === 'DELETE') {
      const ok = files.removeAttachment(store, evidenceDel[1], evidenceDel[2]);
      // removeAttachment also deletes DB row; if it was a commit/inline evidence without file, fall back to store delete
      if (!ok) { store.deleteEvidence(evidenceDel[2]); return sendJson(res, 200, { ok: true }); }
      return sendJson(res, 200, { ok: true });
    }
    const attachmentMatch = path.match(/^\/api\/tasks\/([^/]+)\/attachments\/([^/]+)$/);
    if (attachmentMatch && method === 'GET') {
      try {
        const p = files.resolvePath(attachmentMatch[1], attachmentMatch[2]);
        const ext = extname(p).toLowerCase();
        const data = readFileSync(p);
        res.writeHead(200, { 'Content-Type': MIME[ext] ?? 'application/octet-stream', 'Cache-Control': 'no-store' });
        return res.end(data);
      } catch (e: any) { return sendError(res, 404, e.message); }
    }

    return sendError(res, 404, 'Not found');
  } catch (err: any) {
    return sendError(res, 400, err?.message ?? 'Error');
  }
});

server.listen(port, () => {
  console.log(`EvidenceBoard web UI on http://localhost:${port}`);
  console.log(`Data directory: ${dataDir}`);
});
