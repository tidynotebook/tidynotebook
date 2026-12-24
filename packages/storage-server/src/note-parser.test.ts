import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import process from 'node:process';
import test, { mock } from 'node:test';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { promisify } from 'node:util';
import workerThreads, { type Worker } from 'node:worker_threads';
import { OperationalError } from '@tidynotebook/core';
import {
  MarkdownLimitError,
  markdownLimits,
  rewriteRelativeReferences,
} from '@tidynotebook/markdown';
import {
  checkNote,
  parseSearchableNote,
  rewriteMovedReferences,
  setNoteParserObserver,
  startNoteParser,
  stopNoteParser,
  workerNoteLength,
} from './note-parser.ts';
import { searchableNote } from './search-text.ts';

const line = '- [ ] Read **the** [plan](Plan.md) and `code` 😀\n';
const small = line.repeat(3);
const large = `# Launch\n\n${line.repeat(Math.ceil(workerNoteLength / line.length) + 1)}`;

/** Ends the worker first, because a mock clock cannot stop its real timer. */
function mockTimers(): void {
  stopNoteParser();
  mock.timers.enable({ apis: ['setTimeout'] });
}

await test('a small and a large note give the search text and the links of the one parse', async () => {
  for (const text of [small, large])
    assert.deepEqual(
      await parseSearchableNote(text, 'plans/Launch.md'),
      searchableNote(text, 'plans/Launch.md'),
    );
});

await test('a rewrite after a move is the same in the worker', async () => {
  const moved = new Map([['plans/Plan.md', 'done/Plan.md']]);
  assert.deepEqual(
    await rewriteMovedReferences(large, 'plans/Launch.md', moved),
    rewriteRelativeReferences(large, 'plans/Launch.md', moved),
  );
});

await test('a large note over a limit keeps its refusal, and the worker takes the next note', async () => {
  const deep = `${'<div>'.repeat(5000)}x\n`;
  assert.ok(deep.length >= workerNoteLength);
  const refused = checkNote(deep);
  const next = parseSearchableNote(large, 'Launch.md');
  await assert.rejects(
    refused,
    (error: unknown) =>
      error instanceof MarkdownLimitError &&
      error.reason === 'nesting-depth' &&
      error.limit === markdownLimits.maxNestingDepth,
  );
  assert.deepEqual(await next, searchableNote(large, 'Launch.md'));
});

await test('the main thread continues while the worker parses', async () => {
  let turns = 0;
  const timer = setInterval(() => (turns += 1), 5);
  await checkNote(line.repeat(Math.floor(500_000 / line.length)));
  clearInterval(timer);
  assert.ok(turns >= 5);
});

await test('a note that arrives at the idle end of the worker gets its result', async () => {
  mockTimers();
  try {
    for (const turns of [0, 1, 20]) {
      await checkNote(large);
      mock.timers.tick(30_000);
      for (let turn = 0; turn < turns; turn += 1) await nextTurn();
      assert.deepEqual(
        await parseSearchableNote(large, 'Launch.md'),
        searchableNote(large, 'Launch.md'),
      );
    }
  } finally {
    // The idle timer of the last note ends here, before the real timers return.
    mock.timers.tick(30_000);
    mock.timers.reset();
  }
});

await test('a server has a ready worker before each large note, and no worker after its stop', async () => {
  let started = 0;
  let ended = 0;
  const count = (worker: Worker): void => {
    started += 1;
    worker.once('exit', () => (ended += 1));
  };
  const workers = async (): Promise<number> => {
    await nextTurn();
    return started;
  };
  process.on('worker', count);
  mockTimers();
  try {
    startNoteParser();
    assert.equal(await workers(), 1);
    await checkNote(large);
    assert.equal(await workers(), 1);
    mock.timers.tick(30_000);
    assert.equal(await workers(), 2);
    await checkNote(large);
    assert.equal(await workers(), 2);
    stopNoteParser();
    mock.timers.tick(30_000);
    assert.equal(await workers(), 2);
    while (ended < 2) await nextTurn();
    await checkNote(large);
    assert.equal(await workers(), 3);
    mock.timers.tick(30_000);
    assert.equal(await workers(), 3);
  } finally {
    stopNoteParser();
    mock.timers.reset();
    process.off('worker', count);
  }
});

await test('a worker that cannot start stops no server, and a later note tries again', async () => {
  const faults: string[] = [];
  const refuse = () => {
    const start = mock.method(workerThreads, 'Worker', function () {
      throw new Error('ERR_WORKER_INIT_FAILED');
    });
    syncBuiltinESMExports();
    return start.mock;
  };
  const accept = (): void => {
    mock.restoreAll();
    syncBuiltinESMExports();
  };
  setNoteParserObserver((fault) => faults.push(fault));
  mockTimers();
  try {
    startNoteParser();
    await checkNote(large);
    const starts = refuse();
    mock.timers.tick(30_000);
    mock.timers.tick(30_000);
    assert.equal(starts.callCount(), 1);
    await assert.rejects(
      checkNote(large),
      (error: unknown) =>
        error instanceof OperationalError && error.kind === 'unavailable',
    );
    assert.deepEqual(faults, ['start', 'start']);
    accept();
    assert.deepEqual(
      await parseSearchableNote(large, 'Launch.md'),
      searchableNote(large, 'Launch.md'),
    );
  } finally {
    accept();
    stopNoteParser();
    mock.timers.reset();
    setNoteParserObserver(null);
  }
});

await test('an idle worker that fails stops no server, and the next note gets its result', async () => {
  stopNoteParser();
  const created = new Promise<Worker>((resolve) =>
    process.once('worker', resolve),
  );
  startNoteParser();
  try {
    const failed = await created;
    const exited = new Promise((resolve) => failed.once('exit', resolve));
    failed.emit('error', new Error('A late fault.'));
    await failed.terminate();
    await exited;
    assert.deepEqual(
      await parseSearchableNote(large, 'Launch.md'),
      searchableNote(large, 'Launch.md'),
    );
  } finally {
    stopNoteParser();
  }
});

await test('a ready worker does not hold the process open', async () => {
  const parser = JSON.stringify(import.meta.resolve('./note-parser.ts'));
  await promisify(execFile)(
    process.execPath,
    [
      ...process.execArgv.filter((argument) =>
        argument.startsWith('--conditions='),
      ),
      '--input-type=module',
      '--eval',
      `import { startNoteParser } from ${parser}; startNoteParser();`,
    ],
    { timeout: 20_000 },
  );
});

await test('a parse past its deadline is unavailable and reported, and the worker takes the next note', async () => {
  const faults: string[] = [];
  setNoteParserObserver((fault) => faults.push(fault));
  mockTimers();
  try {
    const slow = checkNote(line.repeat(Math.floor(900_000 / line.length)));
    const next = parseSearchableNote(large, 'Launch.md');
    await nextTurn();
    mock.timers.tick(10 * 60_000);
    await assert.rejects(
      slow,
      (error: unknown) =>
        error instanceof OperationalError && error.kind === 'unavailable',
    );
    assert.deepEqual(await next, searchableNote(large, 'Launch.md'));
    assert.deepEqual(faults, ['deadline']);
  } finally {
    // The idle timer of the last note ends here, before the real timers return.
    mock.timers.tick(30_000);
    mock.timers.reset();
    setNoteParserObserver(null);
  }
});
