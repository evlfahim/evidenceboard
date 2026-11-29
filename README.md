# EvidenceBoard

**A local-first task board where every task carries its proof — commits, screenshots, notes and logs — so "done" is verifiable, not just a checkbox.**

Generic kanban shows *what* is done. EvidenceBoard shows *why* it is done.

![EvidenceBoard desktop screenshot](docs/screenshots/desktop.png)

![EvidenceBoard mobile screenshot](docs/screenshots/mobile.png)

## Why it's better

| Tool | What it shows | What's missing |
| ---- | ------------- | -------------- |
| Trello / Linear (generic kanban) | What is done | No proof attached to the task |
| Actual Budget | Money, not work | No task-to-evidence linkage |
| Peach | Media metadata | No task-to-evidence linkage |
| Polars / local-first workspaces | Context | No verifiable completion evidence |
| **EvidenceBoard** | **What is done + why it is done** | — |

Every task carries an evidence timeline: git commits auto-attached from linked repos, screenshots, notes and logs — so "done" is verifiable, not just a checkbox.

## Features

- Kanban columns (backlog / doing / done) with drag-and-drop
- Auto-attach git commits via `git log` scanning of linked repos (with keyword hints and revision ranges)
- Screenshot / log / note attachments stored as local files with a manifest
- Evidence timeline per task showing why it is done
- Local-first SQLite storage with portable JSON export/import
- VS Code extension that opens the board and links tasks to the current repo
- Search and filter tasks by evidence type, repo, or date
- Offline-first: runs entirely on localhost, no accounts

## Install & run

Requirements: Node.js >= 20 and git (for commit auto-attach).

```sh
npm install
npm run build
npm start --workspace=packages/web
```

Then open http://localhost:4317

Environment variables:

- `PORT` — port to listen on (default `4317`)
- `EVIDENCEBOARD_DATA` — data directory (default `packages/web/data`); holds `evidenceboard.db` and per-task attachment files

## Tests

```sh
npm test            # all workspaces (core vitest + web e2e + extension vitest)
npm run typecheck   # typecheck all workspaces
```

## Repository layout

```
packages/
  core/               @evidenceboard/core — framework-agnostic logic
    src/db.ts         SQLite open/migrate + row mappers
    src/schema.ts     migrations
    src/board.ts      BoardStore: boards, columns, tasks, evidence CRUD + search
    src/git.ts        git repo detection, commit scanning, auto-attach
    src/attachments.ts  EvidenceFiles: screenshots/logs/notes + manifest
    src/export.ts     JSON export/import
  web/                @evidenceboard/web — local web UI + HTTP API
    src/server.ts     Node http server (no framework)
    public/           static UI (index.html, app.js, styles.css)
    test/e2e.test.mjs end-to-end tests (node:test)
  vscode-extension/   evidenceboard — VS Code extension
    src/extension.ts  Open Board / Link Current Repo / Attach Task to File
```

## Web API

Base URL: `http://localhost:4317`

| Method | Path | Description |
| ------ | ---- | ----------- |
| GET | `/api/health` | Liveness check `{ ok: true }` |
| GET | `/api/boards` | List boards + active board id |
| POST | `/api/boards/:id/select` | Set the active board |
| GET | `/api/board` | Board + columns + tasks (supports `query`, `repo`, `type`, `from`, `to` query params) |
| GET | `/api/filters` | Distinct repos and evidence types for filter dropdowns |
| POST | `/api/tasks` | Create task (`{ title, description?, repoPath?, columnId? }`) |
| GET | `/api/tasks/:id` | Task + evidence timeline |
| PATCH | `/api/tasks/:id` | Update task (`{ title?, description?, repoPath?, columnId? }`) |
| DELETE | `/api/tasks/:id` | Delete task |
| POST | `/api/tasks/:id/move` | Move task (`{ columnId }`) |
| POST | `/api/tasks/:id/scan` | Scan linked repo and attach matching commits (`{ repoPath?, hint?, range?, limit? }`). `hint` matches a keyword against commit subject/message; `range` limits to a git revision range (e.g. `HEAD~5..HEAD`). Without `hint`, matching falls back to task title/id. |
| POST | `/api/tasks/:id/evidence` | Add evidence (`{ type: 'note'\|'log'\|'commit'\|'screenshot', ... }`; screenshots accept `filename`, `encoding: 'base64'` and base64 `content`) |
| DELETE | `/api/tasks/:id/evidence/:evidenceId` | Delete evidence |
| GET | `/api/tasks/:id/attachments/:file` | Stream the raw attachment file (correct content-type) |
| GET | `/api/export` | Download portable JSON export |
| POST | `/api/import` | Import a JSON export (creates a new board and selects it) |

