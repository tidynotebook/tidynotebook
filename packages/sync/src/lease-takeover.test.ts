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
  /** What the browser answers when a page asks whether another is open. */
  isOpen = (owner: string): Promise<boolean> =>
    Promise.resolve(this.locks.has(owner));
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
      isOpen: this.hasLocks ? (owner) => this.isOpen(owner) : undefined,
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

/** An answer that never comes. */
const silence = (): Promise<never> => new Promise(() => {});

/** An answer that comes when the test gives it. */
function later<T>(): { answer: Promise<T>; give: (value: T) => void } {
  let give: (value: T) => void = () => undefined;
  const answer = new Promise<T>((resolve) => {
    give = resolve;
  });
  return { answer, give };
}

/** What `ask` answered, or `undefined` while it has no answer. */
function answerOf<T>(ask: Promise<T>): { value: T | undefined } {
  const state: { value: T | undefined } = { value: undefined };
  void ask.then((value) => {
    state.value = value;
  });
  return state;
}

/** Counts the tries to take the lease from now on. */
function countTakes(store: FakeStore): { count: number } {
  const acquireLease = store.acquireLease.bind(store);
  const takes = { count: 0 };
  store.acquireLease = (...input) => {
    takes.count += 1;
    return acquireLease.apply(store, input);
  };
  return takes;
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
  const acquireLease = store.acquireLease.bind(store);
  // The page comes back just before the store runs the take.
  store.acquireLease = (ownerId, expiresAt, options) => {
    if (options?.from !== undefined)
      store.lease = {
        ownerId: 'first',
        expiresAt: store.nowMs + ttlMs,
        provable: true,
      };
    return acquireLease(ownerId, expiresAt, options);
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
  assert.equal(keeper.held(), false);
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

for (const [name, answer] of [
  ['fails', () => Promise.reject(new Error('denied'))],
  ['never answers', silence],
] as const) {
  await test(`a browser whose lock query ${name} does not stop the sending`, async () => {
    const browser = new Browser();
    browser.isOpen = answer;
    const first = browser.open('first');
    await browser.advance(2_000);
    assert.equal(await first.keeper.gate.hold(), true);
    assert.equal(browser.store.lease?.provable, false);
    await browser.advance(ttlMs * 4);
    assert.equal(await first.keeper.gate.hold(), true);
    const second = browser.open('second');
    await browser.advance(ttlMs * 2);
    assert.equal(await second.keeper.gate.hold(), false);
    browser.end(first.page);
    await browser.advance(ttlMs + checkMs + 2_000);
    assert.equal(await second.keeper.gate.hold(), true);
  });

  await test(`a query about another tab that ${name} takes no lease`, async () => {
    const { browser, first, second } = await twoTabs();
    const { isOpen } = browser;
    browser.isOpen = answer;
    browser.end(first.page);
    second.keeper.look();
    const takes = countTakes(browser.store);
    await browser.advance(goneOwnerWaitMs + 3_000);
    assert.equal(second.keeper.held(), false);
    // The page counts as open, so the next check comes at the normal time.
    assert.equal(takes.count, 1);
    // The next query works, so the page that ended is found then.
    browser.isOpen = isOpen;
    await browser.advance(checkMs + goneOwnerWaitMs);
    assert.equal(await second.keeper.gate.hold(), true);
  });
}

await test('one lease read with no answer delays the send and does not stop it', async () => {
  const browser = new Browser();
  const { keeper } = browser.open('first');
  await browser.advance(0);
  const { store } = browser;
  const readLeaseState = store.readLeaseState.bind(store);
  store.readLeaseState = silence;
  const hold = answerOf(keeper.gate.hold());
  await browser.advance(4_999);
  assert.equal(hold.value, undefined);
  store.readLeaseState = readLeaseState;
  await browser.advance(1);
  assert.equal(hold.value, true);
});

for (const [name, answer] of [
  ['fails', () => Promise.reject(new Error('The store is closed.'))],
  ['never answers', silence],
] as const)
  await test(`a store whose lease read ${name} gives no right to send`, async () => {
    const browser = new Browser();
    const { keeper } = browser.open('first');
    await browser.advance(0);
    const changes: boolean[] = [];
    keeper.onChange((held) => changes.push(held));
    const { store } = browser;
    const readLeaseState = store.readLeaseState.bind(store);
    store.readLeaseState = answer;
    const hold = answerOf(keeper.gate.hold());
    await browser.advance(10_000);
    assert.equal(hold.value, false);
    store.readLeaseState = readLeaseState;
    await browser.advance(1_000);
    // The engine rests after a refusal, so the keeper must tell it.
    assert.deepEqual(changes.slice(0, 1), [false]);
    assert.equal(changes.at(-1), true);
    assert.equal(await keeper.gate.hold(), true);
  });

await test('a late answer of an old check gives no right to send', async () => {
  const { browser, first, second } = await twoTabs();
  const { store } = browser;
  const acquireLease = store.acquireLease.bind(store);
  const old = later<boolean>();
  store.acquireLease = (ownerId, expiresAt, options) =>
    ownerId === 'first'
      ? old.answer
      : acquireLease(ownerId, expiresAt, options);
  await browser.advance(checkMs + 5_000);
  assert.equal(first.keeper.held(), false);
  store.acquireLease = acquireLease;
  store.lease = {
    ownerId: 'second',
    expiresAt: store.nowMs + ttlMs,
    provable: true,
  };
  await browser.advance(1_000);
  old.give(true);
  await browser.advance(0);
  assert.equal(first.keeper.held(), false);
  assert.equal(await first.keeper.gate.hold(), false);
  await browser.advance(ttlMs);
  assert.deepEqual([first.keeper.held(), second.keeper.held()], [false, true]);
});

await test('a pause during a check costs the tab one second', async () => {
  const browser = new Browser();
  const { keeper, page } = browser.open('first');
  await browser.advance(0);
  const { store } = browser;
  const acquireLease = store.acquireLease.bind(store);
  const slow = later<boolean>();
  store.acquireLease = () => slow.answer;
  await browser.advance(checkMs);
  page.paused = true;
  store.acquireLease = acquireLease;
  await browser.advance(8_000);
  // The end of the limit runs before the answer that was ready.
  page.paused = false;
  await browser.advance(0);
  slow.give(true);
  await browser.advance(999);
  assert.equal(keeper.held(), false);
  await browser.advance(1);
  assert.equal(keeper.held(), true);
  assert.equal(await keeper.gate.hold(), true);
});

await test('a pause during a lease read does not stop the send', async () => {
  const { browser, first, second } = await twoTabs();
  const { store } = browser;
  const readLeaseState = store.readLeaseState.bind(store);
  const slow = later<typeof store.lease>();
  const old = store.lease;
  store.readLeaseState = () => slow.answer;
  const hold = answerOf(first.keeper.gate.hold());
  await browser.advance(0);
  first.page.paused = true;
  store.readLeaseState = readLeaseState;
  await browser.advance(8_000);
  first.page.paused = false;
  await browser.advance(0);
  slow.give(old);
  await browser.advance(0);
  assert.equal(hold.value, true);
  assert.equal(second.keeper.held(), false);
});

await test('a pause during a lease read that lasts too long sends nothing', async () => {
  const { browser, first, second } = await twoTabs();
  const { store } = browser;
  const readLeaseState = store.readLeaseState.bind(store);
  const slow = later<typeof store.lease>();
  const old = store.lease;
  store.readLeaseState = () => slow.answer;
  const hold = answerOf(first.keeper.gate.hold());
  await browser.advance(0);
  first.page.paused = true;
  store.readLeaseState = readLeaseState;
  await browser.advance(ttlMs + checkMs);
  assert.equal(second.keeper.held(), true);
  // The answer is from before the pause, and it names this tab.
  slow.give(old);
  first.page.paused = false;
  await browser.advance(0);
  assert.equal(hold.value, false);
  assert.equal(await second.keeper.gate.hold(), true);
});

await test('a listener that throws does not stop the renewal or the other listeners', async () => {
  const browser = new Browser();
  const { keeper } = browser.open('first');
  await browser.advance(0);
  const heard: boolean[] = [];
  const stopThrowing = keeper.onChange(() => {
    throw new Error('The listener failed.');
  });
  keeper.onChange((held) => heard.push(held));
  const { store } = browser;
  const acquireLease = store.acquireLease.bind(store);
  store.acquireLease = () => Promise.reject(new Error('The store is closed.'));
  await assert.rejects(browser.advance(checkMs), /The listener failed/);
  store.acquireLease = acquireLease;
  stopThrowing();
  await browser.advance(ttlMs);
  assert.deepEqual(heard, [false, true]);
  assert.equal(await keeper.gate.hold(), true);
});

await test('a stop does not wait for a check that never answers', async () => {
  const browser = new Browser();
  const { keeper } = browser.open('first');
  await browser.advance(0);
  const { store } = browser;
  const acquireLease = store.acquireLease.bind(store);
  store.acquireLease = silence;
  await browser.advance(checkMs);
  store.acquireLease = acquireLease;
  const stopped = answerOf(keeper.stop().then(() => 'stopped'));
  assert.equal(await keeper.gate.hold(), false);
  await browser.advance(5_000);
  assert.equal(stopped.value, 'stopped');
  assert.equal(store.lease, null);
  assert.equal(browser.timers.length, 0);
  keeper.start();
  await browser.advance(0);
  assert.equal(await keeper.gate.hold(), true);
});

await test('a lease that the last check takes during a stop is given back', async () => {
  const browser = new Browser();
  const { store } = browser;
  const acquireLease = store.acquireLease.bind(store);
  const slow = later<undefined>();
  store.acquireLease = async (ownerId, expiresAt, options) => {
    await slow.answer;
    return acquireLease(ownerId, expiresAt, options);
  };
  const { keeper } = browser.open('first');
  await browser.advance(0);
  const stopped = answerOf(keeper.stop().then(() => 'stopped'));
  slow.give(undefined);
  await browser.advance(0);
  assert.equal(stopped.value, 'stopped');
  assert.equal(store.lease, null);
  assert.equal(keeper.held(), false);
});

await test('a tab that took the lease of a page that ended renews it at the normal pace', async () => {
  const { browser, first, second } = await twoTabs();
  browser.end(first.page);
  second.keeper.look();
  await browser.advance(goneOwnerWaitMs + 500);
  assert.equal(second.keeper.held(), true);
  const takes = countTakes(browser.store);
  await browser.advance(ttlMs);
  assert.equal(takes.count, 3);
});

await test('a tab that finds the lease free after a page ended renews it at the normal pace', async () => {
  const { browser, first, second } = await twoTabs();
  browser.end(first.page);
  second.keeper.look();
  await browser.advance(500);
  browser.store.lease = null;
  await browser.advance(goneOwnerWaitMs);
  assert.equal(second.keeper.held(), true);
  const takes = countTakes(browser.store);
  await browser.advance(ttlMs);
  assert.equal(takes.count, 3);
});

for (const [name, answer] of [
  ['takes no lease', () => Promise.resolve(false)],
  ['gets no answer', silence],
] as const)
  await test(`a listener that stops the tab when a check ${name} leaves no timer`, async () => {
    const browser = new Browser();
    const { keeper } = browser.open('first');
    await browser.advance(0);
    keeper.onChange(() => void keeper.stop());
    browser.store.acquireLease = answer;
    await browser.advance(checkMs + 5_000);
    assert.equal(keeper.held(), false);
    assert.equal(browser.timers.length, 0);
  });

await test('a tab that stops before its first check takes no lease', async () => {
  const browser = new Browser();
  const { keeper } = browser.open('first');
  const takes = countTakes(browser.store);
  await keeper.stop();
  await browser.advance(ttlMs);
  assert.equal(takes.count, 0);
});

await test('a release that never answers does not stop the next start', async () => {
  const browser = new Browser();
  const { keeper } = browser.open('first');
  await browser.advance(0);
  browser.store.releaseLease = silence;
  void keeper.stop();
  keeper.start();
  const hold = answerOf(keeper.gate.hold());
  await browser.advance(5_000);
  assert.equal(hold.value, true);
});

await test('a page must be gone at two checks that follow each other', async () => {
  const { browser, first, second } = await twoTabs();
  browser.end(first.page);
  second.keeper.look();
  await browser.advance(400);
  const { store } = browser;
  const acquireLease = store.acquireLease.bind(store);
  store.acquireLease = silence;
  await browser.advance(goneOwnerWaitMs);
  store.acquireLease = acquireLease;
  // The check between them got no answer, so the wait starts again.
  await browser.advance(5_000 + 1_000);
  assert.equal(second.keeper.held(), false);
  await browser.advance(goneOwnerWaitMs);
  assert.equal(second.keeper.held(), true);
});
