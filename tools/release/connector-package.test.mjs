import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import mcp from '../../integrations/tidy-notebook/mcp.json' with { type: 'json' };

const script = fileURLToPath(
  new URL('./connector-package.mjs', import.meta.url),
);

await test('the committed Claude package uses the shared connector metadata', () => {
  execFileSync(process.execPath, [script, '--check']);
});

await test('the OpenAI package declares dynamic registration and the production OAuth endpoints', () => {
  const { auth } = mcp.mcpServers['tidy-notebook'].extensions['com.openai'];
  assert.equal(
    auth.authorizationUrl,
    'https://app.tidynotebook.com/api/auth/oauth2/authorize',
  );
  assert.equal(
    auth.tokenUrl,
    'https://app.tidynotebook.com/api/auth/oauth2/token',
  );
  assert.equal(
    auth.registrationUrl,
    'https://app.tidynotebook.com/api/auth/oauth2/register',
  );
  assert.deepEqual(auth.client, { mode: 'dcr' });
  assert.deepEqual(auth.baseScopes, ['notes:read', 'tasks:read']);
  assert.deepEqual(auth.defaultScopes, [
    'notes:write',
    'tasks:write',
    'offline_access',
  ]);
});

await test('both local clients use the requested address and the same skill and icons', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'tidynotebook-plugin-'));
  const output = join(directory, 'tidy-notebook');
  const url = 'http://127.0.0.1:40321/mcp';
  try {
    execFileSync(process.execPath, [script, '--local', output, url]);
    assert.deepEqual(
      JSON.parse(await readFile(join(output, '.mcp.json'), 'utf8')),
      {
        mcpServers: { 'tidy-notebook': { type: 'http', url } },
      },
    );
    assert.deepEqual(
      JSON.parse(await readFile(join(output, 'mcp.json'), 'utf8')),
      {
        $schema: 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json',
        mcpServers: { 'tidy-notebook': { type: 'streamable-http', url } },
      },
    );
    for (const file of [
      'assets/notebook-light.png',
      'assets/notebook-dark.png',
      'skills/tidy-notebook/SKILL.md',
    ]) {
      assert.deepEqual(
        await readFile(join(output, file)),
        await readFile(
          new URL(`../../integrations/tidy-notebook/${file}`, import.meta.url),
        ),
      );
    }
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
