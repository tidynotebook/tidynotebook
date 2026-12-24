import assert from 'node:assert/strict';
import test from 'node:test';
import { syntaxTree } from '@codemirror/language';
import { EditorSelection, EditorState } from '@codemirror/state';
import { parseMarkdown } from '@tidynotebook/markdown';
import { contentText } from './heading-text.ts';
import { noteMarkdownExtensions, parsedWhole } from './language.ts';
import { toggleInlineSpec } from './inline-toggle.ts';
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

await test('a paste writes only the highlights that work', () => {
  for (const [html, expected] of [
    ['un<mark>believ</mark>able', 'unbelievable'],
    ['un<span><mark>believ</mark></span>able', 'unbelievable'],
    ['a<mark> b </mark>c', 'a ==b== c'],
    ['<mark>a</mark><mark>b</mark>', '==ab=='],
    ['<mark>a <mark>b</mark></mark>', '==a b=='],
    ['<b><mark> a </mark></b>', '**==a==**'],
    [
      'a <mark><b>b</b></mark>, <a href="/c"><mark>c</mark></a>',
      'a ==**b**==, [==c==](/c)',
    ],
    ['a<mark> </mark>b', 'a b'],
    ['a \uFDD0b\uFDD1 c', 'a b c'],
  ] as const)
    assert.equal(htmlToMarkdown(`<p>${html}</p>`), expected, html);
  for (const [html, expected] of [
    ['<ul><li>un<mark>believ</mark>able</li></ul>', '- unbelievable'],
    ['<ul><li><mark>a</mark><mark>b</mark></li></ul>', '- ==ab=='],
    ['<ul><li>a <mark>b</mark> c</li></ul>', '- a ==b== c'],
    ['un<mark>believ</mark>able', 'unbelievable'],
    ['<mark>a</mark><mark>b</mark>', '==ab=='],
    ['<div>un<mark>believ</mark>able</div>', 'unbelievable'],
    ['<blockquote><mark>a</mark><mark>b</mark></blockquote>', '> ==ab=='],
    ['&#xFDD0;b&#64977; c', 'b c'],
  ] as const)
    assert.equal(htmlToMarkdown(html), expected, html);
});

await test('the command highlights whole words and takes the marks away', () => {
  for (const [doc, from, to, expected] of [
    ['an unbelievable day', 5, 11, 'an ==unbelievable== day'],
    ['an unbelievable day', 7, 7, 'an ==unbelievable== day'],
    ['a (b) c', 2, 5, 'a ==(b)== c'],
    ['a  b', 2, 2, 'a ==== b'],
    ['단어는', 0, 2, '==단어==는'],
    ['यह हिन्दी है', 5, 5, 'यह ==हिन्दी== है'],
    ['a cafe\u0301 b', 3, 3, 'a ==cafe\u0301== b'],
  ] as const) {
    const state = EditorState.create({
      doc,
      selection: { anchor: from, head: to },
    });
    const set = state.update(toggleInlineSpec(state, '==')).state;
    assert.equal(set.doc.toString(), expected);
    assert.equal(
      set.update(toggleInlineSpec(set, '==')).state.doc.toString(),
      doc,
    );
  }
});

await test('two selections in one word make one highlight', () => {
  for (const [ranges, expected] of [
    [
      [
        [4, 4],
        [8, 8],
      ],
      'an ==unbelievable== day',
    ],
    [
      [
        [4, 7],
        [6, 9],
      ],
      'an ==unbelievable== day',
    ],
    [
      [
        [0, 1],
        [5, 5],
      ],
      '==an== ==unbelievable== day',
    ],
  ] as const) {
    const state = EditorState.create({
      doc: 'an unbelievable day',
      extensions: [EditorState.allowMultipleSelections.of(true)],
      selection: EditorSelection.create(
        ranges.map(([from, to]) => EditorSelection.range(from, to)),
      ),
    });
    const set = state.update(toggleInlineSpec(state, '==')).state;
    assert.equal(set.doc.toString(), expected);
    assert.equal(
      set.update(toggleInlineSpec(set, '==')).state.doc.toString(),
      'an unbelievable day',
    );
  }
});
