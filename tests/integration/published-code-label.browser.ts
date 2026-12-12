/**
 * The language label of a published code block stands above the code.
 *
 * The label lies over the top of the card, so the block keeps room for it at
 * the top. A padding rule of the note body that is as specific as the rule of
 * the figure took that room away, and the label covered the first line.
 * `PUBLISHED_CODE_LABEL_OUTPUT` names a folder for screenshots.
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { resolve } from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import {
  configureClient,
  createFile,
  createPublishedLink,
  listWorkspaces,
  signInWithPassword,
} from '@tidynotebook/api-client';
import { startLocalApplication } from './support/dev-app.ts';
import { firstSave } from './support/documents.ts';

const run = promisify(execFile);
const output = process.env.PUBLISHED_CODE_LABEL_OUTPUT;

function freePort(): Promise<number> {
  const socket = createServer();
  return new Promise((resolve, reject) => {
    socket.once('error', reject);
    socket.listen(0, '127.0.0.1', () => {
      const address = socket.address();
      assert.ok(address && typeof address !== 'string');
      socket.close(() => resolve(address.port));
    });
  });
}

/** Each overlap of a label and the first line of its code, as text. */
function labelProblems(): string[] {
  const problems: string[] = [];
  const figures = document.querySelectorAll('main article figure.notes-code');
  if (figures.length === 0) return ['No code block on the page.'];
  for (const figure of figures) {
    const label = figure.querySelector('figcaption.notes-code-label');
    const code = figure.querySelector('pre code');
    const text = code?.firstChild;
    if (label === null || code === null || !text) {
      problems.push('A code block has no label or no code.');
      continue;
    }
    const range = document.createRange();
    range.selectNodeContents(text);
    const line = range.getClientRects()[0];
    const box = label.getBoundingClientRect();
    if (line === undefined || box.bottom > line.top)
      problems.push(
        `The label "${label.textContent}" ends at ${Math.round(box.bottom)} px and the code starts at ${Math.round(line?.top ?? 0)} px.`,
      );
    if (code.querySelector('.notes-code-keyword') === null)
      problems.push(`The ${label.textContent} block has no highlighting.`);
  }
  return problems;
}

await test('the label of a published code block does not cover its code', async (t) => {
  const session = `published-code-label-${randomUUID()}`;
  async function browser(...args: string[]) {
    const { stdout } = await run(
      'agent-browser',
      ['--session', session, ...args],
      { timeout: 30_000 },
    );
    return stdout.trim();
  }

  const { origin, email, password, stop } = await startLocalApplication(
    await freePort(),
    () => {},
  );
  t.after(stop);
  configureClient(origin, undefined);
  const signed = await signInWithPassword({
    headers: { origin },
    body: { email, password },
  });
  assert.equal(signed.response?.status, 200);
  const cookie = signed.response.headers
    .getSetCookie()
    .map((value) => value.split(';')[0] ?? '')
    .filter((value) => value && !value.endsWith('='))
    .join('; ');
  const headers = { origin, cookie };
  const workspaces = await listWorkspaces({ headers });
  const workspaceId = workspaces.data?.workspaces[0]?.workspaceId;
  assert.ok(workspaceId);
  const path = { workspaceId };
  const fileId = randomUUID();
  const created = await createFile({
    headers,
    path,
    body: {
      fileId,
      path: 'Code.md',
      document: firstSave(
        [
          '# Code',
          '```ts\nconst answer = 42;\nexport default answer;\n```',
          '```python\ndef answer():\n    return 42\n```',
        ].join('\n\n'),
      ),
      revisionId: randomUUID(),
      mutationId: randomUUID(),
      deviceId: 'published-code-label-test',
    },
  });
  assert.equal(created.error, undefined, JSON.stringify(created.error));
  const publication = await createPublishedLink({
    headers,
    path,
    body: { scope: { kind: 'note', fileId } },
  });
  assert.ok(publication.data, JSON.stringify(publication.error));

  t.after(async () => {
    await browser('close');
  });
  if (output) mkdirSync(output, { recursive: true });
  const failures: string[] = [];
  for (const width of [360, 390, 768, 1440]) {
    await browser('set', 'viewport', String(width), '900');
    await browser(
      'open',
      new URL(`/published/${publication.data.token}`, origin).href,
    );
    await browser(
      'wait',
      'main article figure.notes-code',
      '--timeout',
      '10000',
    );
    await browser('eval', 'document.fonts.ready.then(() => true)');
    if (output)
      await browser(
        'screenshot',
        resolve(output, `published-code-${width}.png`),
      );
    const problems: unknown = JSON.parse(
      await browser('eval', `(${labelProblems.toString()})()`),
    );
    assert.ok(Array.isArray(problems));
    failures.push(...problems.map((problem) => `${width} px: ${problem}`));
  }
  assert.deepEqual(failures, []);
});
