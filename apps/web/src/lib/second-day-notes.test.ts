import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { memberSettingsKey } from './member-settings.ts';
import { holdOpenNote } from './open-note-lock.ts';
import {
  dayNotesOf,
  forgetSecondDayNote,
  keepSecondDayNote,
  secondDayNotes,
} from './second-day-notes.ts';
import { onSecondDayNotes, storedSecondDayNotes } from './second-day-record.ts';

const page = new Window({ url: 'https://notes.example.test/' });
Object.defineProperty(globalThis, 'window', { value: page });
Object.defineProperty(globalThis, 'Event', { value: page.Event });

const member = ['me', 'area'] as const;
const path = 'Journal/2026-12-31.md';

const store = {
  readCachedNote: async (_account: string, _area: string, fileId: string) =>
    fileId === 'template'
      ? { text: '# {{title}} at {{time}}, {{date:D MMMM}}\n' }
      : null,
};

page.localStorage.setItem(
  memberSettingsKey('daily-notes', ...member),
  JSON.stringify({
    templateFileId: 'template',
    openOnStart: false,
    folder: 'Journal',
    format: 'YYYY-MM-DD',
  }),
);

await test('the settings of the member say which note is the note of a day', async () => {
  const { isDayPath, firstText } = dayNotesOf(store, ...member);
  assert.equal(isDayPath(path), true);
  assert.equal(isDayPath('Journal/2026-12-31 2.md'), false);
  assert.equal(isDayPath('Daily notes/2026-12-31.md'), false);
  const other = dayNotesOf(store, 'me', 'other area');
  assert.equal(other.isDayPath('Daily notes/2026-12-31.md'), true);
  assert.equal(other.isDayPath('New note.md'), false);
  const madeAt = new Date(2026, 11, 25, 9, 5).toISOString();
  assert.equal(
    await firstText(path, madeAt),
    '# 2026-12-31 at 09:05, 31 December\n',
  );
});

await test('a favourite and an open note are in use', async () => {
  const { whileUnused } = dayNotesOf(store, ...member);
  const isUnused = async (fileId: string): Promise<boolean> => {
    let ran = false;
    await whileUnused(fileId, async () => {
      ran = true;
    });
    return ran;
  };
  assert.equal(await isUnused('mine'), true);
  const close = holdOpenNote('mine');
  assert.equal(await isUnused('mine'), false);
  close();
  page.localStorage.setItem(
    memberSettingsKey('favourites', ...member),
    JSON.stringify({ items: [{ kind: 'note', fileId: 'liked' }] }),
  );
  assert.equal(await isUnused('liked'), false);
});

await test('a second note of a day stays known until the person reads it', () => {
  assert.equal(storedSecondDayNotes(...member), '');
  let changes = 0;
  const stop = onSecondDayNotes(() => {
    changes += 1;
  });
  const notice = {
    kind: 'second-day-note',
    fileId: 'mine',
    path,
  } as const;
  keepSecondDayNote(...member, notice);
  keepSecondDayNote(...member, { ...notice, fileId: 'other' });
  assert.deepEqual(secondDayNotes(...member), [
    { fileId: 'other', day: '2026-12-31' },
    { fileId: 'mine', day: '2026-12-31' },
  ]);
  forgetSecondDayNote(...member, 'mine');
  assert.deepEqual(
    secondDayNotes(...member).map(({ fileId }) => fileId),
    ['other'],
  );
  assert.notEqual(storedSecondDayNotes(...member), '');
  forgetSecondDayNote(...member, 'other');
  assert.equal(storedSecondDayNotes(...member), '');
  assert.equal(changes, 4);
  stop();
});
