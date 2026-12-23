import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createLineWriter,
  createReportQueue,
  type StallEffects,
  watchBeats,
} from './stall-loop.ts';

class Ended extends Error {}

/**
 * Runs the loop over these beats, one for each tick, and gives what it did.
 * The report comes after 3 ticks and the stop after 6.
 */
async function run(
  beats: readonly number[],
  effects: Partial<StallEffects> = {},
  stopTicks: number | null = 6,
): Promise<readonly string[]> {
  const done: string[] = [];
  let tick = -1;
  await watchBeats(
    {
      tick: async () => {
        tick += 1;
        if (tick === beats.length) throw new Ended();
      },
      beat: () => beats[tick] ?? -1,
      debuggerOpen: () => false,
      stalled: async (ticks) => void done.push(`stalled ${String(ticks)}`),
      ended: async (ticks, outcome) =>
        void done.push(`${outcome} ${String(ticks)}`),
      canEnd: async () => true,
      end: async () => {
        done.push('end');
        throw new Ended();
      },
      ...effects,
    },
    { reportTicks: 3, stopTicks },
  ).catch((error: unknown) => {
    if (!(error instanceof Ended)) throw error;
  });
  return done;
}

const still = (count: number, beat = 4) =>
  Array.from({ length: count }, () => beat);

await test('a main thread that answers gives no report', async () => {
  assert.deepEqual(await run([0, 1, 1, 1, 2, 5, 5, 6]), []);
});

await test('a stall gives its report, then its outcome, then the end', async () => {
  assert.deepEqual(await run(still(20)), ['stalled 3', 'stopped 6', 'end']);
});

await test('a stall that ends before the limit gives its length', async () => {
  assert.deepEqual(await run([...still(5), 5, 6, 7, 8]), [
    'stalled 3',
    'recovered 4',
  ]);
});

await test('a stall after one that ended also ends the process, also when the first record never settles', async () => {
  const done: string[] = [];
  const ended: StallEffects['ended'] = (_ticks, outcome) => {
    done.push(outcome);
    return outcome === 'recovered' ? new Promise(() => {}) : Promise.resolve();
  };
  assert.deepEqual(await run([...still(5), ...still(8, 5)], { ended }), [
    'stalled 3',
    'stalled 3',
    'end',
  ]);
  assert.deepEqual(done, ['recovered', 'stopped']);
});

await test('a limit that is off never ends the process', async () => {
  assert.deepEqual(await run(still(100), {}, null), ['stalled 3']);
});

await test('an open debugger gives no report and no end', async () => {
  assert.deepEqual(await run(still(20), { debuggerOpen: () => true }), []);
});

await test('a process that takes no end says so at each limit, and the watch continues', async () => {
  assert.deepEqual(
    await run([...still(20), 5], { canEnd: async () => false }),
    [
      'stalled 3',
      'stop_failed 6',
      'stop_failed 12',
      'stop_failed 18',
      'recovered 19',
    ],
  );
});

await test('an end that failed is tried again at the next limit', async () => {
  let tries = 0;
  const canEnd = async () => (tries += 1) > 1;
  assert.deepEqual(await run(still(20), { canEnd }), [
    'stalled 3',
    'stop_failed 6',
    'stopped 12',
    'end',
  ]);
});

await test('a long limit does not make the time between two tries longer', async () => {
  assert.deepEqual(await run(still(1100), { canEnd: async () => false }, 600), [
    'stalled 3',
    'stop_failed 600',
    'stop_failed 840',
    'stop_failed 1080',
  ]);
});

await test('a process that is still there after its end says so', async () => {
  assert.deepEqual(await run([...still(10), 5], { end: async () => {} }), [
    'stalled 3',
    'stopped 6',
    'stop_failed 6',
    'recovered 9',
  ]);
});

await test('a main thread that answers in the last steps is not ended', async () => {
  for (const [late, record] of [
    ['canEnd', []],
    ['ended', ['stopped']],
  ] as const) {
    const done: string[] = [];
    let beat = 4;
    let ticks = 0;
    const watch = watchBeats(
      {
        tick: async () => {
          ticks += 1;
          if (ticks > 8) throw new Ended();
        },
        beat: () => beat,
        debuggerOpen: () => false,
        stalled: async () => {},
        ended: async (_ticks, outcome) => {
          done.push(outcome);
          if (late === 'ended') beat = 5;
        },
        canEnd: async () => {
          if (late === 'canEnd') beat = 5;
          return true;
        },
        end: async () => void done.push('end'),
      },
      { reportTicks: 3, stopTicks: 6 },
    );
    await assert.rejects(watch, Ended);
    assert.deepEqual(done, [...record, 'recovered']);
  }
});

await test('reports keep their order, and a slow or failed one holds nothing past its deadline', async () => {
  const done: string[] = [];
  const complete = Promise.withResolvers<void>();
  const enqueue = createReportQueue(10_000, () => {
    done.push('failed');
    complete.resolve();
  });
  void enqueue(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
    done.push('slow');
  });
  void enqueue(async () => {
    throw new Error('refused');
  });
  await complete.promise;
  assert.deepEqual(done, ['slow', 'failed']);
  const short = createReportQueue(20, () => done.push('late'));
  await short(() => new Promise(() => {}));
  assert.deepEqual(done, ['slow', 'failed']);
  await short(async () => void done.push('after'));
  assert.deepEqual(done, ['slow', 'failed', 'after']);
});

await test('one write waits at most, and a line that comes in the meantime is dropped', async () => {
  const lines: string[] = [];
  let pipe = Promise.withResolvers<void>();
  const writeLine = createLineWriter((line) => {
    lines.push(line);
    return pipe.promise;
  });
  const waiting = writeLine('first');
  await writeLine('dropped');
  await writeLine('dropped');
  pipe.resolve();
  await waiting;
  pipe = Promise.withResolvers();
  pipe.reject(new Error('EPIPE'));
  await writeLine('second');
  await writeLine('third');
  assert.deepEqual(lines, ['first\n', 'second\n', 'third\n']);
});
