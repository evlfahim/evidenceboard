import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    alias: { vscode: new URL('./test/mocks/vscode.ts', import.meta.url).pathname }
  }
});
