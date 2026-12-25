/** The rules of added lines, and of the daily note that gets them. */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { DailyNoteSettings } from '../daily-notes/model.ts';
import { dailyNoteFor, linesAt } from './append.ts';
import type { FileRecord, RevisionRecord } from './ports.ts';

await test('added lines are whole lines and change nothing else', () => {
  for (const [source, lines, offset, expected] of [
    ['', 'One', 0, 'One'],
    ['Old', 'New', 3, 'Old\nNew'],
    ['Old\n', 'New\n', 4, 'Old\nNew\n'],
    ['Old\r\n', 'New', 5, 'Old\r\nNew'],
    ['Old\n\n', 'New', 5, 'Old\n\nNew'],
    ['# A\nx\n# B', 'New', 6, '# A\nx\nNew\n# B'],
    ['# A\nx\n# B', 'New\n', 6, '# A\nx\nNew\n# B'],
    ['# B', 'New', 0, 'New\n# B'],
    ['x\nB\n=', 'New', 2, 'x\nNew\n\nB\n='],
    ['x\nB\n=', 'New\n', 2, 'x\nNew\n\nB\n='],
    ['x\nB\n=', 'New\n\n', 2, 'x\nNew\n\nB\n='],
    ['x\r\nB\r\n=', 'New\r\n\r\n', 3, 'x\r\nNew\r\n\r\nB\r\n='],
  ] as const)
    assert.equal(
      source.slice(0, offset) +
        linesAt(source, lines, offset) +
        source.slice(offset),
      expected,
    );
});

const live = (fileId: string, more: Partial<FileRecord> = {}): FileRecord => ({
  fileId,
  path: `${fileId}.md`,
  kind: 'note',
  headRevisionId: `${fileId}-head`,
  deleted: false,
  createdAt: '2030-01-01T00:00:00.000Z',
  updatedAt: '2030-01-01T00:00:00.000Z',
  ...more,
});

/** The daily note of 31 January 2030, at 20:30 in UTC, for a member in India. */
async function daily(
  files: readonly FileRecord[],
  texts: Readonly<Record<string, string>>,
  settings: Partial<DailyNoteSettings> | null = null,
) {
  const asked: unknown[] = [];
  const found = await dailyNoteFor(
    {
      dailyNoteSettings: () =>
        Promise.resolve(
          settings === null
            ? null
            : {
                templateFileId: null,
                openOnStart: false,
                folder: 'Log',
                format: 'YYYY/MM-DD',
                ...settings,
              },
        ),
      listFiles: ({ path }) => {
        asked.push(path);
        return Promise.resolve({
          files: files.filter((file) => !file.deleted && file.path === path),
          nextCursor: null,
        });
      },
      file: (id) =>
        Promise.resolve(files.find(({ fileId }) => fileId === id) ?? null),
      revision: (revisionId) => {
        const fileId = revisionId.replace('-head', '');
        const text = texts[fileId];
        if (text === undefined) return Promise.resolve(null);
        const revision: RevisionRecord = {
          revisionId,
          fileId,
          path: `${fileId}.md`,
          kind: 'note',
          deleted: false,
          parents: [],
          digest: '',
          size: 0,
          text,
          objectId: null,
          message: null,
          restoredFrom: null,
          clientTime: '2030-01-01T00:00:00.000Z',
          serverTime: '2030-01-01T00:00:00.000Z',
          epoch: 3,
          document: null,
          merged: false,
        };
        return Promise.resolve(revision);
      },
    },
    {
      date: { year: 2030, month: 1, day: 31 },
      instant: new Date('2030-01-30T20:30:00.000Z'),
      timeZone: 'Asia/Kolkata',
      newFileId: 'new',
    },
  );
  return { found, asked };
}

await test('a new daily note has the path of the settings and the filled template', async () => {
  const template = { template: '# {{title}}\n{{date}} {{time}}\n' };
  assert.deepEqual(await daily([], {}), {
    found: {
      ok: true,
      value: { path: 'Daily notes/2030-01-31.md', text: '' },
    },
    asked: ['Daily notes/2030-01-31.md'],
  });
  const named = { templateFileId: 'template' };
  const filled = await daily([live('template')], template, named);
  assert.deepEqual(filled.found, {
    ok: true,
    value: { path: 'Log/2030/01-31.md', text: '# 01-31\n2030-01-31 02:00\n' },
  });
  // A template that is no live note any more leaves the new note empty.
  for (const files of [
    [],
    [live('template', { deleted: true })],
    [live('template', { kind: 'attachment' })],
  ]) {
    const { found } = await daily(files, template, named);
    assert.ok(found.ok);
    assert.equal(found.value.text, '');
  }
});

await test('the daily note that is there gets the lines, and no other file does', async () => {
  const path = 'Daily notes/2030-01-31.md';
  const note = live('today', { path });
  const { found } = await daily([note], { today: 'Text' });
  assert.deepEqual(found, {
    ok: true,
    value: { file: note, head: 'today-head', epoch: 3, text: 'Text' },
  });
  const taken = await daily([live('today', { path, kind: 'attachment' })], {});
  assert.deepEqual(taken.found, {
    ok: false,
    error: { code: 'path_conflict', fileIds: ['today'] },
  });
});
