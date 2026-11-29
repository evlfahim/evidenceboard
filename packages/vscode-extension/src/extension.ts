import * as vscode from 'vscode';
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { checkServer, healthUrl, boardUrl } from './server-check.js';

type Core = typeof import('@evidenceboard/core');

async function loadCore(): Promise<Core> {
  return await import('@evidenceboard/core');
}

function workspaceRoot(): string | undefined {
  const folder = vscode.workspace.workspaceFolders?.[0];
  return folder?.uri.fsPath;
}

function dataDir(): string {
  const cfg = vscode.workspace.getConfiguration('evidenceboard');
  const configured = cfg.get<string>('dataDir');
  if (configured) return configured;
  const root = workspaceRoot();
  const base = root ?? vscode.env.appRoot ?? process.cwd();
  return join(base, '.evidenceboard');
}

async function getStore() {
  const core = await loadCore();
  const dir = dataDir();
  mkdirSync(dir, { recursive: true });
  const db = core.openDatabase(join(dir, 'evidenceboard.db'));
  const store = new core.BoardStore(db);
  const files = new core.EvidenceFiles(dir);
  let board = store.listBoards()[0];
  if (!board) board = store.createBoard('Default');
  return { core, db, store, files, board, dir };
}

async function openBoard() {
  const { board } = await getStore();
  const cfg = vscode.workspace.getConfiguration('evidenceboard');
  const port = cfg.get<number>('webPort', 4317);
  const url = vscode.Uri.parse(boardUrl(port));
  const check = await checkServer(healthUrl(port));
  if (!check.ok) {
    vscode.window.showErrorMessage(
      `EvidenceBoard: web UI is not reachable at ${boardUrl(port)} (${check.error ?? `HTTP ${check.status}`}). Start it with: npm run start -w @evidenceboard/web`
    );
    return;
  }
  await vscode.env.openExternal(url);
  vscode.window.showInformationMessage(`EvidenceBoard: opened board "${board.name}"`);
}

async function linkCurrentRepo() {
  const root = workspaceRoot();
  if (!root) return vscode.window.showErrorMessage('EvidenceBoard: no workspace folder open');
  const core = await loadCore();
  if (!core.isGitRepo(root)) return vscode.window.showErrorMessage('EvidenceBoard: current folder is not a git repository');
  const { store, board } = await getStore();
  const tasks = store.listTasks(board.id, { repoPath: root });
  const items = store.listTasks(board.id).map(t => ({ label: t.title, description: t.repoPath ? `repo: ${t.repoPath}` : 'no repo', task: t }));
  const picked = await vscode.window.showQuickPick(items, { placeHolder: 'Link a task to the current repo' });
  if (!picked) return;
  store.updateTask(picked.task.id, { repoPath: root });
  vscode.window.showInformationMessage(`EvidenceBoard: linked "${picked.task.title}" to ${root}`);
}

async function attachTaskToFile() {
  const root = workspaceRoot();
  if (!root) return vscode.window.showErrorMessage('EvidenceBoard: no workspace folder open');
  const editor = vscode.window.activeTextEditor;
  const file = editor?.document.uri.fsPath ?? vscode.window.activeNotebookEditor?.notebook.uri.fsPath;
  if (!file) return vscode.window.showErrorMessage('EvidenceBoard: no active file');
  const { store, files, board } = await getStore();
  const tasks = store.listTasks(board.id);
  const picked = await vscode.window.showQuickPick(
    tasks.map(t => ({ label: t.title, description: t.repoPath ?? undefined, task: t })),
    { placeHolder: 'Attach this file to a task' }
  );
  if (!picked) return;
  const rel = file.startsWith(root) ? file.slice(root.length + 1) : file;
  const title = `File: ${rel}`;
  files.attachNote(store, picked.task.id, title, `Attached from ${rel}`);
  vscode.window.showInformationMessage(`EvidenceBoard: attached ${rel} to "${picked.task.title}"`);
}

export async function activate(context: vscode.ExtensionContext) {
  context.subscriptions.push(
    vscode.commands.registerCommand('evidenceboard.openBoard', () => openBoard().catch(e => vscode.window.showErrorMessage(`EvidenceBoard: ${e.message}`))),
    vscode.commands.registerCommand('evidenceboard.linkCurrentRepo', () => linkCurrentRepo().catch(e => vscode.window.showErrorMessage(`EvidenceBoard: ${e.message}`))),
    vscode.commands.registerCommand('evidenceboard.attachTaskToFile', () => attachTaskToFile().catch(e => vscode.window.showErrorMessage(`EvidenceBoard: ${e.message}`)))
  );
}

export function deactivate() {}
