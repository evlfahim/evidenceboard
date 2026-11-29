# EvidenceBoard

> A local-first task board where every task carries its proof — commits, screenshots, notes and logs — so 'done' is verifiable, not just a checkbox.

Task: EvidenceBoard: local-first task board that auto-attaches commits, screenshots, notes and logs as proof; better than generic kanban by showing why a task is done. #productivity #vscode #web _(idea from Jarvis)_

## Why it is better than what exists
- Generic kanban (Trello/Linear): no proof attached to done tasks
- Actual Budget: shows money but not why work is finished
- Peach: media metadata but no task-to-evidence linkage
- Polars/local-first workspaces: context without verifiable completion evidence

## Features
- Kanban columns (backlog/doing/done) with drag-and-drop
- Auto-attach git commits via `git log` scanning of linked repos
- Screenshot/log/note attachments stored as local files with a manifest
- Evidence timeline per task showing why it is done
- Local-first SQLite storage with portable JSON export/import
- VS Code extension that opens the board and links tasks to the current repo
- Search and filter tasks by evidence type, repo, or date
- Offline-first: runs entirely on localhost, no accounts

## Stack
TypeScript + Node.js, SQLite (better-sqlite3), plain web UI (no heavy framework), VS Code extension API

## Becoming a plugin
Core logic lives in a framework-agnostic `@evidenceboard/core` package (board store, git scanner, evidence manifest); the VS Code extension and the web app both consume it, so the board can be wrapped as a VS Code extension or any other plugin host by importing the core and rendering its API.

## Steps
- [x] 1. Set up repo: npm init, TypeScript, vitest, and a `core` package skeleton
- [x] 2. Define the data model (tasks, columns, evidence items) and migrations in SQLite
- [x] 3. Implement board CRUD API (create/move/update/delete tasks) with tests
- [x] 4. Add git auto-attach: scan a linked repo's commits and attach matching commits to tasks
- [x] 5. Add evidence attachments: screenshots, notes, logs stored as files with a manifest
- [x] 6. Build the web UI: kanban board, task detail view with evidence timeline
- [x] 7. Add search/filter by evidence type, repo, and date
- [x] 8. Implement JSON export/import for portable backups
- [x] 9. Write the VS Code extension: open board command, link current repo, attach task to file
- [x] 10. Add end-to-end tests for board flow (create task -> attach evidence -> mark done)
- [x] 11. Write README with run instructions and plugin-wrapping guide
- [x] 12. Add board list/switch endpoint and make the UI and API resolve the active board dynamically so imported boards are visible and selectable
- [x] 13. Make POST /api/tasks/:id/evidence for screenshots write a file and manifest entry (reuse core attachScreenshot) and return the raw file from /attachments/:file with correct content-type
- [x] 14. Add a commit-match hint (e.g. task title/keyword or explicit commit range) to the scan API and UI so auto-attach is triggerable
- [ ] 15. Add VS Code extension tests and verify the server is reachable before opening the browser, with a clear error if not
