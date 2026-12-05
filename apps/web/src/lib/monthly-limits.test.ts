import assert from 'node:assert/strict';
import test from 'node:test';
import {
  monthEndText,
  monthNotices,
  openMonth,
  transferLines,
  transferUsage,
} from './monthly-limits.ts';
import {
  hasProblemSentence,
  problemLimit,
  problemSentence,
} from './problem-text.ts';

const october = openMonth(new Date('2026-10-04T10:00:00.000Z'));

await test('each transfer meter keeps the name, text, use and limit of its line', () => {
  const month = { ...october, publishedTransferBytes: 89, downloadBytes: 90 };
  const controls = {
    publishedTransferLimitBytes: 100,
    downloadLimitBytes: 100,
  };
  assert.deepEqual(transferUsage(month, controls), [
    {
      label: 'Published pages transfer this month',
      value: 89,
      max: 100,
      text: 'This month: 89 bytes of 100 bytes sent by published pages',
    },
    {
      label: 'Downloads this month',
      value: 90,
      max: 100,
      text: 'This month: 90 bytes of 100 bytes downloaded',
    },
  ]);
  assert.deepEqual(
    transferUsage(month, {
      publishedTransferLimitBytes: null,
      downloadLimitBytes: null,
    }),
    [],
  );
  assert.deepEqual(
    transferUsage(month, {
      ...controls,
      publishedTransferLimitBytes: null,
    }).map((usage) => usage.label),
    ['Downloads this month'],
  );
  assert.deepEqual(
    transferUsage(month, { ...controls, downloadLimitBytes: null }).map(
      (usage) => usage.label,
    ),
    ['Published pages transfer this month'],
  );
  assert.deepEqual(
    transferLines(month, controls),
    transferUsage(month, controls).map((usage) => usage.text),
  );
});

await test('an account that nothing stopped has no notice', () => {
  assert.deepEqual(october, {
    month: '2026-10',
    endsAt: '2026-11-01T00:00:00.000Z',
    publishedTransferBytes: 0,
    downloadBytes: 0,
    publishedPagesClosed: false,
    downloadsPaused: false,
    uploadsPaused: false,
    imagesPaused: false,
  });
  assert.deepEqual(monthNotices(october, 'en-GB'), []);
});

await test('each closure has one notice with its cause and the date it ends', () => {
  const states = [
    'downloadsPaused',
    'uploadsPaused',
    'imagesPaused',
    'publishedPagesClosed',
  ] as const;
  const notices = states.map((state) => {
    const found = monthNotices({ ...october, [state]: true }, 'en-GB');
    assert.equal(found.length, 1, state);
    return found[0] ?? '';
  });
  for (const notice of notices) {
    assert.match(notice, /1 November 2026/);
    // No code, no identifier and no raw instant reaches the person.
    assert.doesNotMatch(notice, /_|2026-11-01|T00/);
    assert.doesNotMatch(notice, /[\u2013\u2014]/);
  }
  assert.equal(new Set(notices).size, notices.length);
  assert.match(notices[0] ?? '', /download limit/);
  assert.match(notices[1] ?? '', /New images and imports/);
  assert.match(notices[2] ?? '', /Images do not load/);
  assert.match(notices[3] ?? '', /published pages show a closed page/);
  assert.equal(
    monthNotices(
      {
        ...october,
        downloadsPaused: true,
        uploadsPaused: true,
        imagesPaused: true,
        publishedPagesClosed: true,
      },
      'en-GB',
    ).length,
    4,
  );
});

await test('download notices omit exports when their access is unknown', () => {
  assert.deepEqual(
    monthNotices({ ...october, downloadsPaused: true }, 'en-GB', 'unknown'),
    [
      'Downloads and full sync resume on 1 November 2026. You can still write and save notes.',
    ],
  );
});

await test('the end of a month is a plain date in UTC', () => {
  assert.equal(
    monthEndText('2027-01-01T00:00:00.000Z', 'en-GB'),
    '1 January 2027',
  );
  assert.equal(monthEndText('not a date', 'en-GB'), 'the next month');
});

await test('a transfer line shows only for a limit that the account has', () => {
  const month = {
    ...october,
    publishedTransferBytes: 1536,
    downloadBytes: 0,
  };
  assert.deepEqual(
    transferLines(month, {
      publishedTransferLimitBytes: null,
      downloadLimitBytes: null,
    }),
    [],
  );
  assert.deepEqual(
    transferLines(month, {
      publishedTransferLimitBytes: 1024 * 1024,
      downloadLimitBytes: 2048,
    }),
    [
      'This month: 1.5 KB of 1 MB sent by published pages',
      'This month: 0 bytes of 2 KB downloaded',
    ],
  );
});

await test('the refusals of a month have a sentence of their own', () => {
  for (const code of ['download_limit', 'storage_busy']) {
    assert.equal(hasProblemSentence(code), true, code);
    assert.doesNotMatch(problemSentence(code, 429), /_/);
  }
});

await test('an image past the read cap of the server does not blame the download limit', () => {
  // Review of PR 290. An attachment answers download_limit past the read
  // cap of the server too, and the message named the download limit of the
  // person. The problem names the limit, and each limit has its sentence.
  const reads = problemSentence('download_limit', 429, 'object_reads');
  const downloads = problemSentence('download_limit', 429, 'downloads');
  assert.notEqual(reads, downloads);
  assert.doesNotMatch(reads, /download limit/);
  assert.match(reads, /Images load again next month/);
  assert.match(downloads, /download limit/);
  assert.equal(
    problemSentence('storage_busy', 503, 'object_writes'),
    problemSentence('storage_busy', 503),
  );
  // A limit on another code, or a limit that is not known, changes nothing.
  assert.equal(
    problemSentence('not_found', 404, 'object_reads'),
    problemSentence('not_found', 404),
  );
  assert.equal(
    problemSentence('download_limit', 429, 'a_newer_limit'),
    downloads,
  );
  assert.equal(
    problemLimit({ code: 'download_limit', limit: 'object_reads' }),
    'object_reads',
  );
  assert.equal(problemLimit({ code: 'download_limit' }), null);
  assert.equal(problemLimit(null), null);
});
