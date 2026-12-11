import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createServer } from 'node:net';
import test from 'node:test';
import { promisify } from 'node:util';
import {
  configureClient,
  createTask,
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

await test('wrapped task facts stay close and the box stays on the title line', async (t) => {
  const session = `task-wrap-${randomUUID()}`;
  async function browser(...args: string[]) {
    const { stdout } = await run(
      'agent-browser',
      [
        '--session',
        session,
        // A phone reports a coarse pointer and no hover, and the device
        // emulation of a headless Chrome does not.
        '--args',
        '--blink-settings=primaryPointerType=2,availablePointerTypes=2,primaryHoverType=1,availableHoverTypes=1',
        ...args,
      ],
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
  const workspaces = await listWorkspaces({ headers });
  const workspaceId = workspaces.data?.workspaces[0]?.workspaceId;
  assert.ok(workspaceId);

  const due = { date: '2020-12-10', time: '09:00' };
  const created = await createTask({
    headers,
    path: { workspaceId },
    body: {
      mutationId: randomUUID(),
      deviceId: 'task-wrap-test',
      id: randomUUID(),
      occurrenceId: randomUUID(),
      position: randomUUID(),
      title: 'Wash clothes',
      due,
      priority: 2,
      reminders: [{ kind: 'relative', id: randomUUID(), minutes: 15 }],
      repeat: {
        pattern: { frequency: 'daily' },
        interval: 2,
        anchor: due.date,
      },
    },
  });
  assert.equal(created.data?.kind, 'applied', JSON.stringify(created.error));

  t.after(async () => {
    await browser('close');
  });
  await browser('set', 'device', 'iPhone 12');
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
  await browser('open', `${origin}/w/${workspaceId}/tasks/today`);
  try {
    await browser('wait', '--timeout', '8000', '[data-task-list-row]');
  } catch (error) {
    throw new Error(await browser('snapshot', '-i'), { cause: error });
  }
  const layout = await browser(
    'eval',
    `(() => {
      const row = document.querySelector('main [data-task-row]');
      const box = row.querySelector('button').firstElementChild.getBoundingClientRect();
      const title = row.children[1].firstElementChild.getBoundingClientRect();
      const line = parseFloat(getComputedStyle(row.children[1].firstElementChild).lineHeight);
      const priority = Array.from(row.querySelectorAll('span')).find(
        node => node.textContent === 'P2'
      ).getBoundingClientRect();
      const repeat = row.querySelector('button[aria-label^="Repeat"]').getBoundingClientRect();
      return {
        coarse: matchMedia('(pointer: coarse)').matches,
        wrapped: repeat.top > priority.bottom,
        lineStep: Math.round(repeat.top + repeat.height / 2 - (priority.top + priority.height / 2)),
        boxOffset: Math.round(Math.abs(box.top + box.height / 2 - (title.top + line / 2))),
      };
    })()`,
  );
  const measured: {
    coarse: boolean;
    wrapped: boolean;
    lineStep: number;
    boxOffset: number;
  } = JSON.parse(layout);
  const { coarse, wrapped, lineStep, boxOffset } = measured;
  assert.ok(coarse, 'The phone has a coarse pointer');
  assert.ok(wrapped, 'The facts wrap to a second line at 390 px');
  assert.ok(
    lineStep <= 28,
    `The second line of facts is ${lineStep} px below the first`,
  );
  assert.ok(
    boxOffset <= 2,
    `The task box is ${boxOffset} px off the title line`,
  );
});
