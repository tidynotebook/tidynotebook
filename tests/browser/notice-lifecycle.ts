import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import {
  configureClient,
  createFile,
  getFile,
  listWorkspaces,
  purgeFiles,
  readSyncNoticesMessage,
  signOut,
  syncNoticesPath,
} from '@tidynotebook/api-client';
import { chromium, type Browser, type Page } from 'playwright-core';
import { syncTabKey } from '../../apps/web/src/pwa/sync-tab.ts';
import { firstSave } from '../support/documents.ts';
import { isRecord } from './browser.ts';
import {
  data,
  email,
  password,
  signIn as signInFixture,
} from './account-fixture.ts';
import { migrationUrl, serverOf } from '../../tools/dev/postgres.ts';
import { databaseOf } from '../../tools/dev/worktree.ts';
import { builtOrigin } from './origin.ts';

const origin = await builtOrigin();
const worktree = resolve('.');
const database = migrationUrl(serverOf(process.env), databaseOf(worktree));
const reconnecting = 'Reconnecting. Your edits are safe on this device.';
const testSessions: { origin: string; cookie: string }[] = [];

function reservations(): Map<string, string> {
  const sql = `
    select r.id, r.expires_at
    from stream_reservations r
    join account_identities i on i.account_id = r.account_id
    join auth_user u on u.id = i.auth_user_id
    where u.email = 'owner@example.com' and r.expires_at > clock_timestamp()
  `;
  const rows = execFileSync('psql', [database, '-Atqc', sql], {
    encoding: 'utf8',
    timeout: 5_000,
  }).trim();
  return new Map(
    rows === ''
      ? []
      : rows.split('\n').map((row) => {
          const [id, expiry] = row.split('|');
          assert.ok(id && expiry);
          return [id, expiry];
        }),
  );
}

function reservationCount(): number {
  return reservations().size;
}

async function signIn(page: Page): Promise<void> {
  page.setDefaultTimeout(10_000);
  await page.goto(`${origin}/login`);
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: /^Account:/ }).waitFor();
  const cookies = await page.context().cookies(origin);
  testSessions.push({
    origin,
    cookie: cookies.map(({ name, value }) => `${name}=${value}`).join('; '),
  });
}

async function expectLive(page: Page): Promise<void> {
  await page.getByRole('textbox', { name: 'Note text' }).waitFor();
  await page.waitForFunction(
    () => document.documentElement.dataset.noticeLive === 'true',
  );
  await page.getByText(reconnecting).waitFor({ state: 'hidden' });
}

async function openCopy(page: Page, url: string): Promise<Page> {
  const [copy] = await Promise.all([
    page.waitForEvent('popup'),
    page.evaluate((address) => {
      window.open(address, '_blank');
    }, url),
  ]);
  copy.setDefaultTimeout(10_000);
  return copy;
}

function observeNotices(page: Page) {
  const stats = { opened: 0, closed: 0, edits: 0 };
  page.on('websocket', (socket) => {
    if (new URL(socket.url()).pathname !== syncNoticesPath) return;
    stats.opened += 1;
    socket.on('close', () => {
      stats.closed += 1;
    });
    socket.on('framereceived', ({ payload }) => {
      if (typeof payload !== 'string') return;
      const message = readSyncNoticesMessage(payload);
      if (message?.kind !== 'noteSync') return;
      stats.edits += 1;
      void page
        .evaluate(() => {
          document.documentElement.dataset.noticeLive = 'true';
        })
        .catch(() => {});
    });
  });
  return stats;
}

async function expectUnclaimedTabIsNotCopied(browser: Browser, note: string) {
  const context = await browser.newContext();
  try {
    const original = await context.newPage();
    observeNotices(original);
    await original.addInitScript(
      ({ key, stored }) => {
        sessionStorage.setItem(key, stored);
        Object.defineProperty(navigator.locks, 'request', {
          value: () => Promise.reject(new Error('Lock request refused.')),
        });
      },
      { key: syncTabKey, stored: randomUUID() },
    );
    await signIn(original);
    await original.goto(note);
    await expectLive(original);
    assert.equal(
      await original.evaluate((key) => sessionStorage.getItem(key), syncTabKey),
      null,
    );
    const copy = await openCopy(original, note);
    observeNotices(copy);
    await expectLive(copy);
    assert.ok(
      await copy.evaluate((key) => sessionStorage.getItem(key), syncTabKey),
    );
    assert.equal(reservationCount(), 2);
  } finally {
    await context.close();
  }
  const deadline = Date.now() + 10_000;
  while (reservationCount() !== 0 && Date.now() < deadline) await delay(20);
  assert.equal(reservationCount(), 0);
  process.stdout.write(
    'An unclaimed tab ID stayed private while its copy opened a second stream.\n',
  );
}

