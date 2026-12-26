/** The names that the web app stores in a browser, against their lists. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { glob } from 'node:fs/promises';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  accountRecords,
  accountTabRecords,
  cacheNames,
  databaseNames,
  deviceRecords,
  signedInRecords,
  tabRecords,
  unsentDisplayKey,
} from '../../apps/web/src/lib/browser-records.ts';

/** Names in the source that are no store of the browser. */
const notStored = [
  // Events and channels.
  'notesapp:page-end',
  'notesapp:second-day-notes',
  'notesapp:shared-items-changed',
  'notesapp-save-open-notes',
  'notesapp-update',
  // Locks.
  'notesapp-end-session',
  'notesapp-image:',
  'notesapp-open-note:',
  'notesapp-open-tab',
  'notesapp-sync-interest:',
  'notesapp-sync-tab:',
  'notesapp:workspace-access:',
  'notesapp:left-work:',
  // Marks of the performance timeline.
  'notesapp.cached-note-open',
  'notesapp.local-draft-save',
  'notesapp.typing-handler',
  // A record of an older version, which each start removes.
  'notesapp.writing-tips:',
  // Headers.
  'notesapp-export-part',
  'notesapp-limit',
  'notesapp-missing-pictures',
  'notesapp-next-export-part',
];

const listed = new Set([
  ...accountRecords.flatMap((name) => [
    `notesapp.${name}`,
    `notesapp.${name}:`,
    `notesapp.${name}.`,
  ]),
  ...accountTabRecords,
  ...deviceRecords,
  ...signedInRecords,
  ...tabRecords,
  ...Object.keys(cacheNames),
  ...Object.keys(databaseNames),
  ...notStored,
  unsentDisplayKey,
]);

const web = fileURLToPath(new URL('../../apps/web/', import.meta.url));

async function sources() {
  const found = new Map([
    ['index.html', readFileSync(`${web}index.html`, 'utf8')],
  ]);
  for await (const path of glob('src/**/*.{ts,tsx}', { cwd: web }))
    if (!path.includes('.test.'))
      found.set(path, readFileSync(web + path, 'utf8'));
  return found;
}

await test('a sign-out knows each name that the app stores', async () => {
  const unknown = [];
  for (const [path, text] of await sources())
    for (const [, name] of text.matchAll(
      /['"`]((?:notesapp|tidy-notebook)[.:-][\w-]+[.:]?)/g,
    ))
      if (name !== undefined && !listed.has(name))
        unknown.push(`${path}: ${name}`);
  assert.deepEqual(
    unknown,
    [],
    'Add each name to a list of browser-records.ts, which says what a sign-out does with it. A name that is no store goes to the list of this test.',
  );
});

await test('only the known files write in a store of the browser', async () => {
  const writers = [];
  for (const [path, text] of await sources())
    if (
      /\.setItem\(|\b(?:writeStored|writeRecord)\(|\bindexedDB\s*\.open\(|\bcaches\s*\.open\(/.test(
        text,
      )
    )
      writers.push(path);
  assert.deepEqual(
    writers.sort(),
    [
      'src/app/display-sync.ts',
      'src/app/kept-account.ts',
      'src/app/refused-removal.ts',
      'src/app/stored-value.ts',
      'src/app/theme-loader.ts',
      'src/app/theme-painter.ts',
      'src/app/workspace-loader.ts',
      'src/features/accounts/use-workspace-invite.ts',
      'src/features/editor/use-slash-menu.ts',
      'src/features/notes/first-note-invitation.tsx',
      'src/features/notes/plan-storage-notice.tsx',
      'src/features/setup-hints/setup-hint.tsx',
      'src/lib/account-records.ts',
      'src/lib/display-settings.ts',
      'src/lib/exit-copies.ts',
      'src/lib/folder-lists.ts',
      'src/lib/kept-images.ts',
      'src/lib/kept-moves.ts',
      'src/lib/kept-note-keys.ts',
      'src/lib/opened-notes.ts',
      'src/lib/returned-notes.ts',
      'src/lib/task-words.ts',
      'src/lib/view-switch.ts',
      'src/pwa/page-store.ts',
      'src/pwa/push.ts',
      'src/pwa/reminder-displays.ts',
      'src/pwa/service-worker.ts',
      'src/pwa/shared-items.ts',
      'src/pwa/sync-tab.ts',
      'src/shell/favourites-device.ts',
      'src/shell/member-settings.ts',
      'src/shell/open-address.ts',
      'src/shell/settings-modal.tsx',
      'src/shell/tag-knowledge.ts',
      'src/shell/use-frame-size.ts',
      'src/shell/use-note-order.ts',
      'src/shell/use-persistent-storage.ts',
      'src/shell/use-sidebar-view.ts',
    ],
    'A new file writes in a store. Give its key a name of browser-records.ts, then add the file here.',
  );
});
