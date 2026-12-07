import assert from 'node:assert/strict';
import test from 'node:test';
import {
  analyticsCatalog,
  analyticsEventNames,
  analyticsSpec,
  type AnalyticsProperties,
} from './catalog.ts';
import {
  analyticsFeatures,
  analyticsPriorities,
  analyticsSources,
  countBucket,
  sizeBucket,
} from './model.ts';
import {
  analyticsAllows,
  defaultAnalyticsPolicy,
  meetsPriority,
  readDisabledEvents,
} from './policy.ts';
import { checkAnalyticsEvent } from './validate.ts';

await test('every event name has the object.action form', () => {
  for (const name of analyticsEventNames)
    assert.match(name, /^[a-z_]+\.[a-z_]+$/, name);
});

await test('every entry names a known feature, priority and source', () => {
  for (const name of analyticsEventNames) {
    const spec = analyticsSpec(name);
    assert.ok(analyticsFeatures.includes(spec.feature), name);
    assert.ok(analyticsPriorities.includes(spec.priority), name);
    assert.ok(analyticsSources.includes(spec.source), name);
    assert.notEqual(spec.description, '', name);
  }
});

// The privacy rule of the catalog: no property can hold free text.
await test('no property accepts free text', () => {
  for (const name of analyticsEventNames)
    for (const [key, spec] of Object.entries(analyticsSpec(name).properties)) {
      assert.match(key, /^[a-z_]+$/, `${name}.${key}`);
      if (spec.kind === 'enum') {
        assert.ok(spec.values.length > 0, `${name}.${key}`);
        for (const value of spec.values)
          assert.ok(value.length <= 32, `${name}.${key}`);
      } else if (spec.kind === 'integer') {
        assert.ok(Number.isInteger(spec.min), `${name}.${key}`);
        assert.ok(spec.max >= spec.min, `${name}.${key}`);
      }
    }
});

await test('the billing facts are p0, so no priority setting drops them', () => {
  for (const name of analyticsEventNames)
    if (name.startsWith('subscription.') || name.startsWith('trial.'))
      assert.equal(analyticsCatalog[name].priority, 'p0', name);
});

await test('a valid event passes with the facts of its entry', () => {
  const properties: AnalyticsProperties<'task.created'> = {
    client: 'web',
    has_due: true,
    has_assignee: false,
  };
  const check = checkAnalyticsEvent('task.created', properties);
  assert.deepEqual(check, {
    ok: true,
    event: {
      name: 'task.created',
      feature: 'tasks',
      priority: 'p1',
      source: 'server',
      properties,
    },
  });
});

await test('each kind of bad event fails with its problem', () => {
  const cases: readonly [string, unknown, string][] = [
    ['note.read_title', {}, 'unknown_event'],
    ['__proto__', {}, 'unknown_event'],
    ['account.signed_in', null, 'not_an_object'],
    ['account.signed_in', [], 'not_an_object'],
    ['account.signed_in', { title: 'Secret plan' }, 'unknown_property'],
    ['task.created', { client: 'web' }, 'missing_property'],
    [
      'task.created',
      { client: 'web', has_due: 'yes', has_assignee: false },
      'invalid_value',
    ],
    ['user.active', { client: 'someone@example.com' }, 'invalid_value'],
    [
      'subscription.started',
      { plan: 'pro', interval: 'month', seats: 1.5 },
      'invalid_value',
    ],
    [
      'subscription.started',
      { plan: 'pro', interval: 'month', seats: 0 },
      'invalid_value',
    ],
  ];
  for (const [name, properties, problem] of cases)
    assert.deepEqual(
      checkAnalyticsEvent(name, properties),
      { ok: false, problem },
      `${name} ${JSON.stringify(properties)}`,
    );
});

await test('the policy drops events below the minimum and disabled events', () => {
  assert.equal(meetsPriority('p0', 'p0'), true);
  assert.equal(meetsPriority('p1', 'p0'), false);
  assert.equal(meetsPriority('p0', 'p3'), true);
  assert.equal(analyticsAllows(defaultAnalyticsPolicy, 'note.edited'), true);
  assert.equal(
    analyticsAllows(defaultAnalyticsPolicy, 'ui.view_changed'),
    false,
  );
  const policy = {
    minPriority: 'p1',
    disabledEvents: ['user.active'],
  } as const;
  assert.equal(analyticsAllows(policy, 'note.edited'), false);
  assert.equal(analyticsAllows(policy, 'user.active'), false);
  assert.equal(analyticsAllows(policy, 'note.created'), true);
});

await test('a disabled event list names only catalog events', () => {
  assert.deepEqual(
    readDisabledEvents(' note.edited, ,note.edited,user.active'),
    {
      ok: true,
      events: ['note.edited', 'user.active'],
    },
  );
  assert.deepEqual(readDisabledEvents(''), { ok: true, events: [] });
  assert.deepEqual(readDisabledEvents('note.edited,note.edit'), {
    ok: false,
    unknown: ['note.edit'],
  });
});

await test('buckets hide exact counts and sizes', () => {
  assert.deepEqual([0, 1, 2, 10, 11, 100, 101].map(countBucket), [
    '0',
    '1',
    '2-10',
    '2-10',
    '11-100',
    '11-100',
    '101+',
  ]);
  assert.deepEqual(
    [0, 99_999, 100_000, 999_999, 1_000_000, 10_000_000].map(sizeBucket),
    ['<100KB', '<100KB', '<1MB', '<1MB', '<10MB', '10MB+'],
  );
});
