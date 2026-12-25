import assert from 'node:assert/strict';
import test from 'node:test';
import type { RecoveryRecord } from '@tidynotebook/sync';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { parkedSaves } from '../../lib/parked-saves.ts';
import { ParkedSaveRow } from './attention.tsx';

const now = new Date('2026-09-10T12:00:00.000Z');

/** The row of one kept text. */
function rowOf(
  reason: RecoveryRecord['reason'],
  problem: string | null = null,
): string {
  const [save] = parkedSaves([
    {
      recoveryId: 'kept',
      fileId: 'note',
      path: 'Plan.md',
      text: 'Text',
      reason,
      code: null,
      mutationId: null,
      createdAt: now.toISOString(),
      noteRefusal: null,
      serverOrigin: 'https://notes.example.test',
      accountId: 'me',
      workspaceId: 'area',
    },
  ]);
  assert.ok(save);
  return renderToStaticMarkup(
    createElement(ParkedSaveRow, {
      save,
      now,
      problem,
      onRetry: () => Promise.resolve(),
      onSaveAsNew: () => {},
      onDiscard: () => {},
      stays: () => Promise.resolve(false),
      localDownload: false,
      upgrade: false,
    }),
  );
}

/** The buttons of the row of one kept text, by their names. */
const buttonsOf = (reason: RecoveryRecord['reason']): string[] =>
  [...rowOf(reason).matchAll(/aria-label="([^"]*)"/g)].map(
    ([, name]) => name ?? '',
  );

await test('a row states why its last action did not work', () => {
  const problem = 'The note is in Trash.';
  assert.ok(rowOf('save_refused', problem).includes(problem));
  assert.ok(!rowOf('save_refused').includes('role="alert"'));
});

await test('only a note that still exists can take its kept text again', () => {
  const retry = 'Retry the save of Plan';
  const saveAsNew = 'Save as new note from Plan';
  assert.ok(buttonsOf('save_refused').includes(retry));
  assert.ok(buttonsOf('save_refused').includes(saveAsNew));
  assert.ok(!buttonsOf('purged').includes(retry));
  assert.ok(buttonsOf('purged').includes(saveAsNew));
});
