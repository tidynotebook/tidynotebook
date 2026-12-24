/**
 * The rules that move the lease from a page that ended to another tab.
 *
 * Two tabs must never send at the same time, and a page that the browser only
 * paused must not send after another tab took its lease.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { FakeStore } from '../test-data/fake-store.ts';
import {
  createLeaseKeeper,
  goneOwnerWaitMs,
  type LeaseKeeper,
} from './lease-keeper.ts';

const ttlMs = 30_000;
const checkMs = ttlMs / 3;

type Page = { readonly id: string; paused: boolean; ended: boolean };

/** One browser with one store, one clock and the locks of its pages. */
class Browser {
  /** The time that passed, which no change of the clock moves. */
  passed = 0;
  store = new FakeStore();
  hasLocks = true;
  readonly locks = new Set<string>();
  readonly timers: { at: number; run: () => void; page: Page | null }[] = [];

  constructor() {
    this.store.nowMs = 1_000_000;
  }

  open(id: string): { keeper: LeaseKeeper; page: Page } {
    const page: Page = { id, paused: false, ended: false };
    if (this.hasLocks) this.locks.add(id);
    const keeper = createLeaseKeeper(this.store, {
      ownerId: id,
      ttlMs,
      clock: () => this.store.nowMs,
      schedule: (ms, run) => {
        const timer = { at: this.passed + ms, run, page };
        this.timers.push(timer);
        return () => this.drop(timer);
      },
      isOpen: this.hasLocks
        ? (owner) => Promise.resolve(this.locks.has(owner))
        : undefined,
    });
    keeper.start();
    return { keeper, page };
  }

  /** Ends a page with no time to give anything back. */
  end(page: Page): void {
    page.ended = true;
    this.locks.delete(page.id);
  }

  async advance(ms: number): Promise<void> {
    const end = this.passed + ms;
    for (;;) {
      await settle();
      const next = this.timers
        .filter(({ at, page }) => at <= end && !page?.paused && !page?.ended)
        .sort((a, b) => a.at - b.at)[0];
      if (next === undefined) break;
      this.drop(next);
      this.pass(Math.max(next.at, this.passed));
      next.run();
    }
    this.pass(end);
    await settle();
  }

  private pass(to: number): void {
    this.store.nowMs += to - this.passed;
    this.passed = to;
  }

  private drop(timer: (typeof this.timers)[number]): void {
    const index = this.timers.indexOf(timer);
    if (index !== -1) this.timers.splice(index, 1);
  }
}

async function settle(): Promise<void> {
  for (let turn = 0; turn < 30; turn += 1) await Promise.resolve();
}

/** A browser whose first tab holds the lease and whose second tab waits. */
async function twoTabs(browser = new Browser()) {
  const first = browser.open('first');
  await browser.advance(0);
  const second = browser.open('second');
  await browser.advance(0);
  assert.deepEqual([first.keeper.held(), second.keeper.held()], [true, false]);
  return { browser, first, second };
}

await test('a tab that waits takes the lease of a page that said goodbye', async () => {
  const { browser, first, second } = await twoTabs();
  browser.end(first.page);
  second.keeper.look();
  await browser.advance(goneOwnerWaitMs);
  assert.equal(second.keeper.held(), false);
  await browser.advance(500);
  assert.equal(await second.keeper.gate.hold(), true);
});

await test('a tab that waits takes the lease of a page that crashed', async () => {
  const { browser, first, second } = await twoTabs();
  browser.end(first.page);
  await browser.advance(checkMs + goneOwnerWaitMs);
  assert.equal(await second.keeper.gate.hold(), true);
});

await test('a new tab takes the lease of a page that ended before it', async () => {
  const browser = new Browser();
  const { page } = browser.open('first');
  await browser.advance(0);
  browser.end(page);
  const { keeper } = browser.open('second');
  await browser.advance(goneOwnerWaitMs);
  assert.equal(await keeper.gate.hold(), true);
});

await test('a goodbye of a page that is still open moves nothing', async () => {
  const { browser, first, second } = await twoTabs();
  second.keeper.look();
  await browser.advance(ttlMs * 3);
  assert.equal(await second.keeper.gate.hold(), false);
  assert.equal(await first.keeper.gate.hold(), true);
});

await test('a reload keeps the lease', async () => {
  const { browser, first, second } = await twoTabs();
  browser.end(first.page);
  second.keeper.look();
  await browser.advance(400);
  const again = browser.open('first');
  await browser.advance(ttlMs);
  assert.equal(await again.keeper.gate.hold(), true);
  assert.equal(await second.keeper.gate.hold(), false);
});

await test('a second reload gets the whole wait again', async () => {
  const { browser, first, second } = await twoTabs();
  browser.end(first.page);
  second.keeper.look();
  await browser.advance(400);
  const again = browser.open('first');
  await browser.advance(goneOwnerWaitMs - 200);
  browser.end(again.page);
  await browser.advance(400);
  const last = browser.open('first');
  await browser.advance(ttlMs);
  assert.equal(await last.keeper.gate.hold(), true);
  assert.equal(await second.keeper.gate.hold(), false);
});

await test('a goodbye does not shorten the wait', async () => {
  const { browser, first, second } = await twoTabs();
  browser.end(first.page);
  second.keeper.look();
  await browser.advance(400);
  second.keeper.look();
  await browser.advance(goneOwnerWaitMs - 400);
  assert.equal(second.keeper.held(), false);
});

