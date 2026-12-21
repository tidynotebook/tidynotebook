import assert from 'node:assert/strict';
import test from 'node:test';
import type { DisabledFeatures, FeatureSwitch } from '@tidynotebook/core';
import { createLogger, createMemorySink } from '@tidynotebook/logging';
import { featureTable, readSwitchArguments } from './cli/feature-switches.ts';
import { createFeatureSwitches } from './feature-switches.ts';

const off = (...features: FeatureSwitch[]): DisabledFeatures =>
  new Map(
    features.map((feature) => [
      feature,
      { reason: 'A fault', at: new Date('2026-12-22T10:00:00.000Z') },
    ]),
  );

await test('a process logs each change once and keeps the last known switches', async () => {
  const answers = [
    off('sign-up-turnstile'),
    off('sign-up-turnstile'),
    null,
    null,
    off(),
  ];
  const { sink, records } = createMemorySink();
  const switches = createFeatureSwitches({
    store: {
      disabledFeatures: () => {
        const answer = answers.shift() ?? null;
        return answer === null
          ? Promise.reject(new Error('The database is away.'))
          : Promise.resolve(answer);
      },
    },
    logger: createLogger(sink, { now: () => 'time' }),
  });
  const states = [switches.isOff('sign-up-turnstile')];
  while (answers.length > 0) {
    await switches.refresh();
    states.push(switches.isOff('sign-up-turnstile'));
  }
  assert.deepEqual(states, [false, true, true, true, true, false]);
  const change = {
    event: 'feature.switched',
    level: 'warn',
    time: 'time',
    feature: 'sign-up-turnstile',
  };
  assert.deepEqual(records, [
    { ...change, switch: 'off', reason: 'A fault' },
    { event: 'feature.read_failed', level: 'warn', time: 'time' },
    { ...change, switch: 'removed' },
  ]);
});

await test('the command shows what turned a feature off', () => {
  assert.equal(
    featureTable(
      {
        'sign-up': true,
        'sign-up-turnstile': true,
        'product-analytics': false,
        'archive-intake': true,
        'archive-cleanup': false,
      },
      off('sign-up', 'archive-cleanup'),
    ),
    `FEATURE            ENVIRONMENT  SWITCH  RESULT  REASON
sign-up            on           off     off     2026-12-22T10:00:00.000Z A fault
sign-up-turnstile  on           -       on
product-analytics  off          -       off
archive-intake     on           -       on
archive-cleanup    off          off     off     2026-12-22T10:00:00.000Z A fault`,
  );
});

await test('the command refuses a change with no reason or an unknown feature', () => {
  assert.equal(readSwitchArguments([]), null);
  assert.deepEqual(
    readSwitchArguments(['restore', 'sign-up', '--reason', ' Safe again ']),
    { feature: 'sign-up', off: false, reason: 'Safe again' },
  );
  for (const argv of [
    ['off', 'sign-up'],
    ['off', 'sign-up', '--reason', ' '],
    ['off', 'billing', '--reason', 'A fault'],
    ['on', 'sign-up', '--reason', 'A fault'],
  ])
    assert.throws(() => readSwitchArguments(argv), /Features: sign-up/);
});
