import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { parseDebugIds, readDebugIds } from './debug-ids.ts';

const id = '3f1c2b4a-5d6e-4f70-8a9b-0c1d2e3f4a5b';

await test('a manifest keeps only script names with a UUID', () => {
  const ids = parseDebugIds(
    JSON.stringify({
      'start-abc.js': id,
      'start-abc.js.map': id,
      '../escape.js': id,
      'other-1.js': 'not-a-uuid',
      'number-1.js': 7,
    }),
  );
  assert.deepEqual([...ids], [['start-abc.js', id]]);
  assert.equal(parseDebugIds('not json').size, 0);
  assert.equal(parseDebugIds('[]').size, 0);
});

await test('the server reads the manifest beside its served directory', async (t) => {
  const dist = await mkdtemp(join(tmpdir(), 'tidynotebook-dist-'));
  t.after(() => rm(dist, { recursive: true, force: true }));
  const web = join(dist, 'web');
  await mkdir(web);
  assert.equal(readDebugIds(web).size, 0);
  assert.equal(readDebugIds(null).size, 0);
  await writeFile(
    join(dist, 'debug-ids.json'),
    JSON.stringify({ 'start-abc.js': id }),
  );
  assert.deepEqual([...readDebugIds(web)], [['start-abc.js', id]]);
});
