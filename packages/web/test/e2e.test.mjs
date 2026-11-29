import { test, before, after } from 'node:test';
import assert from 'node:assert';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const webRoot = join(__dirname, '..');
const port = 14000 + Math.floor(Math.random() * 1000);
const dataDir = mkdtempSync(join(tmpdir(), 'evidenceboard-e2e-'));
const base = `http://127.0.0.1:${port}`;
let server;

async function api(path, opts = {}) {
  const res = await fetch(base + path, {
    ...opts,
    headers: { 'Content-Type': 'application/json', ...(opts.headers ?? {}) }
  });
  const text = await res.text();
  let body; try { body = JSON.parse(text); } catch { body = text; }
  return { status: res.status, body };
}

before(async () => {
  server = spawn(process.execPath, ['--experimental-strip-types', 'src/server.ts'], {
    cwd: webRoot,
    env: { ...process.env, PORT: String(port), EVIDENCEBOARD_DATA: dataDir },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  server.stderr.on('data', d => process.stderr.write(d));
  // wait for server to accept connections
  const deadline = Date.now() + 20000;
  for (;;) {
    try {
      const res = await fetch(base + '/api/board');
      if (res.ok) return;
    } catch {}
    if (Date.now() > deadline) throw new Error('server did not start');
    await new Promise(r => setTimeout(r, 200));
  }
});

after(() => {
  server?.kill('SIGTERM');
  rmSync(dataDir, { recursive: true, force: true });
});

test('board flow: create task -> attach evidence -> mark done', async () => {
  // 1. board loads
  const boardRes = await api('/api/board');
  assert.equal(boardRes.status, 200);
  assert.ok(boardRes.body.board);
  assert.ok(boardRes.body.columns.length >= 3);
  const doneCol = boardRes.body.columns.find(c => c.kind === 'done');
  assert.ok(doneCol, 'done column exists');

  // 2. create task
  const create = await api('/api/tasks', { method: 'POST', body: JSON.stringify({ title: 'E2E task', description: 'created by e2e' }) });
  assert.equal(create.status, 201);
  const task = create.body;
  assert.ok(task.id);
  assert.equal(task.title, 'E2E task');

  // 3. attach a note evidence
  const note = await api(`/api/tasks/${task.id}/evidence`, { method: 'POST', body: JSON.stringify({ type: 'note', title: 'Progress note', content: 'did the work' }) });
  assert.equal(note.status, 201);
  assert.equal(note.body.type, 'note');

  // 4. attach a log evidence
  const log = await api(`/api/tasks/${task.id}/evidence`, { method: 'POST', body: JSON.stringify({ type: 'log', title: 'Build log', content: 'build ok' }) });
  assert.equal(log.status, 201);

  // 5. fetch task detail: evidence timeline shows both
  const detail = await api(`/api/tasks/${task.id}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.body.evidence.length, 2);
  assert.deepEqual(detail.body.evidence.map(e => e.type).sort(), ['log', 'note']);

  // 6. mark done (move to done column)
  const move = await api(`/api/tasks/${task.id}/move`, { method: 'POST', body: JSON.stringify({ columnId: doneCol.id }) });
  assert.equal(move.status, 200);
  assert.equal(move.body.columnId, doneCol.id);

  // 7. board reflects the move
  const board2 = await api('/api/board');
  const moved = board2.body.tasks.find(t => t.id === task.id);
  assert.equal(moved.columnId, doneCol.id);

  // 8. export includes the task with evidence
  const res = await fetch(base + '/api/export');
  assert.equal(res.status, 200);
  const exported = await res.json();
  const exportedTask = exported.tasks.find(t => t.title === 'E2E task');
  assert.ok(exportedTask);
  assert.equal(exportedTask.evidence.length, 2);

  // 9. cleanup
  const del = await api(`/api/tasks/${task.id}`, { method: 'DELETE' });
  assert.equal(del.status, 200);
});

test('search/filter endpoint works', async () => {
  const res = await api('/api/filters');
  assert.equal(res.status, 200);
  assert.ok(Array.isArray(res.body.repos));
  assert.ok(Array.isArray(res.body.evidenceTypes));
});

test('screenshot evidence writes a file and raw attachment is served', async () => {
  const create = await api('/api/tasks', { method: 'POST', body: JSON.stringify({ title: 'Screenshot task' }) });
  const task = create.body;
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
  const shot = await api(`/api/tasks/${task.id}/evidence`, { method: 'POST', body: JSON.stringify({ type: 'screenshot', title: 'Shot', filename: 'shot.png', encoding: 'base64', content: png.toString('base64') }) });
  assert.equal(shot.status, 201);
  assert.equal(shot.body.type, 'screenshot');
  assert.ok(shot.body.filePath, 'screenshot has filePath');

  const res = await fetch(base + `/api/tasks/${task.id}/attachments/${shot.body.id}`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type') ?? '', /image\/png/);
  const buf = Buffer.from(await res.arrayBuffer());
  assert.deepEqual(buf, png);

  await api(`/api/tasks/${task.id}`, { method: 'DELETE' });
});
