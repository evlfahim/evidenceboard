export const workspace = {
  workspaceFolders: [{ uri: { fsPath: '/tmp/fake-ws' } }],
  getConfiguration: () => ({ get: (_k: string, d?: any) => d })
};
export const env = {
  appRoot: '/tmp/app',
  openExternal: async () => true
};
export const window = {
  showInformationMessage: () => {},
  showErrorMessage: () => {},
  showQuickPick: async () => undefined,
  activeTextEditor: undefined,
  activeNotebookEditor: undefined
};
export const Uri = { parse: (s: string) => ({ toString: () => s, fsPath: s }) };
export const commands = { registerCommand: () => ({ dispose: () => {} }) };
