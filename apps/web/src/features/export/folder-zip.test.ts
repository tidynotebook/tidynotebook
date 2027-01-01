import assert from 'node:assert/strict';
import test from 'node:test';
import type { LocalFileSummary } from '@tidynotebook/sync';
import { readZip, readZipEntry } from '../import/zip-reader.ts';
import { askWithinLimits } from './folder-reads.ts';
import {
  DownloadsPausedError,
  FolderExportRefusedError,
  folderZipName,
  makeFolderZip,
  type FolderZip,
  type FolderZipPorts,
} from './folder-zip.ts';

const picture = (
  path: string,
  revision: string,
  more: Partial<LocalFileSummary> = {},
): LocalFileSummary => ({
  fileId: revision,
  path,
  kind: 'attachment',
  deleted: false,
  updatedAt: '2026-01-02T03:04:06.000Z',
  acceptedHeadRevisionId: revision,
  localHeadRevisionId: null,
  localOnly: false,
  ...more,
});

const texts: Readonly<Record<string, string>> = {
  'Work/Plan.md': '# Plan\n\n![A](../attachments/a.png) [Trip](Trips/Sea.md)',
  'Work/Trips/Sea.md':
    '![A](../../attachments/a.png)\n![B](../../attachments/b.png)',
  'Workshop/Tools.md': '![C](../attachments/c.png)',
  'Old/Work/Note.md': 'Old',
};
const notes = Object.keys(texts).map((path) => ({ fileId: path, path }));

function ports(more: Partial<FolderZipPorts> = {}): FolderZipPorts {
  return {
    listFiles: () =>
      Promise.resolve(
        ['a', 'b', 'c'].map((name) => picture(`attachments/${name}.png`, name)),
      ),
    readText: (fileId) => Promise.resolve(texts[fileId] ?? ''),
    readPicture: (revision) => Promise.resolve(new Blob([`bytes ${revision}`])),
    progress: () => {},
    signal: new AbortController().signal,
    ...more,
  };
}

async function contentOf({ file }: FolderZip): Promise<[string, string][]> {
  const entries = await readZip(file);
  return Promise.all(
    entries.map(async (entry): Promise<[string, string]> => [
      entry.path,
      new TextDecoder().decode(await readZipEntry(entry)),
    ]),
  );
}

await test('a folder export has its notes and only the pictures they show', async () => {
  const zip = await makeFolderZip('Work', notes, ports());
  assert.deepEqual(zip.left, []);
  assert.deepEqual(Object.fromEntries(await contentOf(zip)), {
    'Work/Plan.md': texts['Work/Plan.md'],
    'Work/Trips/Sea.md': texts['Work/Trips/Sea.md'],
    'attachments/a.png': 'bytes a',
    'attachments/b.png': 'bytes b',
  });
});

await test('a picture in double brackets comes with its note, and the text stays', async () => {
  const text = 'Plan ![[b.png]] and `![[c.png]]`';
  const zip = await makeFolderZip(
    'Work',
    [{ fileId: 'n', path: 'Work/Wiki.md' }],
    ports({ readText: () => Promise.resolve(text) }),
  );
  assert.deepEqual(Object.fromEntries(await contentOf(zip)), {
    'Work/Wiki.md': text,
    'attachments/b.png': 'bytes b',
  });
});

await test('the file of a folder below another one has the name of the folder', () => {
  assert.equal(folderZipName('Work/Trips'), 'Trips.zip');
});

await test('a folder export names what is not in the file and keeps the rest', async () => {
  const zip = await makeFolderZip(
    'Work',
    notes,
    ports({
      listFiles: () => Promise.resolve([picture('attachments/a.png', 'a')]),
      readText: (fileId) =>
        fileId === 'Work/Plan.md'
          ? Promise.reject(new Error('offline'))
          : Promise.resolve(texts[fileId] ?? ''),
      readPicture: () => Promise.reject(new Error('offline')),
    }),
  );
  assert.deepEqual(zip.left, [
    '1 note is not in the file, because it did not load.',
    '1 picture is not in the file, because it did not load.',
    '1 picture is not in the file, because this workspace does not have it.',
  ]);
  assert.deepEqual(
    (await contentOf(zip)).map(([path]) => path),
    ['Work/Trips/Sea.md'],
  );
});

await test('the download limit stops the pictures and not the notes', async () => {
  const many = Array.from({ length: 30 }, (_, at) => `attachments/${at}.png`);
  let reads = 0;
  const zip = await makeFolderZip(
    'Work',
    [{ fileId: 'n', path: 'Work/Many.md' }],
    ports({
      listFiles: () => Promise.resolve(many.map((path) => picture(path, path))),
      readText: () =>
        Promise.resolve(many.map((path) => `![x](../${path})`).join('\n')),
      readPicture: () => {
        reads += 1;
        return Promise.reject(new DownloadsPausedError());
      },
    }),
  );
  assert.deepEqual(zip.left, [
    '30 pictures are not in the file, because the download limit of this month is used.',
  ]);
  assert.ok(reads <= 4, String(reads));
});

await test('a folder with no notes and a folder that is too large make no file', async () => {
  await assert.rejects(
    makeFolderZip('Empty', notes, ports()),
    FolderExportRefusedError,
  );
  await assert.rejects(
    makeFolderZip('Work', notes, ports(), 20),
    FolderExportRefusedError,
  );
});

await test('a folder whose notes do not load makes no file', async () => {
  await assert.rejects(
    makeFolderZip(
      'Work',
      notes,
      ports({ readText: () => Promise.reject(new Error('offline')) }),
    ),
    (error) => !(error instanceof FolderExportRefusedError),
  );
});

await test('a stopped export ends', async () => {
  const stop = new AbortController();
  await assert.rejects(
    makeFolderZip(
      'Work',
      notes,
      ports({
        signal: stop.signal,
        readPicture: () => {
          stop.abort();
          return Promise.reject(new Error('stopped'));
        },
      }),
    ),
    { name: 'AbortError' },
  );
});

await test('a read waits as long as a busy server asks, and then goes on', async () => {
  const waits: number[] = [];
  const busy = new Response(null, {
    status: 429,
    headers: { 'retry-after': '20' },
  });
  let asked = 0;
  const answer = await askWithinLimits(
    () => {
      asked += 1;
      return Promise.resolve(
        asked < 3
          ? { error: { code: 'rate_limited' }, response: busy }
          : { data: 'text' },
      );
    },
    new AbortController().signal,
    (milliseconds) => {
      waits.push(milliseconds);
      return Promise.resolve();
    },
  );
  assert.equal(answer, 'text');
  assert.deepEqual(waits, [20_000, 20_000]);
});

await test('a read does not wait for the limit of the month', async () => {
  await assert.rejects(
    askWithinLimits(
      () =>
        Promise.resolve({
          error: { code: 'download_limit' },
          response: new Response(null, { status: 429 }),
        }),
      new AbortController().signal,
      () => assert.fail('it waited'),
    ),
    DownloadsPausedError,
  );
});
