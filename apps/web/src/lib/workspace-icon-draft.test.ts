import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeWorkspaceIconText } from '@tidynotebook/core';
import { workspaceIconDraft } from './workspace-icon-draft.ts';

await test('an unchanged icon is not sent, even when this browser cannot read it', () => {
  // A sequence that a newer server can know and this Unicode data does not.
  const unknown = '\u{1FAE8}\u{200D}\u{1F7E9}';
  assert.equal(normalizeWorkspaceIconText(unknown), null);
  const draft = workspaceIconDraft(
    { text: unknown, color: 'rose' },
    unknown,
    'rose',
  );
  assert.equal(draft.changed, false);
  const recoloured = workspaceIconDraft(
    { text: unknown, color: 'rose' },
    unknown,
    'blue',
  );
  assert.deepEqual(recoloured, {
    changed: true,
    icon: { text: unknown, color: 'blue' },
  });
});

await test('changed letters go to the server as typed, and empty letters clear them', () => {
  assert.deepEqual(workspaceIconDraft(undefined, ' ab ', null), {
    changed: true,
    icon: { text: 'ab', color: null },
  });
  assert.equal(
    workspaceIconDraft({ text: 'AB', color: null }, 'ab', null).changed,
    false,
  );
  assert.deepEqual(workspaceIconDraft({ text: 'AB', color: null }, '', null), {
    changed: true,
    icon: { text: null, color: null },
  });
  assert.equal(workspaceIconDraft(undefined, '', null).changed, false);
});
