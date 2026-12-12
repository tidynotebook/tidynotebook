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
} from '@tidynotebook/api-client';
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

type Row = {
  lines: number;
  factsGap: number | null;
  lineStep: number | null;
  box: number;
  titleSize: string;
  boxSize: number;
  menu: number;
  inside: boolean;
  boxEdge: number;
  titleGap: number;
  menuEdge: number;
  checkHit: boolean;
  titleHit: boolean;
};

function isLayout(
  value: unknown,
): value is { coarse: boolean; rows: Record<string, Row> } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'coarse' in value &&
    typeof value.coarse === 'boolean' &&
    'rows' in value &&
    typeof value.rows === 'object' &&
    value.rows !== null
  );
}

await test('wrapped task facts stay close and the box stays on the title line and the content edge', async (t) => {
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
  const account = await getAccount({ headers });
  assert.ok(account.data);
  const { accountId } = account.data;
  const workspaces = await listWorkspaces({ headers });
  const workspaceId = workspaces.data?.workspaces[0]?.workspaceId;
  assert.ok(workspaceId);
  const path = { workspaceId };

  async function add(body: {
    title: string;
    priority: 1 | 2 | 3 | 4;
    due: { date: string; time?: string } | null;
    every?: number;
  }) {
    const created = await createTask({
      headers,
      path,
      body: {
        mutationId: randomUUID(),
        deviceId: 'task-wrap-test',
        id: randomUUID(),
        occurrenceId: randomUUID(),
        position: randomUUID(),
        title: body.title,
        due: body.due,
        priority: body.priority,
        assigneeId: accountId,
        ...(body.due &&
          body.every && {
            reminders: [{ kind: 'relative', id: randomUUID(), minutes: 15 }],
            repeat: {
              pattern: { frequency: 'daily' },
              interval: body.every,
              anchor: body.due.date,
            },
          }),
      },
    });
    assert.equal(created.data?.kind, 'applied', JSON.stringify(created.error));
  }
  await add({
    title: 'Wash clothes',
    priority: 2,
    due: { date: '2020-12-10', time: '09:00' },
    every: 2,
  });
  await add({
    title: 'Water plants',
    priority: 3,
    due: { date: '2099-01-05' },
  });
  await add({ title: 'Call the plumber', priority: 4, due: null });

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
  await browser('open', `${origin}/w/${workspaceId}/tasks/assigned-to-me`);
  try {
    await browser('wait', '--timeout', '8000', '[data-task-list-row]');
  } catch (error) {
    throw new Error(await browser('snapshot', '-i'), { cause: error });
  }
  const layout = await browser(
    'eval',
    `(() => {
      const rows = {};
      for (const row of document.querySelectorAll('main [data-task-row]')) {
        const frame = row.getBoundingClientRect();
        const [text] = Array.from(row.children).filter(node => node.matches('[data-ui-layout="stack"]'));
        const title = text.firstElementChild;
        const titleTop = title.getBoundingClientRect().top;
        const titleCenter = titleTop + parseFloat(getComputedStyle(title).lineHeight) / 2;
        const facts = text.children[1];
        const items = facts ? Array.from(facts.children).map(node => node.getBoundingClientRect()) : [];
        const tops = [...new Set(items.map(item => Math.round(item.top)))].sort((a, b) => a - b);
        const center = rect => rect.top + rect.height / 2;
        const box = row.querySelector('button').firstElementChild.getBoundingClientRect();
        const targets = [row.querySelector('button'), row.querySelector('button[aria-label^="Actions for"]')]
          .map(node => node.getBoundingClientRect());
        const menu = row.querySelector('button[aria-label^="Actions for"] svg').getBoundingClientRect();
        const check = row.querySelector('button');
        const titleLeft = title.getBoundingClientRect().left;
        const reach = matchMedia('(pointer: coarse)').matches
          ? parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--spacing-touch-target')) * parseFloat(getComputedStyle(document.documentElement).fontSize)
          : 24;
        const hits = (x, y) => document.elementFromPoint(x, y)?.closest('button') === check;
        const half = reach / 2 - 1;
        rows[title.textContent] = {
          boxEdge: Math.round(box.left - frame.left),
          titleGap: Math.round(titleLeft - box.right),
          menuEdge: Math.round(frame.right - menu.right),
          checkHit: [titleLeft - 1, titleLeft - reach + 1].every(x =>
            [titleCenter - half, titleCenter, titleCenter + half].every(y => hits(x, y))),
          titleHit: hits(titleLeft + 1, titleCenter),
          lines: tops.length,
          factsGap: tops.length ? Math.round(tops[0] - titleTop) : null,
          lineStep: tops.length > 1 ? tops[1] - tops[0] : null,
          titleSize: getComputedStyle(title).fontSize + '/' + getComputedStyle(title).lineHeight,
          boxSize: Math.round(box.width),
          box: Math.round(Math.abs(center(box) - titleCenter)),
          menu: Math.round(Math.abs(center(menu) - titleCenter)),
          inside: titleCenter - reach / 2 >= frame.top - 0.5 && titleCenter + reach / 2 <= frame.bottom + 0.5 &&
            targets.every(rect => rect.top >= frame.top - 0.5 && rect.bottom <= frame.bottom + 0.5),
        };
      }
      return {
        coarse: matchMedia('(pointer: coarse)').matches,
        rows,
      };
    })()`,
  );
  const parsed: unknown = JSON.parse(layout);
  assert.ok(isLayout(parsed), layout);
  const measured = parsed;
  assert.ok(measured.coarse, 'The phone has a coarse pointer');
  const wrapped = measured.rows['Wash clothes'];
  const oneLine = measured.rows['Water plants'];
  const plain = measured.rows['Call the plumber'];
  assert.ok(wrapped && oneLine && plain, layout);
  assert.equal(wrapped.lines, 2, 'The facts wrap at 390 px');
  assert.equal(oneLine.lines, 1, 'The short facts stay on one line');
  assert.equal(plain.lines, 0, 'The plain task has no facts');
  assert.ok(
    wrapped.lineStep !== null && wrapped.lineStep <= 28,
    `The second line of facts is ${String(wrapped.lineStep)} px below the first`,
  );
  assert.equal(
    oneLine.factsGap,
    wrapped.factsGap,
    'The facts start at the same distance from the title in every row',
  );
  for (const [title, row] of Object.entries(measured.rows)) {
    assert.equal(row.titleSize, '16px/24px', `${title}: the title size`);
    assert.equal(row.boxSize, 16, `${title}: the box equals the title size`);
    assert.ok(
      row.box <= 2,
      `${title}: the box is ${row.box} px off the title line`,
    );
    assert.ok(
      row.menu <= 2,
      `${title}: the actions are ${row.menu} px off the title line`,
    );
    assert.ok(row.inside, `${title}: a touch target goes past the row`);
    assert.ok(
      Math.abs(row.boxEdge) <= 1,
      `${title}: the box is ${row.boxEdge} px in from the content edge`,
    );
    // gap-3 of the spacing scale, the same distance as on a desktop.
    assert.equal(row.titleGap, 12, `${title}: the gap after the box`);
    assert.ok(
      Math.abs(row.menuEdge) <= 1,
      `${title}: the actions glyph is ${row.menuEdge} px in from the content edge`,
    );
    assert.ok(row.checkHit, `${title}: the box has a 44 px touch target`);
    assert.ok(!row.titleHit, `${title}: the box target covers the title`);
  }
});
