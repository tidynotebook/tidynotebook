import assert from 'node:assert/strict';
import test from 'node:test';
import {
  containerSaturation,
  createRequestWindow,
  type CgroupFiles,
} from './windows.ts';

void test('a window below the minimum sends no gauge and starts again', () => {
  const window = createRequestWindow(20);
  for (let index = 0; index < 19; index += 1) window.add(500, 5_000);
  assert.equal(window.take(), null);
  window.add(200, 10);
  assert.equal(window.take(), null);
});

void test('a full window sends its failure share and its 95th percentile', () => {
  const window = createRequestWindow(20);
  for (let index = 1; index <= 40; index += 1)
    window.add(index <= 2 ? 503 : 200, index * 10);
  assert.deepEqual(window.take(), {
    requests: 40,
    failureRatio: 0.05,
    durationP95Ms: 380,
  });
  assert.equal(window.take(), null);
});

function files(values: Readonly<Record<string, string>>): CgroupFiles {
  return { read: async (name) => values[name] ?? null };
}

void test('the saturation is the larger share of the CPU and memory limits', async () => {
  const cgroup = (usage: number) =>
    files({
      'cpu.stat': `usage_usec ${String(usage)}\nuser_usec 1\n`,
      'cpu.max': '200000 100000\n',
      'memory.current': '256\n',
      'memory.max': '1024\n',
    });
  const first = await containerSaturation(cgroup(1_000_000), null, 0);
  assert.equal(first.ratio, 0.25);
  const second = await containerSaturation(
    cgroup(2_600_000),
    first.reading,
    1_000,
  );
  assert.equal(second.ratio, 0.8);
});

void test('a workstation without a cgroup sends no saturation', async () => {
  const result = await containerSaturation(files({}), null, 0);
  assert.deepEqual(result, { reading: null, ratio: null });
  const unlimited = await containerSaturation(
    files({
      'memory.current': '5\n',
      'memory.max': 'max\n',
      'cpu.max': 'max 100000\n',
    }),
    null,
    0,
  );
  assert.equal(unlimited.ratio, null);
});
