# Changelog

## 0.1.0

Initial release.

- Kanban columns (backlog / doing / done) with drag-and-drop
- Auto-attach git commits via `git log` scanning of linked repos (keyword hints and revision ranges)
- Screenshot / log / note attachments stored as local files with a manifest
- Evidence timeline per task showing why it is done
- Local-first SQLite storage with portable JSON export/import
- Board list/switch endpoints; UI and API resolve the active board dynamically
- Search and filter tasks by evidence type, repo, or date
- VS Code extension: Open Board (with health check), Link Current Repo, Attach Task to File
- Web UI + HTTP API (no framework), offline-first, no accounts
