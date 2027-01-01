import assert from 'node:assert/strict';
import test from 'node:test';
import type { ErrorEvent } from '@sentry/browser';
import {
  createPageLimit,
  deniedUrls,
  ignoredErrors,
  routeTemplate,
  scrubReport,
} from './error-reports.ts';

function errorEvent(type: string, colno: number): ErrorEvent {
  return {
    type: undefined,
    event_id: 'e'.repeat(32),
    timestamp: 1,
    message: 'note text',
    extra: { title: 'secret' },
    user: { id: 'x', email: 'a@example.com' },
    breadcrumbs: [{ message: 'note text' }],
    // The server adds the debug images of its own build, so a report never
    // carries those of the browser.
    debug_meta: {
      images: [
        {
          type: 'sourcemap',
          code_file: 'https://app.example.com/assets/start-a.js',
          debug_id: '00000000-0000-4000-8000-000000000000',
        },
      ],
    },
    request: { url: 'https://app.example.com/w/1?q=secret' },
    exception: {
      values: [
        {
          type,
          value: 'Cannot read title of note text',
          mechanism: { type: 'onerror', handled: false, data: { x: 'y' } },
          stacktrace: {
            frames: [
              {
                filename: 'https://app.example.com/assets/start-a.js',
                lineno: 1,
                colno,
              },
            ],
          },
        },
      ],
    },
  };
}

await test('a page path keeps only its words', () => {
  assert.equal(
    routeTemplate('/w/0b6f2d1c-9e01/notes/abc123'),
    '/w/:id/notes/:id',
  );
  assert.equal(routeTemplate('/settings/profile'), '/settings/profile');
  assert.equal(routeTemplate('/'), '/');
});

await test('a report loses the message, the context and the query', () => {
  const build = {
    version: '0.39.0+main.aaaaaaaa',
    commit: 'a'.repeat(40),
  };
  const report = scrubReport(errorEvent('TypeError', 7), '/w/0b6f2d1c', build);
  assert.deepEqual(report, {
    release: `core@${build.commit}`,
    tags: { app_version: build.version },
    type: undefined,
    event_id: 'e'.repeat(32),
    timestamp: 1,
    request: { url: '/w/:id' },
    exception: {
      values: [
        {
          type: 'TypeError',
          value: '[removed]',
          mechanism: { type: 'onerror', handled: false },
          stacktrace: {
            frames: [
              {
                filename: 'https://app.example.com/assets/start-a.js',
                lineno: 1,
                colno: 7,
              },
            ],
          },
        },
      ],
    },
  });
});

await test('one page sends three reports of an error and ten in all', () => {
  const allows = createPageLimit();
  const repeats = Array.from({ length: 5 }, () =>
    allows(errorEvent('TypeError', 1)),
  );
  assert.deepEqual(repeats, [true, true, true, false, false]);
  const others = Array.from({ length: 10 }, (_, index) =>
    allows(errorEvent('RangeError', index)),
  );
  assert.equal(others.filter(Boolean).length, 7);
});

await test('the filters name only noise that is not ours', () => {
  assert.equal(
    deniedUrls.some((url) => url.test('chrome-extension://abc/content.js')),
    true,
  );
  assert.equal(
    deniedUrls.some((url) => url.test('https://app.example.com/assets/a.js')),
    false,
  );
  assert.equal(ignoredErrors.length, 3);
});
