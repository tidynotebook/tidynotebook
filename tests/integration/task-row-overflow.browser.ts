import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import test from 'node:test';
import { promisify } from 'node:util';
import {
  configureClient,
  createTask,
  getAccount,
  listWorkspaces,
  signInWithPassword,
} from '@notesapp/api-client';
import { startLocalApplication } from './support/dev-app.ts';

const run = promisify(execFile);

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

await test('long task text stays in the list column', async (t) => {
  const session = `task-overflow-${randomUUID()}`;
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
  const cookies = signed.response.headers
    .getSetCookie()
    .map((value) => value.split(';')[0] ?? '')
    .filter((value) => value && !value.endsWith('='));
  assert.ok(cookies.length);
  const headers = { origin, cookie: cookies.join('; ') };
  const account = await getAccount({ headers });
  assert.ok(account.data);
  const { accountId } = account.data;
  const workspaces = await listWorkspaces({ headers });
  const workspaceId = workspaces.data?.workspaces[0]?.workspaceId;
  assert.ok(workspaceId);

  const title = 'SampleInventoryCode'.repeat(18);
  const description = 'Check the sample parts before packing the kit. '
    .repeat(12)
    .trim();
  const hostname =
    Array(4).fill('sampleequipmentchecklistforworkshops').join('.') +
    '.example.test';
  const created = await createTask({
    headers,
    path: { workspaceId },
    body: {
      mutationId: randomUUID(),
      deviceId: 'task-overflow-test',
      id: randomUUID(),
      occurrenceId: randomUUID(),
      position: randomUUID(),
      title,
      description,
      due: { date: '2020-01-01', time: '13:00' },
      priority: 1,
      assigneeId: accountId,
      reminders: [{ kind: 'relative', id: randomUUID(), minutes: 15 }],
      source: { url: `https://${hostname}/samples` },
    },
  });
  assert.equal(created.data?.kind, 'applied', JSON.stringify(created.error));

  t.after(async () => {
    await browser('close');
  });
  await browser('set', 'viewport', '1000', '740', '2');
  await browser('set', 'media', 'dark');
  for (const cookie of cookies) {
    const separator = cookie.indexOf('=');
    await browser(
      'cookies',
      'set',
      cookie.slice(0, separator),
      cookie.slice(separator + 1),
      '--url',
      origin,
      '--path',
      '/',
      '--http-only',
    );
  }
  const today = `${origin}/w/${workspaceId}/tasks/today`;
  await browser('open', today);
  try {
    await browser('wait', '--timeout', '8000', '[data-task-list-row]');
  } catch (error) {
    throw new Error(await browser('snapshot', '-i'), { cause: error });
  }
  for (const width of [1000, 768, 390]) {
    if (width === 390) {
      await browser('set', 'device', 'iPhone 12');
      await browser('open', today);
      await browser('wait', '--timeout', '8000', '[data-task-list-row]');
    } else {
      await browser('set', 'viewport', String(width), '740', '2');
    }
    const overflow = await browser(
      'eval',
      `(() => {
      const page = document.documentElement;
      const main = document.querySelector('main');
      const row = main.querySelector('[data-task-row]');
      const list = row.closest('section');
      const text = row.querySelector('[data-task-list-row]').firstElementChild;
      const [title, description] = text.children;
      const source = Array.from(text.querySelectorAll('span')).find(
        node => node.textContent === ${JSON.stringify(hostname)}
          && node.children.length === 0
      );
      const clipped = node => !!node &&
        getComputedStyle(node).textOverflow === 'ellipsis' && node.scrollWidth > node.clientWidth;
      return {
        page: page.scrollWidth > page.clientWidth,
        main: main.scrollWidth > main.clientWidth,
        row: row.getBoundingClientRect().right > list.getBoundingClientRect().right,
        titleClipped: clipped(title),
        descriptionClipped: clipped(description),
        sourceClipped: clipped(source),
      };
    })()`,
    );
    assert.deepEqual(
      JSON.parse(overflow),
      {
        page: false,
        main: false,
        row: false,
        titleClipped: true,
        descriptionClipped: true,
        sourceClipped: true,
      },
      `Task row at ${String(width)} px`,
    );
  }
});