configureClient(origin, undefined);
const headers = await signInFixture(origin);
testSessions.push(headers);
const workspaces = data(await listWorkspaces({ headers })).workspaces;
const personal = workspaces.find((workspace) => workspace.personal);
assert.ok(personal);
const { workspaceId } = personal;
const fileId = randomUUID();
const path = { workspaceId };
const newFileIds: string[] = [];

async function expectNewNotesJoin(browser: Browser, note: string) {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    observeNotices(page);
    const events: string[] = [];
    const rooms = new Map<string, string>();
    const joined = new Set<string>();
    page.on('websocket', (socket) => {
      if (new URL(socket.url()).pathname !== syncNoticesPath) return;
      socket.on('framesent', ({ payload }) => {
        if (typeof payload !== 'string') return;
        const frame: unknown = JSON.parse(payload);
        if (!isRecord(frame)) return;
        if (frame.kind === 'leaveNote') events.push('> leaveNote');
        if (
          frame.kind === 'joinNote' &&
          typeof frame.fileId === 'string' &&
          typeof frame.roomId === 'string'
        ) {
          rooms.set(frame.fileId, frame.roomId);
          events.push('> joinNote');
        }
      });
      socket.on('framereceived', ({ payload }) => {
        if (typeof payload !== 'string') return;
        const message = readSyncNoticesMessage(payload);
        if (message?.kind === 'noteJoined') {
          joined.add(message.roomId);
          events.push('< noteJoined');
        } else if (message?.kind === 'noteStopped') {
          events.push(`< noteStopped:${message.reason}`);
        } else if (message?.kind === 'changed') events.push('< changed');
      });
    });
    await signIn(page);
    await page.goto(note);
    await expectLive(page);

    const changeset = new URL(
      `/api/workspaces/${workspaceId}/changesets`,
      origin,
    ).href;
    for (let index = 1; index <= 3; index += 1) {
      events.length = 0;
      const previous = page.url();
      const upload = Promise.withResolvers<void>();
      await page.route(
        changeset,
        async (route) => {
          await upload.promise;
          await route.continue();
        },
        { times: 1 },
      );
      try {
        await page
          .getByRole('button', { name: 'New note', exact: true })
          .click();
        await page.waitForURL(
          (url) => url.href !== previous && url.pathname.includes('/notes/'),
        );
        const created = new URL(page.url()).pathname.split('/').at(-1);
        assert.ok(created);
        newFileIds.push(created);
        await page.locator(`#notes-path-${created}`).waitFor();
        await page.locator('[data-save-state="syncing"]').waitFor();
        const joinedBeforeUpload = rooms.has(created);
        const reconnectedBeforeUpload = await page
          .getByText(reconnecting)
          .count();
        const response = page.waitForResponse(
          (item) => item.url() === changeset,
        );
        events.push('First upload released');
        upload.resolve();
        assert.ok((await response).ok(), 'The server accepted the new note.');
        events.push('First upload accepted');
        await page
          .locator('body')
          .filter({
            has: page.locator('[data-live-connection="Live"]'),
            hasNotText: reconnecting,
          })
          .waitFor({ timeout: 3_000 })
          .finally(() => {
            process.stdout.write(`New note ${index}: ${events.join(', ')}\n`);
          });
        assert.equal(
          joinedBeforeUpload,
          false,
          'Joining waits for the first upload.',
        );
        assert.equal(
          reconnectedBeforeUpload,
          0,
          'The first upload uses save status.',
        );
        const room = rooms.get(created);
        assert.ok(
          room && joined.has(room),
          'The new note joined its live room.',
        );
        assert.ok(!events.includes('< noteStopped:forbidden'));
      } finally {
        upload.resolve();
      }
    }
  } finally {
    await context.close();
  }
}

