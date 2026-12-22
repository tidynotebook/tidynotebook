import assert from 'node:assert/strict';
import test from 'node:test';
import { createScrubber } from './sentry.ts';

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
