import assert from 'node:assert/strict';
import test from 'node:test';
import {
  acceptDocumentWork,
  type DocumentSave,
  type HeadState,
  type RevisionInput,
} from '@tidynotebook/core';
import { createDocumentService } from './document-service.ts';

const service = createDocumentService();
const fileId = '00000000-0000-4000-8000-00000000000a';
const words = 'All the words.';
const stored = service.start(words);

function revision(
  work: DocumentSave['work'],
  change: Partial<RevisionInput> = {},
): RevisionInput {
  return {
    id: '00000000-0000-4000-8000-0000000000a1',
    fileId,
    parents: [],
    path: 'Plan.md',
    deleted: false,
    content: {
      kind: 'markdown',
      document: { work, epoch: 1, observed: service.observe(stored) },
    },
    clientTime: '2026-12-24T00:00:00.000Z',
    message: null,
    restoredFrom: null,
    ...change,
  };
}

function edit(text: string): DocumentSave['work'] {
  const written = service.replaceText(stored, text);
  assert.ok(written.ok);
  return {
    kind: 'update',
    update: service.delta(written.value.bytes, service.stateVector(stored)),
  };
}

/** What the workspace accepts for a note that is live or in Trash. */
async function accept(place: 'live' | 'trash', ...saves: RevisionInput[]) {
  const head: HeadState = {
    revisionId: '00000000-0000-4000-8000-0000000000a0',
    path: 'Plan.md',
    deleted: place === 'trash',
  };
  const accepted = await acceptDocumentWork(
    service,
    new Map([[fileId, { bytes: stored, epoch: 1 }]]),
    new Map([[fileId, head]]),
    saves,
  );
  assert.ok(accepted.ok);
  const [document] = accepted.value.documents;
  assert.ok(document);
  return { document, revisions: accepted.value.revisions };
}

/** The text after `update` on a device that holds `held` of the note. */
function textOn(held: Uint8Array, update: Uint8Array): string {
  const applied = service.apply(held, update);
  assert.ok(applied.ok);
  return applied.value.text;
}

const nothing = service.start('');

const returns: Record<string, readonly [string, ...RevisionInput[]]> = {
  'a restore from Trash': [words, revision({ kind: 'text', text: words })],
  'a restore of an earlier text': [
    'Earlier.',
    revision({ kind: 'text', text: 'Earlier.' }),
  ],
  'an edit of a device that did not see the deletion': [
    `${words} More.`,
    revision(edit(`${words} More.`)),
  ],
  'a restore after a save that stays in Trash': [
    words,
    revision({ kind: 'none' }),
    revision({ kind: 'text', text: words }),
  ],
};

for (const [name, [text, ...saves]] of Object.entries(returns))
  await test(`${name} gives the whole note to every device`, async () => {
    const { document } = await accept('trash', ...saves);
    assert.equal(textOn(nothing, document.update), text);
    assert.equal(textOn(stored, document.update), text);
  });

await test('a device keeps its unsent words when a note comes back from Trash', async () => {
  const { document } = await accept(
    'trash',
    revision({ kind: 'text', text: words }),
  );
  const unsent = service.replaceText(stored, `${words} Unsent.`);
  assert.ok(unsent.ok);
  assert.equal(textOn(unsent.value.bytes, document.update), `${words} Unsent.`);
});

await test('a save sends only its own work when the note does not come back', async () => {
  const small = async (
    place: 'live' | 'trash',
    ...saves: RevisionInput[]
  ): Promise<number> =>
    (await accept(place, ...saves)).document.update.byteLength;
  const none = revision({ kind: 'none' });
  const gone = revision({ kind: 'none' }, { deleted: true });
  const restored = revision({ kind: 'text', text: words });
  assert.ok((await small('live', none)) < words.length);
  assert.ok((await small('live', gone)) < words.length);
  assert.ok((await small('trash', none)) < words.length);
  assert.ok((await small('trash', restored, gone)) < words.length);
});
