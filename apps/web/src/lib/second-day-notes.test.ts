import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { memberSettingsKey } from './member-settings.ts';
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
    firstId: 'first',
    isGone: false,
  } as const;
  keepSecondDayNote(...member, notice);
  keepSecondDayNote(...member, { ...notice, fileId: 'empty', isGone: true });
  const kept = { day: '2026-12-31', firstId: 'first' };
  assert.deepEqual(secondDayNotes(...member), [
    { ...kept, fileId: 'empty', isGone: true },
    { ...kept, fileId: 'mine', isGone: false },
  ]);
  forgetSecondDayNote(...member, 'mine');
  assert.deepEqual(
    secondDayNotes(...member).map(({ fileId }) => fileId),
    ['empty'],
  );
  assert.notEqual(storedSecondDayNotes(...member), '');
  forgetSecondDayNote(...member, 'empty');
  assert.equal(storedSecondDayNotes(...member), '');
  assert.equal(changes, 4);
  stop();
});
