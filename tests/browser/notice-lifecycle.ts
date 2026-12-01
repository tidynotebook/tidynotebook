import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readSyncNoticesMessage, syncNoticesPath } from '@notesapp/api-client';
import { chromium, type Page } from 'playwright-core';

const origin = process.env.UI_AUDIT_ORIGIN ?? 'http://localhost:3000';
const password = process.env.UI_AUDIT_PASSWORD ?? 'Workspace notes test 2026!';
const postgres =
  process.env.NOTICE_TEST_POSTGRES_CONTAINER ?? 'notesapp-local-postgres-1';
const reconnecting = 'Reconnecting. Your edits are safe on this device.';

function reservationCount(): number {
  const sql = `
    select count(*)
    from stream_reservations r
    join account_identities i on i.account_id = r.account_id
    join auth_user u on u.id = i.auth_user_id
    where u.email = 'owner@example.com'
  `;
  return Number(
    execFileSync(
      'docker',
      [
        'exec',
        postgres,
        'psql',
        '-U',
        'postgres',
        '-d',
        'notesapp',
        '-Atqc',
        sql,
      ],
      { encoding: 'utf8', timeout: 5_000 },
    ).trim(),
  );
}

async function signIn(page: Page): Promise<void> {
  page.setDefaultTimeout(10_000);
  await page.goto(`${origin}/login`);
  await page.getByLabel('Email address').fill('owner@example.com');
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await page.getByRole('button', { name: /^Account:/ }).waitFor();
}

async function expectLive(page: Page): Promise<void> {
  await page.getByRole('textbox', { name: 'Note text' }).waitFor();
  await page.waitForFunction(
    () => document.documentElement.dataset.noticeLive === 'true',
  );
  await page.getByText(reconnecting).waitFor({ state: 'hidden' });
}

const browser = await chromium.launch({
  channel: 'chromium',
  ignoreDefaultArgs: ['--disable-back-forward-cache'],
});
try {
  const context = await browser.newContext();
  await context.addInitScript((path) => {
    let pagehide: PageTransitionEvent | undefined;
    window.addEventListener('pagehide', (event) => {
      pagehide = event;
      document.documentElement.dataset.noticeLive = 'false';
    });
    window.addEventListener('pageshow', (event) => {
      document.documentElement.dataset.noticeRestored = String(event.persisted);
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
  }, syncNoticesPath);
  const tab = await context.newPage();
  let received = 0;
  tab.on('websocket', (socket) => {
    if (new URL(socket.url()).pathname !== syncNoticesPath) return;
    socket.on('framereceived', ({ payload }) => {
      if (typeof payload !== 'string') return;
      const message = readSyncNoticesMessage(payload);
      if (message?.kind !== 'noteSync') return;
      received += 1;
      void tab
        .evaluate(() => {
          document.documentElement.dataset.noticeLive = 'true';
        })
        .catch(() => {});
    });
  });

  await signIn(tab);
  await tab.getByRole('button', { name: 'Notes', exact: true }).click();
  await tab.getByRole('link', { name: 'Welcome to tidy notebook' }).click();
  await expectLive(tab);
  const note = new URL(tab.url());
  assert.equal(reservationCount(), 1);
  for (let index = 1; index <= 10; index += 1) {
    const previous = tab.url();
    note.searchParams.set('notice-navigation', String(index));
    await tab.goto(note.href);
    await expectLive(tab);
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
    const before = received;
    await editor.press('Control+Home');
    await writer.keyboard.insertText(mark);
    await editor.press('Enter');
    await editor.getByText(mark).waitFor();
    await tab
      .getByRole('textbox', { name: 'Note text' })
      .getByText(mark)
      .waitFor();
    assert.ok(
      received > before,
      `A live frame arrived after going ${direction}.`,
    );
    assert.equal(await tab.getByText(reconnecting).count(), 0);
    assert.equal(reservationCount(), 2);
  }
  process.stdout.write(
    'Ten address navigations held one reservation. Live edits reached both restored pages.\n',
  );
} finally {
  await browser.close();
}
