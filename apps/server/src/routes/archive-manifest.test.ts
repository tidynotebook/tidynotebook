import assert from 'node:assert/strict';
import test from 'node:test';
import {
  manifestEntries,
  manifestPath,
  tasksPath,
  workspaceManifest,
} from './archive-manifest.ts';

await test('import reserves the entries named by the supported workspace format', () => {
  assert.deepEqual(
    [...manifestEntries(workspaceManifest(true))],
    [manifestPath, tasksPath, 'Missing pictures.txt'],
  );
  assert.deepEqual(
    [...manifestEntries(workspaceManifest(false))],
    [manifestPath, 'Missing pictures.txt'],
  );
  for (const manifest of [
    { format: 'other-app', version: 1, entries: [manifestPath, tasksPath] },
    {
      format: 'tidynotebook-workspace',
      version: 2,
      entries: [manifestPath, tasksPath],
    },
    {
      format: 'tidynotebook-workspace',
      version: 1,
      entries: [manifestPath, '.tidynotebook/mine.md'],
    },
    { format: 'tidynotebook-workspace', version: 1, entries: [tasksPath] },
    null,
  ]) {
    assert.deepEqual(
      [...manifestEntries(Buffer.from(JSON.stringify(manifest)))],
      [],
    );
  }
  assert.deepEqual([...manifestEntries(Buffer.from('plain text'))], []);
});
