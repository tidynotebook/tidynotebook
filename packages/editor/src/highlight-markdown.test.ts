import assert from 'node:assert/strict';
import test from 'node:test';
import { syntaxTree } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { parseMarkdown } from '@tidynotebook/markdown';
import { contentText } from './heading-text.ts';
import { noteMarkdownExtensions, parsedWhole } from './language.ts';
import { htmlToMarkdown } from './paste.ts';

function parsed(doc: string): EditorState {
  return parsedWhole(
    EditorState.create({
      doc,
      extensions: [noteMarkdownExtensions({ headless: true })],
    }),
  );
}

function editorHighlights(doc: string): readonly string[] {
  const found: string[] = [];
  syntaxTree(parsed(doc)).iterate({
    enter: ({ name, from, to }) => {
      if (name === 'Highlight') found.push(`${String(from)}-${String(to)}`);
    },
  });
  return found;
}

/** What the test reads of a node of the published page. */
type PageNode = {
  readonly type: string;
  readonly position?:
    | {
        readonly start: { readonly offset?: number | undefined };
        readonly end: { readonly offset?: number | undefined };
      }
    | undefined;
  readonly children?: readonly PageNode[];
};

function pageHighlights(doc: string): readonly string[] {
  const found: string[] = [];
  const walk = (node: PageNode): void => {
    const { start, end } = node.position ?? {};
    if (node.type === 'highlight')
      found.push(`${String(start?.offset)}-${String(end?.offset)}`);
    node.children?.forEach(walk);
  };
  walk(parseMarkdown(doc));
  return found;
}

await test('the editor and the published page read the same highlights', () => {
  const pieces = ['==', '==', '=', 'a', 'b', ' ', '中', '.', '\\', '(', '\n'];
  let seed = 7;
  const next = (below: number): number => {
    seed = (seed * 48_271) % 2_147_483_647;
    return seed % below;
  };
  let held = 0;
  for (let round = 0; round < 3000; round += 1) {
    const doc = Array.from(
      { length: 2 + next(12) },
      () => pieces[next(pieces.length)],
    ).join('');
    const page = pageHighlights(doc);
    held += page.length;
    assert.deepEqual(editorHighlights(doc), page, JSON.stringify(doc));
  }
  assert.ok(held > 200, String(held));
  for (const doc of [
    '==a **b** c== and **d ==e== f**',
    '- ==a==\n- [ ] ==b==\n\n> ==c==',
    '| ==a== |\n| --- |\n| b ==c== |',
    '`==a==` ==`b==`==',
  ])
    assert.deepEqual(editorHighlights(doc), pageHighlights(doc), doc);
});

await test('the outline and a paste know the highlight', () => {
  const state = parsed('# One ==two== three');
  assert.equal(contentText(state, 2, state.doc.length), 'One two three');
  assert.equal(
    htmlToMarkdown('<p>One <mark>two</mark> three</p>'),
    'One ==two== three',
  );
});
