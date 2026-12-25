import assert from 'node:assert/strict';
import test from 'node:test';
import { EditorState } from '@codemirror/state';
import { noteMarkdown, parsedWhole } from './language.ts';
import { buildRichWidgets, findRichRegions, widgetView } from './widgets.ts';

const address = 'https://youtu.be/dQw4w9WgXcQ?t=90';

function stateOf(doc: string, anchor = doc.length): EditorState {
  return parsedWhole(
    EditorState.create({
      doc,
      selection: { anchor },
      extensions: [noteMarkdown({ headless: true })],
    }),
  );
}

await test('a picture whose address is a video shows the card', () => {
  const [region] = findRichRegions(stateOf(`![Rake|300](${address})\n`));
  assert.ok(region !== undefined);
  assert.equal(region.kind, 'video');
  assert.equal(region.block, true);
  assert.deepEqual(widgetView(region, { onOpenImage: () => undefined }), {
    kind: 'video',
    card: {
      title: 'Rake',
      action: 'Open on YouTube',
      label: 'Open on YouTube: Rake',
      href: address,
    },
  });
});

await test('a video in a line of text and in a reference shows the card', () => {
  const [inline] = findRichRegions(stateOf(`See ![](${address}) now.\n`));
  assert.equal(inline?.kind, 'video');
  assert.equal(inline.block, false);
  const [reference] = findRichRegions(
    stateOf(`![Rake][v]\n\n[v]: ${address}\n`),
  );
  assert.equal(reference?.kind, 'video');
});

await test('a cursor in the source of a video shows the source', () => {
  const doc = `![Rake](${address})\n\nText`;
  assert.equal(buildRichWidgets(stateOf(doc), {}).widgets.size, 1);
  assert.equal(buildRichWidgets(stateOf(doc, 4), {}).widgets.size, 0);
});

await test('a usual link to a video shows no card', () => {
  for (const doc of [`${address}\n\n`, `[Rake](${address})\n\n`])
    assert.deepEqual(findRichRegions(stateOf(doc)), []);
});
