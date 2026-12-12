import assert from 'node:assert/strict';
import test from 'node:test';
import { legacyWelcomeNotePath, welcomeNotePath } from '@tidynotebook/core';
import { hasOnlyWelcomeNote } from './first-note.ts';
import type { NoteSummary } from './note-list.ts';

const welcome: NoteSummary = {
  path: welcomeNotePath,
  fileId: 'welcome',
  createdAt: '2026-12-04T00:00:00Z',
  updatedAt: '2026-12-04T00:00:00Z',
  localOnly: false,
  unsent: false,
};

await test('the invitation needs the server welcome note and no other note', () => {
  assert.equal(hasOnlyWelcomeNote([welcome]), true);
  assert.equal(
    hasOnlyWelcomeNote([{ ...welcome, path: legacyWelcomeNotePath }]),
    true,
  );
  assert.equal(hasOnlyWelcomeNote([]), false);
  assert.equal(
    hasOnlyWelcomeNote([welcome, { ...welcome, path: 'Daily/2026-12-04.md' }]),
    false,
  );
  assert.equal(
    hasOnlyWelcomeNote([{ ...welcome, path: 'My notes.md' }]),
    false,
  );
  assert.equal(hasOnlyWelcomeNote([{ ...welcome, localOnly: true }]), false);
  assert.equal(hasOnlyWelcomeNote([{ ...welcome, unsent: true }]), false);
  assert.equal(
    hasOnlyWelcomeNote([{ ...welcome, updatedAt: '2026-12-04T00:01:00Z' }]),
    false,
  );
});
