/** The tags in the text of a note: where they stand and which ones a list offers. */
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete';
import { EditorState } from '@codemirror/state';
import { extractTags } from '@tidynotebook/markdown';
import { seededRandom } from '../../markdown/test-data/random.ts';
import { noteMarkdown, parsedWhole } from './language.ts';
import {
  isTypedInFull,
  matchingTags,
  noteTags,
  tagAt,
  tagCompletion,
  tagsIn,
  type TagChoice,
} from './note-tags.ts';

const choices: readonly TagChoice[] = [
  { name: 'home', notes: 2 },
  { name: 'work/project', notes: 4 },
  { name: 'project', notes: 3 },
  { name: 'Projects', notes: 9 },
  { name: 'side-project', notes: 20 },
  { name: 'prose', notes: 1 },
];

function stateOf(text: string): EditorState {
  return parsedWhole(
    EditorState.create({
      doc: text.replace('‸', ''),
      extensions: [
        noteMarkdown(),
        noteTags({ choices: () => Promise.resolve(choices) }),
      ],
    }),
  );
}

function tagsOfText(text: string): readonly string[] {
  const state = stateOf(text);
  return tagsIn(state, [{ from: 0, to: state.doc.length }]).map(
    ({ from, to }) => `${from} ${state.sliceDoc(from, to)}`,
  );
}

function tagsOfNote(text: string): readonly string[] {
  return extractTags(text).map(({ range, place }) => {
    const from = place === 'text' ? range.from - 1 : range.from;
    return `${from} ${text.slice(from, range.to)}`;
  });
}

async function complete(
  text: string,
  explicit = false,
): Promise<CompletionResult | null> {
  const position = text.indexOf('‸');
  assert.notEqual(position, -1, 'the source needs a cursor');
  return tagCompletion(
    new CompletionContext(stateOf(text), position, explicit),
  );
}

async function labels(text: string, explicit = false) {
  const result = await complete(text, explicit);
  return result?.options.map(({ label }) => label) ?? null;
}

await test('the editor marks the tags that the lists of tags hold', () => {
  for (const text of [
    'A #tag, (#area/topic) and **#bold**',
    '# Heading #tag\n\n- item #one\n- [ ] task #two\n\n> quote #three',
    '| a | b |\n| --- | --- |\n| #cell | `#code` |',
    '`#code` and $#math$ and <b title="#x">#word</b>',
    '```\n#code\n```\n\n    #indented\n\n#text',
    '[#label](https://a.example/#part) https://a.example/#part #end',
    '[[Note #part]] and ![#alt](a.png) #end',
    '---\ntags: [front]\ntitle: "a #b"\n---\n\n#text',
    'A [#bracket] and [a #second one]',
    '[ref]: https://a.example "#title"\n\n[ref] #tag',
    'A note[^1] #tag\n\n[^1]: The note #inside',
    '<!-- #comment -->\n\n#text #fff #12 \\#escaped C#sharp',
  ])
    assert.deepEqual(tagsOfText(text), tagsOfNote(text), text);
});

await test('random notes have the same tags in the editor and in the lists', () => {
  const pieces = [
    '#a',
    ' #b/c',
    ' #d ',
    '\n',
    '\n\n',
    ' ',
    '`',
    '*',
    '**',
    'word',
    '- ',
    '> ',
    '# ',
    '\n```\n',
    '(',
    ')',
    '[[',
    ']]',
    ' https://a.example/#e ',
    '[link #f](g.md)',
    '|',
  ] as const;
  for (let seed = 1; seed <= 1500; seed += 1) {
    const random = seededRandom(seed);
    // The grammar of the editor reads `[[` before a code span, and the parser
    // of the lists reads the code span first, so no note here holds both.
    const left = seed % 2 === 0 ? '`' : '[[';
    const text = Array.from({ length: 16 }, () => random.pick([...pieces]))
      .filter((piece) => piece !== left)
      .join('');
    assert.deepEqual(tagsOfText(text), tagsOfNote(text), JSON.stringify(text));
  }
});

await test('ranges that share a line give each tag one time', () => {
  const state = stateOf('#one two #three\n#four');
  assert.deepEqual(
    tagsIn(state, [
      { from: 0, to: 4 },
      { from: 8, to: 12 },
      { from: 16, to: 21 },
    ]).map(({ name }) => name),
    ['one', 'three', 'four'],
  );
});

