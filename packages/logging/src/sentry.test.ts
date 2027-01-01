import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createScrubber,
  faultKey,
  removedMessage,
  type ScrubbableEvent,
} from './sentry.ts';

await test('a service lets out the shared names and its own names only', () => {
  const attributes = {
    'http.route': '/plan/:planId',
    'sentry.op': 'http.server',
    'sentry.new_in_a_release': 'a value',
    'db.query.text': 'select 1',
    'url.full': 'https://service.example/plan/1',
    own: 'yes',
    other: 'no',
  };
  const { scrubAttributes } = createScrubber({
    attributes: ['own'],
    path: () => null,
  });
  assert.deepEqual(scrubAttributes(attributes), {
    'http.route': '/plan/:planId',
    'sentry.op': 'http.server',
    own: 'yes',
  });
});

await test('a build attribute leaves only in its exact form', () => {
  const commit = 'a1'.repeat(20);
  const { scrubAttributes } = createScrubber({
    attributes: ['service.version', 'own'],
    path: () => null,
    buildForms: { 'service.version': /^[0-9a-f]{40}$/ },
  });
  const typed = { value: commit, type: 'string' };
  assert.deepEqual(
    [
      scrubAttributes({ 'service.version': commit, own: commit }),
      scrubAttributes({ 'service.version': typed }),
      scrubAttributes({ 'service.version': `${commit}a1` }),
      scrubAttributes({ 'service.version': 'my secret' }),
    ],
    [
      { 'service.version': commit, own: '[redacted]' },
      { 'service.version': typed },
      { 'service.version': '[removed]' },
      { 'service.version': '[removed]' },
    ],
  );
});

const { scrubEvent } = createScrubber({
  attributes: [],
  path: () => null,
  faultCode: (error) =>
    'refused' in error ? { code: 'core_refused', outage: false } : null,
});

const thrown = (type: string): ScrubbableEvent => ({
  exception: {
    values: [
      { type: 'Cause', value: 'person@example.com' },
      { type, value: "select 'diary' from notes" },
    ],
  },
});

await test('the code of a fault names the issue, and its message stays out', () => {
  const event = scrubEvent(
    thrown('error'),
    Object.assign(new Error('person@example.com'), {
      code: '28000',
      severity: 'FATAL',
    }),
  );
  assert.deepEqual(event, {
    exception: {
      values: [
        { type: 'Cause', value: removedMessage },
        { type: 'error', value: '28000' },
      ],
    },
    fingerprint: ['error', '28000'],
  });
});

await test('two codes at one place are two issues', () => {
  const event = scrubEvent(thrown('CoreError'), { refused: true });
  assert.deepEqual(event.fingerprint, ['{{ default }}', 'core_refused']);
  assert.notEqual(faultKey(event), faultKey(scrubEvent(thrown('CoreError'))));
});

await test('an event with no known code loses its message and its fingerprint', () => {
  for (const value of [
    'person@example.com',
    '/home/person/diary.md',
    'Bearer 4f9a8b7c6d5e4f3a2b1c',
    "select * from notes where title = 'diary'",
  ]) {
    const error = Object.assign(new Error(value), { code: value });
    const event = scrubEvent(
      {
        message: value,
        fingerprint: [value],
        exception: { values: [{ type: 'Error', value }] },
      },
      error,
    );
    assert.deepEqual(event, {
      message: removedMessage,
      exception: { values: [{ type: 'Error', value: removedMessage }] },
    });
    assert.equal(faultKey(event).includes(value), false);
  }
});
