const state = { board: null, columns: [], tasks: [], evidence: {}, currentTaskId: null, boardId: localStorage.getItem('eb-board') || null };

async function api(path, opts = {}) {
  const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
  if (state.boardId) headers['X-Board-Id'] = state.boardId;
  const res = await fetch(path, {
    ...opts,
    headers,
    body: opts.body ? JSON.stringify(opts.body) : undefined
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || 'Request failed');
  }
  return res.json();
}

function filterParams() {
  const p = new URLSearchParams();
  const q = document.getElementById('f-query').value.trim();
  const r = document.getElementById('f-repo').value;
  const t = document.getElementById('f-type').value;
  const from = document.getElementById('f-from').value;
  const to = document.getElementById('f-to').value;
  if (q) p.set('query', q); if (r) p.set('repo', r); if (t) p.set('type', t);
  if (from) p.set('from', from + 'T00:00:00.000Z');
  if (to) p.set('to', to + 'T23:59:59.999Z');
  const s = p.toString(); return s ? '?' + s : '';
}

async function loadBoards() {
  const data = await api('/api/boards');
  const sel = document.getElementById('board-select');
  sel.innerHTML = data.boards.map(b => `<option value="${b.id}">${escapeHtml(b.name)}</option>`).join('');
  const active = state.boardId && data.boards.some(b => b.id === state.boardId) ? state.boardId : data.activeId;
  state.boardId = active;
  sel.value = active;
  localStorage.setItem('eb-board', active);
}

async function loadFilters() {
  const data = await api('/api/filters');
  const sel = document.getElementById('f-repo');
  const cur = sel.value;
  sel.innerHTML = '<option value="">All repos</option>' + data.repos.map(r => `<option value="${escapeHtml(r)}">${escapeHtml(r)}</option>`).join('');
  sel.value = cur;
}

async function loadBoard() {
  const data = await api('/api/board' + filterParams());
  state.board = data.board; state.columns = data.columns; state.tasks = data.tasks; state.evidence = data.evidence;
  render();
}

function evidenceCount(taskId) { return (state.evidence[taskId] || []).length; }

function render() {
  const board = document.getElementById('board');
  board.innerHTML = '';
  for (const col of state.columns) {
    const colTasks = state.tasks.filter(t => t.columnId === col.id);
    const colEl = document.createElement('div');
    colEl.className = 'column';
    colEl.dataset.columnId = col.id;
    colEl.innerHTML = `<h2>${col.name} <span class="count">${colTasks.length}</span></h2>`;
    const cards = document.createElement('div');
    cards.className = 'cards';
    cards.dataset.columnId = col.id;
    for (const t of colTasks) cards.appendChild(renderCard(t));
    colEl.appendChild(cards);
    const add = document.createElement('div');
    add.className = 'add-task';
    add.innerHTML = `<input type="text" placeholder="+ Add task" data-col="${col.id}"><button>Add</button>`;
    add.querySelector('button').addEventListener('click', () => addTask(col.id, add.querySelector('input').value));
    add.querySelector('input').addEventListener('keydown', e => { if (e.key === 'Enter') addTask(col.id, e.target.value); });
    colEl.appendChild(add);
    board.appendChild(colEl);
    // drag events
    colEl.addEventListener('dragover', e => { e.preventDefault(); colEl.classList.add('drag-over'); });
    colEl.addEventListener('dragleave', () => colEl.classList.remove('drag-over'));
    colEl.addEventListener('drop', e => { e.preventDefault(); colEl.classList.remove('drag-over'); const id = e.dataTransfer.getData('text/task-id'); if (id) moveTask(id, col.id); });
  }
}

function renderCard(t) {
  const el = document.createElement('div');
  el.className = 'card';
  el.draggable = true;
  el.dataset.taskId = t.id;
  const evCount = evidenceCount(t.id);
  const done = state.columns.find(c => c.id === t.columnId)?.kind === 'done';
  el.innerHTML = `<h3>${escapeHtml(t.title)}</h3>
    <div class="meta">
      <span class="badge ${done ? 'done' : ''}">${done ? 'done' : 'open'}</span>
      <span>${evCount} evidence</span>
      ${t.repoPath ? `<span title="${escapeHtml(t.repoPath)}">${escapeHtml(shortPath(t.repoPath))}</span>` : ''}
    </div>`;
  el.addEventListener('dragstart', e => { e.dataTransfer.setData('text/task-id', t.id); el.classList.add('dragging'); });
  el.addEventListener('dragend', () => el.classList.remove('dragging'));
  el.addEventListener('click', () => openDetail(t.id));
  return el;
}