await test('a position on a tag or at its edge finds it', () => {
  const state = stateOf('See #Area/Topic now `#code`');
  assert.equal(tagAt(state, 3), null);
  for (const position of [4, 8, 15])
    assert.equal(tagAt(state, position)?.key, 'area/topic');
  assert.equal(tagAt(state, 16), null);
  assert.equal(tagAt(state, 23), null);
});

await test('the list has the best match first, then the most used tag', async () => {
  assert.deepEqual(await labels('A #pro‸'), [
    '#Projects',
    '#project',
    '#prose',
    '#work/project',
    '#side-project',
  ]);
  assert.deepEqual(await labels('A #PROJECT‸'), [
    '#project',
    '#Projects',
    '#work/project',
    '#side-project',
  ]);
  assert.equal(await labels('A #nothing‸'), null);
});

await test('a tag that is complete and alone opens no list', () => {
  assert.deepEqual(matchingTags(choices, 'home'), []);
  assert.deepEqual(matchingTags(choices, 'HOME'), []);
});

await test('a bare mark opens the list, but not at the start of a line', async () => {
  assert.equal((await labels('A #‸'))?.length, choices.length);
  assert.equal(await labels('#‸'), null);
  assert.equal((await labels('#‸', true))?.length, choices.length);
  assert.deepEqual(await labels('#hom‸'), ['#home']);
  assert.deepEqual(await labels('A [#hom‸]'), ['#home']);
});

await test('a mark before a word opens no list, so Enter keeps the word', async () => {
  assert.equal(await labels('A #‸budget'), null);
  assert.equal((await labels('A #‸budget', true))?.length, choices.length);
});

await test('literal text opens no list', async () => {
  for (const text of [
    '`#pro‸`',
    '```\n#pro‸\n```',
    'A $#pro‸$',
    '[a](#pro‸)',
    'https://a.example/#pro‸',
    '[[Note #pro‸',
    'C#pro‸',
  ])
    assert.equal(await labels(text), null, text);
});

await test('a choice replaces the whole tag at the caret', async () => {
  const inside = await complete('A #pro‸se, more');
  assert.deepEqual([inside?.from, inside?.to], [2, 8]);
  const end = await complete('A #pro‸ more');
  assert.deepEqual([end?.from, end?.to], [2, 6]);
});

await test('an editor with no list of tags offers none', async () => {
  const state = EditorState.create({
    doc: 'A #pro',
    extensions: [noteMarkdown(), noteTags()],
  });
  assert.equal(
    await tagCompletion(new CompletionContext(state, 6, true)),
    null,
  );
});

await test('Enter keeps its new line only after a tag typed in full', () => {
  const full = (text: string, label: string) => {
    const caret = text.indexOf('‸');
    const { state } = stateOf(text).update({ selection: { anchor: caret } });
    return isTypedInFull(state, label);
  };
  assert.equal(full('A #home‸', '#home'), true);
  assert.equal(full('A #home‸, more', '#home'), true);
  assert.equal(full('A #hom‸', '#home'), false);
  assert.equal(full('A #Home‸', '#home'), false, 'a choice corrects the case');
  assert.equal(full('A #ho‸me', '#home'), false, 'a choice moves the caret');
  assert.equal(full('`#home‸`', '#home'), false);
});

await test('the property tags marks its tags and offers the others', async () => {
  const note = (lines: string) => `---\n${lines}\n---\n\nA #home\n`;
  assert.deepEqual(
    tagsOfText(note('title: #no\ntags: [prose, "work/project"]')),
    ['22 prose', '30 work/project', '52 #home'],
  );
  const list = await complete(note('tags: [prose, hom‸e]'));
  assert.deepEqual(
    [list?.from, list?.to, list?.options.map(({ label }) => label)],
    [18, 22, ['home']],
  );
  assert.deepEqual(await labels(note('tags:\n  - hom‸')), ['home']);
  assert.equal(await labels(note('tags: ‸')), null, 'no letter, no list');
  assert.equal((await labels(note('tags: ‸'), true))?.length, choices.length);
  assert.equal(await labels(note('title: hom‸')), null);
  assert.equal(await labels(note('title: #hom‸')), null);
  assert.equal(await labels('---\ntags: hom‸\n'), null, 'no closing line');
});

await test('very long properties are read for no tag', () => {
  const long = `---\ntags: [prose]\ntext: ${'a'.repeat(20_000)}\n---\n#home\n`;
  assert.deepEqual(
    tagsOfText(long).map((tag) => tag.split(' ')[1]),
    ['#home'],
  );
});
