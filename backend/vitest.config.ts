import { defineConfig } from 'vitest/config';

// Windows: a lower-case drive letter in the cwd (e.g. VS Code opening "c:\qatra")
// makes Vitest load two copies of itself and every suite fails with
// "Cannot read properties of undefined (reading 'config')". Normalise it.
if (process.platform === 'win32' && /^[a-z]:/.test(process.cwd())) {
  process.chdir(process.cwd()[0]!.toUpperCase() + process.cwd().slice(1));
}

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // Integration tests share one Postgres database: run files sequentially.
    fileParallelism: false,
    setupFiles: ['tests/support/setupEnv.ts'],
    globalSetup: ['tests/support/globalSetup.ts'],
  },
});
