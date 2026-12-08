import assert from 'node:assert/strict';
import test from 'node:test';
import type { LegalDocuments } from '@notesapp/core';
import { openConsentWatch } from './consent-watch.ts';

function documents(termsVersion: string): LegalDocuments {
  return {
    terms: { url: 'https://notes.invalid/terms', version: termsVersion },
    privacy: { url: 'https://notes.invalid/privacy', version: '1' },
  };
}

await test('a change of a version changes the key and calls each listener', async () => {
  let stored: LegalDocuments | null = documents('1');
  const watch = await openConsentWatch({
    documents: () => Promise.resolve(stored),
    intervalMs: 60_000,
  });
  let changes = 0;
  watch.onChange(() => {
    changes += 1;
  });
  const first = watch.key();
  await watch.refresh();
  assert.equal(changes, 0);
  stored = {
    ...documents('1'),
    terms: { url: 'https://other.invalid', version: '1' },
  };
  await watch.refresh();
  assert.equal(watch.key(), first, 'only a version is part of the key');
  stored = documents('2');
  await watch.refresh();
  assert.notEqual(watch.key(), first);
  assert.equal(changes, 1);
  stored = null;
  await watch.refresh();
  assert.equal(changes, 2);
  watch.close();
});

await test('a refresh during a read reads again, and a failed read keeps the key', async () => {
  let stored = documents('1');
  let release: () => void = () => {};
  let hold = false;
  let fail = false;
  const watch = await openConsentWatch({
    documents: async () => {
      if (fail) throw new Error('The store is unavailable.');
      const seen = stored;
      if (hold) {
        hold = false;
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      }
      return seen;
    },
    intervalMs: 60_000,
  });
  const first = watch.key();
  hold = true;
  const slow = watch.refresh();
  stored = documents('2');
  const second = watch.refresh();
  release();
  await Promise.all([slow, second]);
  assert.notEqual(watch.key(), first);
  const changed = watch.key();
  fail = true;
  await watch.refresh();
  assert.equal(watch.key(), changed);
  watch.close();
});
