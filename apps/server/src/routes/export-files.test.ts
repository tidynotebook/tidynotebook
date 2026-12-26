import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import test from 'node:test';
import { OperationalError } from '@tidynotebook/core';
import type { LogRecord } from '@tidynotebook/logging';
import { createLogger } from '@tidynotebook/logging';
import {
  WorkspaceUnavailableError,
  type ArchivePlanRow,
} from '@tidynotebook/storage-server';
import { ArchiveJobLeaseLostError } from '../plugins/busy.ts';
import {
  exportFiles,
  plannedEntries,
  type ExportReader,
} from './export-files.ts';
import { exportStopRecorder, recordedEntries } from './export-stops.ts';
import { archiveLength, zipArchive } from './zip.ts';

const signal = new AbortController().signal;
const updatedAt = new Date('2026-12-26T00:00:00Z');
const note: ArchivePlanRow = {
  fileId: 'note',
  path: 'Plan.md',
  kind: 'note',
  headRevisionId: 'note-1',
  size: 4,
  updatedAt,
  image: null,
};
const picture: ArchivePlanRow = {
  fileId: 'picture',
  path: 'attachments/roof.png',
  kind: 'attachment',
  headRevisionId: 'picture-1',
  size: 3,
  updatedAt,
  image: { digest: 'd', objectId: 'o' },
};

const bytes = () =>
  Promise.resolve({ stream: Readable.from([Buffer.from('png')]) });
const reader = (changes: Partial<ExportReader> = {}): ExportReader => ({
  notes: (ids) => Promise.resolve(new Map(ids.map((id) => [id, 'Plan']))),
  image: bytes,
  isPermitted: () => Promise.resolve(true),
  assertHeld: () => {},
  signal,
  ...changes,
});

/** Reads one download to its end, and answers what the log has then. */
async function download(
  changes: Partial<ExportReader>,
  isClientGone = false,
): Promise<{ readonly isWhole: boolean; readonly records: LogRecord[] }> {
  const records: LogRecord[] = [];
  const log = createLogger({ write: (record) => void records.push(record) });
  const record = exportStopRecorder(log, () => isClientGone);
  let isWhole = true;
  try {
    const entries = plannedEntries(reader(changes), [note, picture]);
    for await (const _ of recordedEntries(entries, record));
  } catch {
    isWhole = false;
  }
  return { isWhole, records };
}

await test('an export names the pictures that the server cannot find', async () => {
  const lost = (...ids: readonly string[]) => ({
    missingImages: () => Promise.resolve(new Set(ids)),
  });
  const planned = [note, picture];
  assert.deepEqual(await exportFiles(lost(), 'w', planned, false, signal), {
    files: planned,
    missing: [],
    unchecked: null,
    notice: null,
  });
  // A storage that refuses the look does not hold the export.
  assert.deepEqual(
    await exportFiles(
      { missingImages: () => Promise.resolve('refused') },
      'w',
      planned,
      false,
      signal,
    ),
    { files: planned, missing: [], unchecked: 'refused', notice: null },
  );
  const { files, missing, notice } = await exportFiles(
    lost('picture'),
    'w',
    planned,
    false,
    signal,
  );
  assert.deepEqual([files, missing], [[note], [picture]]);
  assert.ok(notice);
  assert.equal(notice.path, 'Missing pictures.txt');
  assert.match(
    notice.bytes.toString(),
    /Your notes are complete\.[^]*\nPictures:\nattachments\/roof\.png\n$/,
  );
  const part = await exportFiles(lost('picture'), 'w', planned, true, signal);
  assert.match(
    String(part.notice?.bytes),
    /one part of your export, and the notes of this part are complete\./,
  );

  const length = archiveLength([
    { path: notice.path, size: notice.bytes.length },
    ...files,
  ]);
  async function* content() {
    yield {
      ...notice,
      path: 'Missing pictures.txt',
      bytes: Buffer.from(notice?.bytes ?? ''),
      modified: updatedAt,
    };
    yield* plannedEntries(reader(), files);
  }
  const archive = await zipArchive(content()).toArray();
  assert.equal(Buffer.concat(archive).length, length);
});

await test('a download that breaks writes one record with its reason', async () => {
  const fails = (error: Error) => () => Promise.reject(error);
  const cases: readonly (readonly [string, Partial<ExportReader>])[] = [
    ['missing_bytes', { image: () => Promise.resolve(null) }],
    [
      'access_lost',
      {
        image: () => Promise.resolve(null),
        isPermitted: () => Promise.resolve(false),
      },
    ],
    ['access_lost', { image: fails(new WorkspaceUnavailableError('w')) }],
    ['missing_note', { notes: () => Promise.resolve(new Map()) }],
    [
      'changed_size',
      { notes: (ids) => Promise.resolve(new Map(ids.map((id) => [id, 'P']))) },
    ],
    ['storage_error', { image: fails(new Error('SlowDown: roof.png')) }],
    [
      'database_error',
      { image: fails(new OperationalError('unavailable', 'gone')) },
    ],
    [
      'lease_lost',
      {
        assertHeld: () => {
          throw new ArchiveJobLeaseLostError();
        },
      },
    ],
  ];
  for (const [reason, changes] of cases) {
    const { isWhole, records } = await download(changes);
    assert.equal(isWhole, false, reason);
    assert.deepEqual(
      records.map((record) => [record['event'], record['reason']]),
      [['export.stopped', reason]],
    );
    assert.doesNotMatch(JSON.stringify(records), /roof|Plan/);
  }
});

await test('a whole download and one that the person stops write no record', async () => {
  assert.deepEqual(await download({}), { isWhole: true, records: [] });
  const stopped = await download(
    { image: () => Promise.reject(new Error('The connection closed.')) },
    true,
  );
  assert.deepEqual(stopped, { isWhole: false, records: [] });
});
