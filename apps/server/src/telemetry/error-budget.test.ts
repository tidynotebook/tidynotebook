import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AttemptCounters,
  type AttemptCounter,
} from '../plugins/attempt-store.ts';
import {
  admitError,
  createLocalBudget,
  createSharedBudget,
  errorBudget,
  shareErrorBudget,
} from './error-budget.ts';

const hour = 3_600_000;

await test('two replicas share one budget of the installation', async () => {
  const counter = new AttemptCounters();
  const replicas = [createSharedBudget(counter), createSharedBudget(counter)];
  const answers: (string | null)[] = [];
  let time = 0;
  for (let index = 0; index < errorBudget.day + 5; index += 1) {
    const budget = replicas[index % 2];
    assert.ok(budget !== undefined);
    answers.push(await budget(time));
    time += hour / errorBudget.hour + 1;
  }
  assert.equal(
    answers.filter((answer) => answer === null).length,
    errorBudget.day,
  );
  assert.equal(answers.at(-1), 'daily_limit');
});

await test('the hourly share stops a burst before the day is used', async () => {
  const budget = createSharedBudget(new AttemptCounters());
  const answers = await Promise.all(
    Array.from({ length: errorBudget.hour + 2 }, () => budget(0)),
  );
  assert.equal(
    answers.filter((answer) => answer === null).length,
    errorBudget.hour,
  );
  assert.equal(answers.at(-1), 'hourly_limit');
  assert.equal(await budget(hour + 1), null);
});

await test('one account sends at most its daily share of reports', async () => {
  const budget = createSharedBudget(new AttemptCounters());
  let time = 0;
  const answers: (string | null)[] = [];
  for (let index = 0; index < errorBudget.accountDay + 1; index += 1) {
    answers.push(await budget(time, 'account-1'));
    time += hour;
  }
  assert.equal(answers.at(-1), 'daily_limit');
  assert.equal(await budget(time, 'account-2'), null);
});

await test('a process without a shared counter counts alone', () => {
  const budget = createLocalBudget();
  const answers = Array.from({ length: errorBudget.hour + 1 }, () => budget(0));
  assert.equal(answers.at(-1), 'hourly_limit');
});

await test('a failed shared counter falls back to the local budget', async () => {
  const failing: AttemptCounter = {
    count: () => Promise.reject(new Error('down')),
    read: () => Promise.reject(new Error('down')),
    admit: () => Promise.reject(new Error('down')),
  };
  shareErrorBudget(failing);
  try {
    assert.equal(await admitError(0), null);
  } finally {
    shareErrorBudget(null);
  }
});

for (const [name, make] of [
  ['shared', () => createSharedBudget(new AttemptCounters())],
  ['local', createLocalBudget],
] as const)
  await test(`errors that the hour refuses use no day of the ${name} budget`, async () => {
    const budget = make();
    for (let index = 0; index < errorBudget.hour; index += 1)
      assert.equal(await budget(index), null);
    for (let index = 0; index < 35; index += 1)
      assert.equal(await budget(1000 + index), 'hourly_limit');
    assert.equal(await budget(hour + 1000), null);
  });

await test('a browser over the share of its account uses no hour', async () => {
  const budget = createSharedBudget(new AttemptCounters());
  for (let index = 0; index < 35; index += 1) await budget(index, 'account-1');
  assert.equal(await budget(100), null);
});
