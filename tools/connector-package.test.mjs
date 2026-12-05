import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(
  new URL('./connector-package.mjs', import.meta.url),
);

test('the committed Claude package uses the shared connector metadata', () => {
  execFileSync(process.execPath, [script, '--check']);
});

test('both local clients use the requested address and the same skill and icons', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'notesapp-plugin-'));
  const output = join(directory, 'tidy-notebook');
  const url = 'http://127.0.0.1:40321/mcp';
  try {
    execFileSync(process.execPath, [script, '--local', output, url]);
    /** @param {string} path */
    const readMcp = async (path) =>
      JSON.parse(await readFile(join(output, path), 'utf8')).mcpServers[
        'tidy-notebook'
      ];
    assert.deepEqual(await readMcp('.mcp.json'), { type: 'http', url });
    assert.deepEqual(await readMcp('mcp.json'), {
      type: 'streamable-http',
      url,
    });
    for (const file of [
      'assets/notebook-light.png',
      'assets/notebook-dark.png',
      'skills/tidy-notebook/SKILL.md',
    ]) {
      assert.deepEqual(
        await readFile(join(output, file)),
        await readFile(
          new URL(`../integrations/tidy-notebook/${file}`, import.meta.url),
        ),
      );
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
