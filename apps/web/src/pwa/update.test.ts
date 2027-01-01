import assert from 'node:assert/strict';
import test from 'node:test';
import {
  closeForUpdate,
  readUpdateMessage,
  readyWorker,
  runUpdate,
  startTimeoutMs,
  type FollowerPorts,
  type LeaderPorts,
  type UpdateRegistration,
  type UpdateWorker,
} from './update.ts';
import {
  storeTimeoutMs,
  UpdateFailedError,
  updateFailureMessage,
  type UpdateFailure,
} from './store-text.ts';

/** A worker whose state the test moves, with its posted messages. */
function fakeWorker(
  initial: ServiceWorkerState,
  onSkipWaiting: ServiceWorkerState = 'activated',
): UpdateWorker & {
  move: (state: ServiceWorkerState) => void;
  readonly posted: string[];
} {
  let state = initial;
  const listeners = new Set<() => void>();
  const posted: string[] = [];
  const move = (next: ServiceWorkerState): void => {
    state = next;
    for (const listener of [...listeners]) listener();
  };
  return {
    state: () => state,
    postMessage: (message) => {
      posted.push(message.type);
      queueMicrotask(() => {
        move(onSkipWaiting);
      });
    },
    onStateChange: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    move,
    posted,
  };
}

/** A registration over fixed workers and one update behaviour. */
function registrationOf(parts: {
  waiting?: UpdateWorker | null;
  installing?: UpdateWorker | null;
  update?: () => Promise<void>;
}): UpdateRegistration {
  return {
    waiting: () => parts.waiting ?? null,
    installing: () => parts.installing ?? null,
    update: parts.update ?? (() => Promise.resolve()),
  };
}

/** The input of a page whose fields hold no words, with its steps in a log. */
function loggedInput(log: string[]): LeaderPorts['input'] {
  return {
    openWords: () => false,
    hold: () => {
      log.push('hold');
      return Promise.resolve();
    },
    release: () => {
      log.push('release');
    },
  };
}

/**
 * A page in which a person types without a stop: one letter before each step
 * of the update that `during` wraps. A flush stores the words of the screen.
 */
function typingPage() {
  let held = false;
  const page = { screen: '', stored: '', refuse: false };
  const type = (): void => {
    if (!held) page.screen += 'x';
  };
  const during = async (): Promise<void> => {
    type();
    await Promise.resolve();
    type();
  };
  const input: LeaderPorts['input'] = {
    openWords: () => false,
    hold: async () => {
      type();
      held = true;
      await during();
    },
    release: () => {
      held = false;
    },
  };
  const flushDrafts = async (): Promise<void> => {
    if (page.refuse) throw new Error('quota');
    const words = page.screen;
    await during();
    page.stored = words;
  };
  return { page, during, input, flushDrafts, takesInput: () => !held };
}

/** Leader ports that write every step to one log. */
function leaderPorts(
  log: string[],
  overrides: Partial<LeaderPorts> = {},
  othersClose = true,
): LeaderPorts {
  return {
    registration: registrationOf({ waiting: fakeWorker('installed') }),
    input: loggedInput(log),
    flushDrafts: () => {
      log.push('flush');
      return Promise.resolve();
    },
    stopQueue: () => {
      log.push('stop');
      return Promise.resolve();
    },
    closeStore: () => {
      log.push('close');
      return Promise.resolve();
    },
    tabs: {
      closeOthers: () => {
        log.push('close-others');
        return Promise.resolve(othersClose);
      },
      reopen: () => {
        log.push('reopen');
      },
    },
    post: (message) => {
      log.push(message.type);
    },
    reload: () => {
      log.push('reload');
    },
    ...overrides,
  };
}

/** Whether a failure is an update failure of one reason. */
function failedWith(reason: UpdateFailure) {
  return (error: unknown): boolean =>
    error instanceof UpdateFailedError && error.reason === reason;
}

await test('an update message names its sender and its type', () => {
  assert.deepEqual(
    readUpdateMessage({ from: 'tab-a', type: 'NOTESAPP_CLOSE_FOR_UPDATE' }),
    { from: 'tab-a', message: { type: 'NOTESAPP_CLOSE_FOR_UPDATE' } },
  );
  assert.deepEqual(
    readUpdateMessage({ from: 'tab-a', type: 'NOTESAPP_UPDATE_SETTLED' }),
    { from: 'tab-a', message: { type: 'NOTESAPP_UPDATE_SETTLED' } },
  );
  // A message without a sender could come from this tab, so it is refused.
  assert.equal(readUpdateMessage({ type: 'NOTESAPP_CLOSE_FOR_UPDATE' }), null);
  assert.equal(readUpdateMessage({ from: 'tab-a', type: 'OTHER' }), null);
  assert.equal(readUpdateMessage('NOTESAPP_CLOSE_FOR_UPDATE'), null);
  assert.equal(readUpdateMessage(null), null);
});