async function expectHttpSyncWithoutStream(browser: Browser, note: string) {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  try {
    const page = await context.newPage();
    await page.route(/\/assets\/notice-stream-[^/]+\.js$/, (route) =>
      route.abort(),
    );
    const diagnostic = page.waitForEvent('console', {
      predicate: (message) =>
        message.type() === 'warning' &&
        message.text().includes('web.notices_unavailable'),
    });
    await signIn(page);
    await page.goto(note);
    await diagnostic;
    const editor = page.getByRole('textbox', { name: 'Note text' });
    await editor.press('Control+End');
    await editor.press('Enter');
    const mark = `HTTP edit ${randomUUID()}`;
    await page.keyboard.insertText(mark);
    await editor.getByText(mark).waitFor();

    const read = async () =>
      data(
        await getFile({
          headers,
          path: { workspaceId, fileId },
          query: { content: 'text' },
        }),
      ).head?.text;
    const deadline = Date.now() + 10_000;
    let saved = await read();
    while (!saved?.includes(mark) && Date.now() < deadline) {
      await delay(100);
      saved = await read();
    }
    assert.ok(saved?.includes(mark), 'HTTP saved the edit without notices.');
    assert.equal(reservationCount(), 0);
  } finally {
    await context.close();
  }
  process.stdout.write(
    'A failed notice load logged a warning and HTTP saved the edit.\n',
  );
}

