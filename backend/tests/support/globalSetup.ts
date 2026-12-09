import { resetTestDb } from './resetTestDb.js';

// Fresh schema once per `vitest run`; each test file then truncates + seeds what it needs.
export default async function globalSetup(): Promise<void> {
  await resetTestDb();
}