await test('a waiting worker is used as it is', async () => {
  const waiting = fakeWorker('installed');
  let updated = false;
  const ready = await readyWorker(
    registrationOf({
      waiting,
      update: () => {
        updated = true;
        return Promise.resolve();
      },
    }),
  );
  assert.equal(ready, waiting);
  assert.equal(updated, false);
});

await test('a missing worker is installed first', async () => {
  const worker = fakeWorker('installing');
  let installing: UpdateWorker | null = null;
  let waiting: UpdateWorker | null = null;
  const registration: UpdateRegistration = {
    waiting: () => waiting,
    installing: () => installing,
    update: () => {
      installing = worker;
      queueMicrotask(() => {
        installing = null;
        waiting = worker;
        worker.move('installed');
      });
      return Promise.resolve();
    },
  };
  assert.equal(await readyWorker(registration), worker);
});

await test('each failure to get a worker changes nothing and names its cause', async () => {
  await assert.rejects(
    readyWorker(
      registrationOf({ update: () => Promise.reject(new Error('offline')) }),
    ),
    failedWith('offline'),
  );
  const broken = fakeWorker('installing');
  const install = readyWorker(registrationOf({ installing: broken }));
  broken.move('redundant');
  await assert.rejects(install, failedWith('install-failed'));
  // The server answered with the same worker, so nothing new waits.
  await assert.rejects(
    readyWorker(registrationOf({})),
    failedWith('not-ready'),
  );
});

await test('no registration means a reload loads the new version', async () => {
  assert.equal(await readyWorker(null), null);
  const log: string[] = [];
  await runUpdate(leaderPorts(log, { registration: null }));
  assert.equal(log.at(-1), 'reload');
});

await test('an update stores every text before the new worker starts', async () => {
  const log: string[] = [];
  const worker = fakeWorker('installed');
  await runUpdate(
    leaderPorts(log, { registration: registrationOf({ waiting: worker }) }),
  );
  assert.deepEqual(log, [
    'flush',
    'NOTESAPP_CLOSE_FOR_UPDATE',
    'close-others',
    'hold',
    'flush',
    'stop',
    'close',
    'NOTESAPP_UPDATE_SETTLED',
    'reload',
  ]);
  assert.deepEqual(worker.posted, ['NOTESAPP_SKIP_WAITING']);
  assert.equal(worker.state(), 'activated');
});

await test('a tab that stays open stops the update with this tab usable', async () => {
  const log: string[] = [];
  const worker = fakeWorker('installed');
  await assert.rejects(
    runUpdate(
      leaderPorts(
        log,
        { registration: registrationOf({ waiting: worker }) },
        false,
      ),
    ),
    failedWith('other-tab-open'),
  );
  // Nothing stopped or closed, the worker still waits, and the tabs that did
  // close are told to reload into the version that is still active.
  assert.deepEqual(log, [
    'flush',
    'NOTESAPP_CLOSE_FOR_UPDATE',
    'close-others',
    'reopen',
    'NOTESAPP_UPDATE_SETTLED',
  ]);
  assert.deepEqual(worker.posted, []);
});

await test('a text that cannot be stored stops the update before any tab closes', async () => {
  const log: string[] = [];
  const failure = new Error('the draft write did not commit');
  await assert.rejects(
    runUpdate(
      leaderPorts(log, {
        flushDrafts: () => Promise.reject(failure),
      }),
    ),
    (error: unknown) => error === failure,
  );
  assert.deepEqual(log, []);
});

await test('a worker that fails to start asks for a reload and never reloads alone', async () => {
  const log: string[] = [];
  const worker = fakeWorker('installed', 'redundant');
  await assert.rejects(
    runUpdate(
      leaderPorts(log, { registration: registrationOf({ waiting: worker }) }),
    ),
    failedWith('start-failed'),
  );
  assert.equal(log.includes('reload'), false);
  // The text was stored before the store closed, so the reload is safe.
  assert.ok(log.indexOf('flush', 1) < log.indexOf('close'));
  assert.equal(log.at(-1), 'NOTESAPP_UPDATE_SETTLED');
});

await test('a tab asked to close stores its text before it closes', async () => {
  const log: string[] = [];
  const ports: FollowerPorts = {
    input: loggedInput(log),
    flushDrafts: () => {
      log.push('flush');
      return Promise.resolve();
    },
    stopQueue: () => {
      log.push('stop');
      return Promise.resolve();
    },
    closeStore: () => {
      log.push('close');
      return Promise.resolve();
    },
    leave: () => {
      log.push('leave');
    },
  };
  assert.equal(await closeForUpdate(ports), 'closed');
  assert.deepEqual(log, ['hold', 'flush', 'stop', 'close', 'leave']);

  log.length = 0;
  const kept = await closeForUpdate({
    ...ports,
    flushDrafts: () => Promise.reject(new Error('quota')),
  });
  // The tab keeps its lock, so the leader cannot start the new version.
  assert.equal(kept, 'kept');
  assert.deepEqual(log, ['hold', 'release']);
});