Active board is resolved from the `X-Board-Id` header or `?board=<id>` query param; otherwise the server's active board (set via `/api/boards/:id/select` or import).

## VS Code extension

Commands (via Command Palette):

- `EvidenceBoard: Open Board` — checks `/api/health` on the configured port (default 4317) and opens the web UI only if reachable; otherwise shows an error with the start command
- `EvidenceBoard: Link Current Repo` — links the current workspace repo to a task
- `EvidenceBoard: Attach Task to File` — attaches the active file as a note evidence

Settings:

- `evidenceboard.dataDir` — data directory (default `<workspace>/.evidenceboard`)
- `evidenceboard.webPort` — web UI port (default `4317`)

Tests: `npm test --workspace=packages/vscode-extension` (vitest).

Build: `npm run build --workspace=packages/vscode-extension`

## Becoming a plugin

Core logic lives in `@evidenceboard/core`, which is framework-agnostic. Any plugin host (VS Code, a desktop app, a CLI, a web app) can consume it by importing the package and rendering its API.

```ts
import {
  openDatabase, migrate, BoardStore, EvidenceFiles,
  isGitRepo, listCommits, attachCommitsToTask,
  exportBoard, importBoard
} from '@evidenceboard/core';

const db = openDatabase('/path/to/evidenceboard.db');
migrate(db);
const store = new BoardStore(db);
const files = new EvidenceFiles('/path/to/data');

const board = store.listBoards()[0] ?? store.createBoard('My board');
const task = store.createTask(board.id, { title: 'Ship the feature' });

// Auto-attach commits from a linked repo
if (task.repoPath && isGitRepo(task.repoPath)) {
  attachCommitsToTask(store, task.id);
}

// Attach a note
files.attachNote(store, task.id, 'Why done', 'All tests green');

// Export for backup
const json = exportBoard(store, files, board.id);
```

To wrap as a VS Code extension (or any host):

1. Depend on `@evidenceboard/core` (`npm i @evidenceboard/core` or a workspace link).
2. Open a database in your host's data directory and construct `BoardStore` + `EvidenceFiles`.
3. Render tasks/columns from `store.listBoards()` / `store.listColumns()` / `store.listTasks(boardId, { query, repoPath, evidenceType, dateFrom, dateTo })`.
4. Render the evidence timeline from `store.listEvidence(taskId)`; read attachment files via `files.readAttachment(taskId, file)`.
5. Trigger commit auto-attach with `attachCommitsToTask(store, taskId, repoPath?)`.
6. Use `exportBoard` / `importBoard` for portable backups.

The web app and the VS Code extension in this repo are both thin consumers of the core package — copy their `src/` files as reference implementations.

## Data model

- **Board** — id, name, createdAt
- **Column** — boardId, name, kind (`backlog` / `doing` / `done`), position
- **Task** — boardId, columnId, title, description, repoPath, timestamps, doneAt
- **Evidence** — taskId, type (`commit` / `screenshot` / `note` / `log`), title, content, filePath, meta, createdAt

Attachments are stored as files under the data directory (`<dataDir>/tasks/<taskId>/...`) with a manifest; the SQLite database holds the metadata.

## License

MIT