let browser: Browser | undefined;
try {
  data(
    await createFile({
      headers,
      path,
      body: {
        path: `Notice test ${fileId}.md`,
        fileId,
        revisionId: randomUUID(),
        deviceId: randomUUID(),
        mutationId: randomUUID(),
        document: firstSave(
          '# Notice test\n\nThis note is for the stream checks.\n',
        ),
      },
    }),
  );
  browser = await chromium.launch({
    channel: 'chromium',
    ignoreDefaultArgs: ['--disable-back-forward-cache'],
  });
  const note = new URL(`/w/${workspaceId}/notes/${fileId}`, origin);
  await expectNewNotesJoin(browser, note.href);
  await expectHttpSyncWithoutStream(browser, note.href);
  await expectUnclaimedTabIsNotCopied(browser, note.href);
  const context = await browser.newContext();
  await context.addInitScript(
    ({ path, tabKey }) => {
      if (window.opener !== null) {
        const inherited = sessionStorage.getItem(tabKey);
        if (inherited !== null)
          sessionStorage.setItem('notice-inherited-tab-id', inherited);
      }
      let pagehide: PageTransitionEvent | undefined;
      window.addEventListener('pagehide', (event) => {
        pagehide = event;
        document.documentElement.dataset.noticeLive = 'false';
      });
      window.addEventListener('pageshow', (event) => {
        document.documentElement.dataset.noticeRestored = String(
          event.persisted,
        );
      });
      window.WebSocket = class extends WebSocket {
        override close(code?: number, reason?: string): void {
          super.close(code, reason);
          if (
            pagehide?.eventPhase === Event.AT_TARGET &&
            new URL(this.url).pathname === path
          )
            sessionStorage.setItem('notice-closed-at', location.href);
        }
      };
    },
    { path: syncNoticesPath, tabKey: syncTabKey },
  );
  const tab = await context.newPage();
  const notices = observeNotices(tab);

  await signIn(tab);
  await tab.goto(note.href);
  await expectLive(tab);
  const originalId = await tab.evaluate(
    (key) => sessionStorage.getItem(key),
    syncTabKey,
  );
  assert.ok(originalId);
  assert.equal(reservationCount(), 1);
  for (let index = 1; index <= 10; index += 1) {
    const previous = tab.url();
    note.searchParams.set('notice-navigation', String(index));
    await tab.goto(note.href);
    await expectLive(tab);
    assert.equal(
      await tab.evaluate((key) => sessionStorage.getItem(key), syncTabKey),
      originalId,
    );
    assert.equal(
      await tab.evaluate(() => sessionStorage.getItem('notice-closed-at')),
      previous,
      `The stream closed during pagehide for navigation ${index}.`,
    );
    assert.equal(
      reservationCount(),
      1,
      `Reservations after navigation ${index}.`,
    );
  }

  const otherContext = await browser.newContext();
  const writer = await otherContext.newPage();
  await signIn(writer);
  await writer.goto(note.origin + note.pathname);
  const editor = writer.getByRole('textbox', { name: 'Note text' });
  await editor.waitFor();

  // A second app document can evict a cached page through the local store's BroadcastChannel.
  const idlePage = new URL('/health', origin).href;
  await tab.goto(idlePage);
  await tab.goto(note.href);
  await expectLive(tab);
  await tab.goto(idlePage);

  for (const direction of ['back', 'forward']) {
    if (direction === 'back') await tab.goBack({ waitUntil: 'commit' });
    else {
      await tab.goBack({ waitUntil: 'commit' });
      assert.equal(tab.url(), idlePage);
      await tab.goForward({ waitUntil: 'commit' });
    }
    await tab.waitForFunction(
      () => document.documentElement.dataset.noticeRestored === 'true',
    );
    await expectLive(tab);
    const mark = `Live edit ${randomUUID()}`;
    assert.equal(
      await tab.evaluate((key) => sessionStorage.getItem(key), syncTabKey),
      originalId,
    );
    const before = notices.edits;
    await editor.press('Control+Home');
    await writer.keyboard.insertText(mark);
    await editor.press('Enter');
    await editor.getByText(mark).waitFor();
    await tab
      .getByRole('textbox', { name: 'Note text' })
      .getByText(mark)
      .waitFor();
    assert.ok(
      notices.edits > before,
      `A live frame arrived after going ${direction}.`,
    );
    assert.equal(await tab.getByText(reconnecting).count(), 0);
    assert.equal(reservationCount(), 2);
  }
  process.stdout.write(
    'Ten address navigations held one reservation. Live edits reached both restored pages.\n',
  );
  await otherContext.close();
  const copy = await openCopy(tab, note.href);
  const copyNotices = observeNotices(copy);
  await expectLive(copy);
  assert.equal(
    await copy.evaluate(() =>
      sessionStorage.getItem('notice-inherited-tab-id'),
    ),
    originalId,
  );
  const copyId = await copy.evaluate(
    (key) => sessionStorage.getItem(key),
    syncTabKey,
  );
  assert.ok(copyId);
  assert.notEqual(copyId, originalId);
  assert.equal(reservationCount(), 2);

  const copyEditor = copy.getByRole('textbox', { name: 'Note text' });
  const mark = `Copied tab edit ${randomUUID()}`;
  const before = notices.edits;
  await copyEditor.press('Control+Home');
  await copy.keyboard.insertText(mark);
  await copyEditor.press('Enter');
  await copyEditor.getByText(mark).waitFor();
  await tab
    .getByRole('textbox', { name: 'Note text' })
    .getByText(mark)
    .waitFor();
  const frameDeadline = Date.now() + 10_000;
  while (notices.edits === before && Date.now() < frameDeadline)
    await delay(25);
  assert.ok(notices.edits > before, 'The original tab received a live frame.');

  const connections = [notices, copyNotices].map(({ opened, closed }) => [
    opened,
    closed,
  ]);
  const observed = [...reservations()].map(([id, expiry]) => ({
    id,
    expiry,
    renewals: 0,
  }));
  assert.equal(observed.length, 2);
  const heartbeatDeadline = Date.now() + 150_000;
  while (observed.some((entry) => entry.renewals < 4)) {
    assert.ok(
      Date.now() < heartbeatDeadline,
      'Both reservations must renew four times.',
    );
    await delay(1_000);
    assert.deepEqual(
      [notices, copyNotices].map(({ opened, closed }) => [opened, closed]),
      connections,
      'Both tabs kept their streams during renewal.',
    );
    const current = reservations();
    assert.equal(current.size, 2);
    for (const entry of observed) {
      const expiry = current.get(entry.id);
      assert.ok(expiry, 'A reservation disappeared during renewal.');
      if (expiry !== entry.expiry) {
        entry.expiry = expiry;
        entry.renewals += 1;
      }
    }
  }
  await Promise.all([expectLive(tab), expectLive(copy)]);
  assert.equal(reservationCount(), 2);
  process.stdout.write(
    'The copied tab used its own stream and both stayed live over four heartbeats.\n',
  );
} finally {
  try {
    await browser?.close();
  } finally {
    try {
      data(
        await purgeFiles({
          headers,
          path,
          body: { mutationId: randomUUID(), fileIds: [fileId, ...newFileIds] },
        }),
      );
    } finally {
      await Promise.all(
        testSessions.map(async (session) => {
          data(await signOut({ headers: session, body: {} }));
        }),
      );
    }
  }
}