await test('each letter on the screen is stored when a tab of the update ends', async () => {
  const leader = typingPage();
  await runUpdate(
    leaderPorts([], {
      input: leader.input,
      flushDrafts: leader.flushDrafts,
      stopQueue: leader.during,
      closeStore: leader.during,
      reload: () => {
        assert.equal(leader.page.stored, leader.page.screen);
      },
    }),
  );
  assert.notEqual(leader.page.stored, '');
  assert.equal(leader.page.stored, leader.page.screen);

  const other = typingPage();
  const outcome = await closeForUpdate({
    input: other.input,
    flushDrafts: other.flushDrafts,
    stopQueue: other.during,
    closeStore: other.during,
    leave: () => {},
  });
  await other.during();
  assert.equal(outcome, 'closed');
  assert.notEqual(other.page.stored, '');
  assert.equal(other.page.stored, other.page.screen);
});

await test('a last store that fails gives the input back in every tab', async () => {
  const log: string[] = [];
  const typing = typingPage();
  await assert.rejects(
    runUpdate(
      leaderPorts(log, {
        input: typing.input,
        flushDrafts: typing.flushDrafts,
        tabs: {
          closeOthers: () => {
            typing.page.refuse = true;
            return Promise.resolve(true);
          },
          reopen: () => {
            log.push('reopen');
          },
        },
      }),
    ),
    /quota/,
  );
  assert.equal(typing.takesInput(), true);
  // The tabs that closed reload, and this tab holds its lock again.
  assert.deepEqual(log, [
    'NOTESAPP_CLOSE_FOR_UPDATE',
    'reopen',
    'NOTESAPP_UPDATE_SETTLED',
  ]);
});

await test('words in an open field stop the update and close no tab', async () => {
  const log: string[] = [];
  const input = { ...loggedInput(log), openWords: () => true };
  await assert.rejects(
    runUpdate(leaderPorts(log, { input })),
    failedWith('open-words'),
  );
  const other: string[] = [];
  const ports = leaderPorts(other, { input });
  assert.equal(
    await closeForUpdate({ ...ports, leave: () => other.push('leave') }),
    'open-words',
  );
  assert.deepEqual(other, []);
  assert.deepEqual(log, []);
});

await test('a step that never ends does not keep a tab stopped', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const never = (): Promise<void> => new Promise(() => {});
  const wait = async (ms: number): Promise<void> => {
    await new Promise((resolve) => setImmediate(resolve));
    t.mock.timers.tick(ms);
  };
  const log: string[] = [];
  const kept = closeForUpdate({
    ...leaderPorts(log, { flushDrafts: never }),
    leave: () => log.push('leave'),
  });
  await wait(storeTimeoutMs);
  assert.equal(await kept, 'kept');
  assert.deepEqual(log, ['hold', 'release']);

  log.length = 0;
  const closed = closeForUpdate({
    ...leaderPorts(log, { stopQueue: never }),
    leave: () => log.push('leave'),
  });
  await wait(storeTimeoutMs);
  assert.equal(await closed, 'closed');
  assert.deepEqual(log, ['hold', 'flush', 'close', 'leave']);

  // The first store of the leader ends, and the last one does not.
  log.length = 0;
  let stores = 0;
  const slow = assert.rejects(
    runUpdate(
      leaderPorts(log, {
        flushDrafts: () => ((stores += 1) === 1 ? Promise.resolve() : never()),
      }),
    ),
    failedWith('store-slow'),
  );
  await wait(storeTimeoutMs);
  await slow;
  assert.equal(log.includes('release'), true);
  assert.equal(log.includes('reload'), false);

  // Its text is stored, so a database that does not close stops nothing.
  log.length = 0;
  const updated = runUpdate(leaderPorts(log, { closeStore: never }));
  await wait(storeTimeoutMs);
  await updated;
  assert.equal(log.at(-1), 'reload');

  const stuck = fakeWorker('installed', 'activating');
  const failed = assert.rejects(
    runUpdate(
      leaderPorts(log, { registration: registrationOf({ waiting: stuck }) }),
    ),
    failedWith('start-failed'),
  );
  await wait(startTimeoutMs);
  await failed;
});

await test('every failure has one sentence with no code', () => {
  const reasons: readonly UpdateFailure[] = [
    'offline',
    'install-failed',
    'not-ready',
    'other-tab-open',
    'open-words',
    'store-slow',
    'start-failed',
  ];
  for (const reason of reasons) {
    const message = updateFailureMessage(reason);
    assert.ok(message.endsWith('.'), reason);
    assert.ok(!message.includes('_'), reason);
    assert.ok(!message.includes('-'), reason);
  }
});