async function addTask(columnId, title) {
  if (!title || !title.trim()) return;
  await api('/api/tasks', { method: 'POST', body: { title: title.trim(), columnId } });
  await loadBoard();
}

async function moveTask(taskId, columnId) {
  await api(`/api/tasks/${taskId}/move`, { method: 'POST', body: { columnId } });
  await loadBoard();
  if (state.currentTaskId === taskId) openDetail(taskId);
}

function shortPath(p) { const parts = p.split(/[\\\/]/).filter(Boolean); return parts.slice(-2).join('/'); }
function escapeHtml(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

async function openDetail(taskId) {
  state.currentTaskId = taskId;
  const data = await api(`/api/tasks/${taskId}`);
  const t = data.task; const evs = data.evidence;
  const col = state.columns.find(c => c.id === t.columnId);
  const detail = document.getElementById('detail');
  const content = document.getElementById('detail-content');
  content.innerHTML = `
    <h2>${escapeHtml(t.title)}</h2>
    <div class="sub">${escapeHtml(col?.name ?? '')} · created ${new Date(t.createdAt).toLocaleString()}${t.doneAt ? ' · done ' + new Date(t.doneAt).toLocaleString() : ''}</div>
    <textarea id="desc" placeholder="Description">${escapeHtml(t.description)}</textarea>
    <div class="row">
      <button class="btn primary" id="save-desc">Save description</button>
      <button class="btn" id="scan">Scan repo for commits</button>
      <button class="btn danger" id="delete">Delete</button>
    </div>
    <div class="row">
      <label style="font-size:11px;color:var(--muted)">Match hint</label>
      <input id="scan-hint" placeholder="keyword (e.g. auth)" style="flex:1;background:var(--panel2);border:1px solid var(--border);color:var(--text);border-radius:8px;padding:6px 8px;font-size:12px" value="">
      <input id="scan-range" placeholder="range (e.g. HEAD~5..HEAD)" style="flex:1;background:var(--panel2);border:1px solid var(--border);color:var(--text);border-radius:8px;padding:6px 8px;font-size:12px" value="">
    </div>
    <div class="row">
      <label style="font-size:11px;color:var(--muted)">Repo path</label>
      <input id="repo" style="flex:1;background:var(--panel2);border:1px solid var(--border);color:var(--text);border-radius:8px;padding:6px 8px;font-size:12px" value="${escapeHtml(t.repoPath ?? '')}" placeholder="/path/to/repo">
      <button class="btn" id="save-repo">Save repo</button>
    </div>
    <div class="timeline">
      <h3>Evidence timeline (${evs.length})</h3>
      <div id="ev-list"></div>
      <div class="add-evidence">
        <select id="ev-type"><option value="note">note</option><option value="log">log</option><option value="commit">commit</option><option value="screenshot">screenshot</option></select>
        <input id="ev-title" placeholder="Title">
        <input id="ev-content" placeholder="Content" style="flex:2">
        <button class="btn primary" id="add-ev">Add</button>
      </div>
    </div>`;
  const list = content.querySelector('#ev-list');
  if (evs.length === 0) list.innerHTML = '<div class="empty">No evidence yet — add a note, log, or scan the repo.</div>';
  for (const e of evs) {
    const div = document.createElement('div');
    div.className = `ev ${e.type}`;
    const body = e.type === 'commit' ? `${e.meta?.shortHash ?? ''} ${e.title}` : (e.content || e.title);
    div.innerHTML = `<div class="ev-head"><span class="ev-title">${escapeHtml(e.title)}</span><span class="ev-time">${new Date(e.createdAt).toLocaleString()}</span></div>
      <div class="ev-type">${e.type}</div>
      <div class="ev-body">${escapeHtml(body)}</div>
      <button class="btn danger" data-del="${e.id}" style="margin-top:6px;padding:2px 8px;font-size:10px">remove</button>`;
    list.appendChild(div);
  }
  list.querySelectorAll('[data-del]').forEach(b => b.addEventListener('click', async () => {
    await api(`/api/tasks/${t.id}/evidence/${b.dataset.del}`, { method: 'DELETE' });
    await loadBoard(); openDetail(t.id);
  }));
  content.querySelector('#save-desc').addEventListener('click', async () => {
    await api(`/api/tasks/${t.id}`, { method: 'PATCH', body: { description: content.querySelector('#desc').value } });
    await loadBoard(); openDetail(t.id);
  });
  content.querySelector('#save-repo').addEventListener('click', async () => {
    await api(`/api/tasks/${t.id}`, { method: 'PATCH', body: { repoPath: content.querySelector('#repo').value || null } });
    await loadBoard(); openDetail(t.id);
  });
  content.querySelector('#scan').addEventListener('click', async () => {
    const repo = content.querySelector('#repo').value || t.repoPath;
    try {
      const hint = content.querySelector('#scan-hint').value.trim();
      const range = content.querySelector('#scan-range').value.trim();
      const r = await api(`/api/tasks/${t.id}/scan`, { method: 'POST', body: { repoPath: repo || undefined, hint: hint || undefined, range: range || undefined } });
      alert(`Scanned: ${r.matched} matched, ${r.attached.length} attached, ${r.skipped} skipped`);
      await loadBoard(); openDetail(t.id);
    } catch (e) { alert(e.message); }
  });
  content.querySelector('#delete').addEventListener('click', async () => {
    if (!confirm('Delete this task?')) return;
    await api(`/api/tasks/${t.id}`, { method: 'DELETE' });
    state.currentTaskId = null;
    document.getElementById('detail').classList.add('hidden');
    await loadBoard();
  });
  content.querySelector('#add-ev').addEventListener('click', async () => {
    const type = content.querySelector('#ev-type').value;
    const title = content.querySelector('#ev-title').value.trim();
    const content_ = content.querySelector('#ev-content').value;
    if (!title && !content_) return;
    await api(`/api/tasks/${t.id}/evidence`, { method: 'POST', body: { type, title: title || type, content: content_ } });
    await loadBoard(); openDetail(t.id);
  });
  detail.classList.remove('hidden');
}

document.getElementById('close-detail').addEventListener('click', () => {
  document.getElementById('detail').classList.add('hidden');
  state.currentTaskId = null;
});
document.getElementById('detail').addEventListener('click', e => {
  if (e.target.id === 'detail') { document.getElementById('detail').classList.add('hidden'); state.currentTaskId = null; }
});

['f-query','f-repo','f-type','f-from','f-to'].forEach(id => {
  document.getElementById(id).addEventListener('input', () => loadBoard());
  document.getElementById(id).addEventListener('change', () => loadBoard());
});
document.getElementById('btn-export').addEventListener('click', async () => {
  const res = await fetch('/api/export');
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = 'evidenceboard-export.json'; a.click();
  URL.revokeObjectURL(url);
});
document.getElementById('btn-import').addEventListener('click', () => document.getElementById('import-file').click());
document.getElementById('import-file').addEventListener('change', async (e) => {
  const file = e.target.files[0]; if (!file) return;
  const text = await file.text();
  try {
    const data = JSON.parse(text);
    const res = await api('/api/import', { method: 'POST', body: data });
    alert('Board imported');
    state.boardId = res.board.id;
    localStorage.setItem('eb-board', state.boardId);
    await loadBoards(); await loadFilters(); await loadBoard();
  } catch (err) { alert('Import failed: ' + err.message); }
  e.target.value = '';
});
document.getElementById('board-select').addEventListener('change', async (e) => {
  state.boardId = e.target.value;
  localStorage.setItem('eb-board', state.boardId);
  await api(`/api/boards/${state.boardId}/select`, { method: 'POST' }).catch(() => {});
  state.currentTaskId = null;
  document.getElementById('detail').classList.add('hidden');
  await loadFilters(); await loadBoard();
});
document.getElementById('f-clear').addEventListener('click', () => {
  ['f-query','f-repo','f-type','f-from','f-to'].forEach(id => document.getElementById(id).value = '');
  loadBoard();
});

loadBoards().then(() => loadFilters()).then(() => loadBoard()).catch(err => console.error(err));