await test('a page that comes back between the look and the take keeps the lease', async () => {
  const { browser, first, second } = await twoTabs();
  browser.end(first.page);
  const { store } = browser;
  const { acquireLease } = store;
  // The page comes back just before the store runs the take.
  store.acquireLease = (ownerId, expiresAt, options) => {
    if (options?.from !== undefined)
      store.lease = {
        ownerId: 'first',
        expiresAt: store.nowMs + ttlMs,
        provable: true,
      };
    return acquireLease.call(store, ownerId, expiresAt, options);
  };
  second.keeper.look();
  await browser.advance(goneOwnerWaitMs + 500);
  assert.equal(await second.keeper.gate.hold(), false);
  assert.equal(store.lease?.ownerId, 'first');
});

await test('a slow reload loses the lease and does not send', async () => {
  const { browser, first, second } = await twoTabs();
  browser.end(first.page);
  second.keeper.look();
  await browser.advance(goneOwnerWaitMs + 500);
  const again = browser.open('first');
  await browser.advance(0);
  assert.equal(await second.keeper.gate.hold(), true);
  assert.equal(await again.keeper.gate.hold(), false);
});

await test('of two tabs that wait, one takes the lease', async () => {
  const { browser, first, second } = await twoTabs();
  const third = browser.open('third');
  await browser.advance(0);
  browser.end(first.page);
  second.keeper.look();
  third.keeper.look();
  await browser.advance(goneOwnerWaitMs + 500);
  assert.deepEqual([second.keeper.held(), third.keeper.held()], [true, false]);
  await browser.advance(ttlMs * 3);
  assert.deepEqual([second.keeper.held(), third.keeper.held()], [true, false]);
});

await test('a paused page keeps the lease until its end time, and not after', async () => {
  const { browser, first, second } = await twoTabs();
  first.page.paused = true;
  await browser.advance(ttlMs - 1);
  assert.equal(second.keeper.held(), false);
  await browser.advance(checkMs);
  assert.equal(second.keeper.held(), true);
  // The page runs again, and its timers did not run yet.
  assert.equal(first.keeper.held(), true);
  assert.equal(await first.keeper.gate.hold(), false);
  assert.equal(first.keeper.held(), false);
});

await test('a paused page that no other tab replaced sends again at once', async () => {
  const browser = new Browser();
  const { keeper, page } = browser.open('first');
  await browser.advance(0);
  page.paused = true;
  await browser.advance(ttlMs * 10);
  const answers = await Promise.all([keeper.gate.hold(), keeper.gate.hold()]);
  assert.deepEqual(answers, [true, true]);
  // The lease runs again before the page sends, so no other tab can take it.
  assert.equal(browser.store.lease?.expiresAt, browser.store.nowMs + ttlMs);
  assert.equal(browser.timers.length, 1);
});

await test('a page that stops its lease sends nothing more', async () => {
  const browser = new Browser();
  const { keeper } = browser.open('first');
  await browser.advance(0);
  const stopped = keeper.stop();
  assert.equal(await keeper.gate.hold(), false);
  await stopped;
  assert.equal(browser.store.lease, null);
});

await test('without locks, the lease of a page that ended lasts until its end time', async () => {
  const browser = new Browser();
  browser.hasLocks = false;
  const { first, second } = await twoTabs(browser);
  browser.end(first.page);
  second.keeper.look();
  await browser.advance(ttlMs - 1);
  assert.equal(second.keeper.held(), false);
  await browser.advance(checkMs);
  assert.equal(second.keeper.held(), true);
});

await test('a tab with no lock says so, and keeps its lease', async () => {
  const { browser, first, second } = await twoTabs();
  browser.end(first.page);
  await browser.advance(checkMs + goneOwnerWaitMs);
  assert.equal(second.keeper.held(), true);
  // This tab could not get a lock, so a free lock proves nothing about it.
  browser.end(second.page);
  await browser.advance(ttlMs);
  const bare = browser.open('bare');
  browser.locks.delete('bare');
  await browser.advance(0);
  assert.equal(browser.store.lease?.provable, false);
  const other = browser.open('other');
  await browser.advance(ttlMs * 3);
  assert.deepEqual([bare.keeper.held(), other.keeper.held()], [true, false]);
});

for (const jumpMs of [-3_600_000, -40_000, 40_000, 3_600_000])
  await test(`a clock that jumps by ${String(jumpMs / 1000)} s gives the lease to one tab`, async () => {
    const { browser, first, second } = await twoTabs();
    const both = async (): Promise<number> => {
      const holds = [
        await first.keeper.gate.hold(),
        await second.keeper.gate.hold(),
      ];
      return holds.filter(Boolean).length;
    };
    for (const paused of [false, true]) {
      first.page.paused = paused;
      browser.store.nowMs += jumpMs;
      for (let step = 0; step < 12; step += 1) {
        assert.ok((await both()) <= 1, `step ${String(step)}`);
        await browser.advance(3_000);
      }
      browser.store.nowMs -= jumpMs;
      for (let step = 0; step < 12; step += 1) {
        assert.ok((await both()) <= 1, `back, step ${String(step)}`);
        await browser.advance(3_000);
      }
    }
    first.page.paused = false;
    await browser.advance(ttlMs);
    assert.equal(await both(), 1);
  });

await test('a paused page sends nothing when the clock jumps forward and back', async () => {
  const { browser, first, second } = await twoTabs();
  first.page.paused = true;
  browser.store.nowMs += 60_000;
  await browser.advance(checkMs);
  assert.equal(second.keeper.held(), true);
  browser.store.nowMs -= 60_000;
  // The end time that the paused page knows is in the future again.
  assert.equal(await first.keeper.gate.hold(), false);
  assert.equal(await second.keeper.gate.hold(), true);
});

await test('a clock that jumps back does not keep the lease of a page that ended', async () => {
  const { browser, first, second } = await twoTabs();
  browser.store.nowMs -= 3_600_000;
  browser.end(first.page);
  second.keeper.look();
  await browser.advance(goneOwnerWaitMs + 500);
  assert.equal(await second.keeper.gate.hold(), true);
});
