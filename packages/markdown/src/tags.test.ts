import assert from 'node:assert/strict';
import test from 'node:test';
import { seededRandom } from '../test-data/random.ts';
import { corpusMarkdown } from '../test-data/content.ts';
import { MarkdownLimitError, markdownLimits } from './limits.ts';
import { indexNote } from './links.ts';
import {
  distinctTags,
  extractTags,
  frontMatterTagAt,
  frontMatterTags,
  readTag,
  renameTag,
  scanTags,
  tagBeingTyped,
  tagKey,
  tagLevels,
  tagMaxLength,
  tagWithin,
} from './tags.ts';

const names = (source: string): string[] =>
  extractTags(source).map((tag) => tag.name);

const cases: ReadonlyArray<
  readonly [group: string, source: string, tags: readonly string[]]
> = [
  // Words.
  ['word', '#tag', ['tag']],
  ['word', 'Call Sam #work today', ['work']],
  ['word', '#a and #b', ['a', 'b']],
  ['word', '#a,#b, #c', ['a', 'b', 'c']],
  ['word', '#a#b', ['a']],
  ['word', '#work.', ['work']],
  [
    'word',
    '#work, #home! (#later) "#maybe"',
    ['work', 'home', 'later', 'maybe'],
  ],
  ['word', '#read-later #read_later', ['read-later', 'read_later']],
  ['word', '#work_ #work- #work/', ['work', 'work', 'work']],
  ['word', 'a line\n#tag\nanother', ['tag']],
  ['word', 'a line\r\n#tag\r\nanother', ['tag']],
  ['word', "#sam's", ['sam']],
  // Levels.
  ['level', '#area/topic', ['area/topic']],
  ['level', '#a/b/c', ['a/b/c']],
  ['level', '#a//b', ['a']],
  ['level', '#/a', []],
  ['level', '#2026/plan', ['2026/plan']],
  // Languages and emoji.
  [
    'language',
    '#café #straße #идея #標籤 #תג #ไทย',
    ['café', 'straße', 'идея', '標籤', 'תג', 'ไทย'],
  ],
  ['language', '#cafe\u0301', ['café']],
  ['language', '#हिन्दी #می\u200cخواهم', ['हिन्दी', 'می\u200cخواهم']],
  ['language', '完成。#標籤,後', ['標籤']],
  ['language', '#🎉 #trip🏝️ #👩‍💻 #👍🏽 #🇳🇱', ['🎉', 'trip🏝️', '👩‍💻', '👍🏽', '🇳🇱']],
  ['language', '#️⃣ #1️⃣', []],
  [
    'language',
    '#col·lecció #データ・分析 #צה״ל #ג׳ירפה #🏴󠁧󠁢󠁥󠁮󠁧󠁿',
    ['col·lecció', 'データ・分析', 'צה״ל', 'ג׳ירפה', '🏴󠁧󠁢󠁥󠁮󠁧󠁿'],
  ],
  ['language', '#a·#b #c・#d ״#תג״', ['a', 'b', 'c', 'd', 'תג']],
  // Numbers.
  ['number', '#1 #12 #2026 #1-2 #1_000 #12/3', []],
  ['number', '#y2026 #3d #1st', ['y2026', '3d', '1st']],
  // Colours.
  ['colour', '#fff #FFF #000 #a1b2c3 #11223344 #ffffff #ffcc', []],
  ['colour', '#ffccee #fafafa #eeeeeeff', []],
  ['colour', '#b2b #e2e #2fa #12ab', ['b2b', 'e2e', '2fa', '12ab']],
  ['colour', 'color:#abcdef; background: #eee;', []],
  [
    'colour',
    '#cafe #face #add #facade #decade #feed',
    ['cafe', 'face', 'add', 'facade', 'decade', 'feed'],
  ],
  [
    'colour',
    '#fff1 #fffff #a1b2c3d #fff/x #ffg',
    ['fff1', 'fffff', 'a1b2c3d', 'fff/x', 'ffg'],
  ],
  // Characters before the tag.
  ['before', 'C#sharp page#part 1#a _#tag x/#a &#a', ['tag']],
  ['before', 'F# and C# are languages', []],
  ['before', '\\#tag \\\\#tag', []],
  ['before', '##tag ###tag', []],
  ['before', '#read\\_later #a\\/b #work\\\n#end\\*', ['work', 'end']],
  ['before', '&#35;tag &num;tag', []],
  ['before', '#include <stdio.h> #!/bin/sh', ['include']],
  // Emphasis.
  [
    'emphasis',
    '**#bold** _#it_ *#star* ~~#gone~~ ***#all***',
    ['bold', 'it', 'star', 'gone', 'all'],
  ],
  ['emphasis', '_#a_-b_ x', ['a_-b']],
  ['emphasis', '_a_ #tag_ *b*', ['tag']],
  // Headings.
  ['heading', '# Title', []],
  ['heading', '#', []],
  ['heading', '## Two ##', []],
  ['heading', '# Plan #work', ['work']],
  ['heading', '#Title', ['Title']],
  ['heading', 'Setext #one\n===', ['one']],
  ['heading', '## Name {#identifier}', []],
  ['heading', '## Name { #identifier }', []],
  ['heading', '## Name {: #identifier } #a', ['a']],
  ['heading', '## Name {: .wide #identifier } {.b #c}', []],
  // Blocks.
  ['block', '- #a\n- [ ] #b\n1. #c\n> #d\n> - #e', ['a', 'b', 'c', 'd', 'e']],
  ['block', '| #a | b |\n| --- | --- |\n| c | #d |', ['a', 'd']],
  ['block', '|#a|b|\n|-|-|\n|c|#d|', ['a', 'd']],
  ['block', 'x[^1]\n\n[^1]: #foot', ['foot']],
  ['block', '> [!NOTE]\n> #alert', ['alert']],
  // Code.
  ['code', '`#a` ``#b ` #c``', []],
  ['code', '```\n#a\n```\n#b', ['b']],
  ['code', '~~~sh #a\n#b\n~~~', []],
  ['code', '```\n#a', []],
  ['code', '    #a\n\n#b', ['b']],
  ['code', '- one\n\n      #a', []],
  ['code', '` #a #b', ['a', 'b']],
  ['code', '`#a #b', ['b']],
  // Math.
  ['math', '$#a$ $$#b$$ \\(#c\\)', []],
  ['math', '$$\n#a\n$$', []],
  ['math', '$5 #a $6', ['a']],
  // Links.
  ['link', '[#a](https://a.example/#b) [c](#d)', []],
  ['link', '![#a](b.png "#c")', []],
  ['link', '[x][#a]\n\n[#a]: /b "#c"', []],
  ['link', '[#a] and [ #b ]', ['a', 'b']],
  [
    'link',
    '<https://a.example/#a> https://a.example/(#b) www.a.example/#c',
    [],
  ],
  ['link', '[[Note#Part]] [[#Part]] [[Note|#label]] ![[a.png|#b]]', []],
  ['link', '[[open #a', ['a']],
  ['link', '[[Note [x] #y]] #z', ['z']],
  ['link', '`[[` #work `]]` [[Note #part]]', ['work']],
  ['link', '[see https://a.example/x_#work] #a', ['a']],
  ['link', '"www.a.example/x_#work" #a', ['a']],
  ['link', '*[see https://a.example/_#b* and #c', ['c']],
  ['link', '[x](a.md)#a [x](a.md) #b', ['b']],
  [
    'link',
    '#john@acme.example #work/bob@acme.example #a.b+c@d.example #x\\@y',
    [],
  ],
  ['link', '#www.a.example #https://a.example/x #a.md', []],
  ['link', '[ask #work@acme.example #a', ['a']],
  ['link', 'ftp://a.example/x,#work #a', ['a']],
  ['link', '"www.a.example/<",#work #a', ['a']],
  ['link', '[x](ftp://a.example) #a | <ftp://a.example>#b', ['a', 'b']],
  ['link', '#a. #b: #c.. #d.2 #e:x', ['a', 'b', 'c', 'd', 'e']],
  // HTML.
  ['html', '<!-- #a --> <a href="#b">c</a>', []],
  ['html', 'x <b>#a</b> <!-- #b -->', ['a']],
  ['html', '<div>\n#a\n</div>', []],
  // Front matter.
  ['matter', '---\ntags: [a, b/c]\n---\n#d', ['a', 'b/c', 'd']],
  ['matter', '---\ntags: ["#a", \'b\', "c d", e]\n---', ['a', 'b', 'e']],
  ['matter', '---\ntags: [\n  a, # one\n  b\n  ]\ntitle: x\n---', ['a', 'b']],
  ['matter', '---\ntags:\n  [a, b]\n---', ['a', 'b']],
  [
    'matter',
    '---\ntitle: x\ntags:\n  - a\n  - "b"\n\n  # note\n  - c # why\nmore:\n  - d\n---',
    ['a', 'b', 'c'],
  ],
  ['matter', '---\r\ntags:\r\n- a\r\n- b\r\n---\r\n', ['a', 'b']],
  ['matter', '---\ntags: a\n---', ['a']],
  ['matter', '---\ntags: a, b c # d\n---', ['a', 'b', 'c']],
  ['matter', '---\ntags: "a, b"\n---', ['a', 'b']],
  ['matter', '---\n"tags": [a]\n---', ['a']],
  ['matter', '---\nTags: [a]\n---', ['a']],
  ['matter', '---\ntags: [fff, 2026, 7d]\n---', ['fff', '7d']],
  ['matter', '---\ntags: #a\n---', []],
  [
    'matter',
    '---\ntags: [\n  work,\n  home # old, x\n]\n---',
    ['work', 'home'],
  ],
  ['matter', '---\ntags: [a # one ], x\n, b]\n---', ['a', 'b']],
  ['matter', '---\ntags: [a\n b, c]\n---', ['c']],
  ['matter', '---\ntags: [a,\n b\n, c]\n---', ['a', 'b', 'c']],
  ['matter', '---\ntags: [\n  a\n]\ntitle: x\n---', ['a']],
  ['matter', "---\ntags: ['it''s, work', b]\n---", ['b']],
  ['matter', '---\ntags: ["a \\" b, work", c]\n---', ['c']],
  ['matter', '---\ntags: ["caf\\u00e9", c]\n---', ['c']],
  ['matter', '---\ntags: [a, *b, &c d, !e f, g]\n---', ['a', 'g']],
  ['matter', '---\ntags: [a, [b, c], d]\n---', ['a']],
  ['matter', '---\ntags: [a, "b, c]\n---', ['a']],
  ['matter', '---\ntags: [a, b\ntitle: c\n---', []],
  ['matter', '---\ntags:\n  - a\n  -\n  - b\n---', ['a', 'b']],
  ['matter', '---\ntags:\n  - a\n    b\n  - c\n---', ['c']],
  ['matter', '---\ntags:\n  - a\n    - b\n  - c\n---', ['c']],
  ['matter', '---\ntags:\n  - - a\n  - [b]\n  - c: d\n  - e\n---', ['e']],
  ['matter', '---\ntags:\n- a\ntitle: x\n- b\n---', ['a']],
  ['matter', '---\ntags: null\n---', []],
  ['matter', '---\ntags: [null, "null"]\n---', ['null']],
  ['matter', '---\ntags:\n  a\n---', ['a']],
  ['matter', '---\ntags: a\n  b\nc: d\n---', ['a', 'b']],
  ['matter', '---\ntags: # note\n  [a]\n---', ['a']],
  ['matter', '---\ntags: # note\n  - a\n---', ['a']],
  ['matter', '---\ntags: |\n  a\n---', []],
  ['matter', '---\ntags: {a: b}\n---', []],
  ['matter', '---\ntags:\n---\n- #a', ['a']],
  ['matter', '---\ntags: []\n---', []],
  ['matter', '---\ntags:\n  a: b\n  - c\n---', []],
  ['matter', '---\nmeta:\n  tags: [a]\nhashtags: [b]\ntagsx: [c]\n---', []],
  ['matter', '---\ntitle: "#a"\n---', []],
  ['matter', 'text\n\n---\ntags: [a]\n---', []],
  ['matter', '---\ntags: [a]\n', []],
  ['matter', '---\nTags: x\ntags: [a]\n---', ['x']],
  ['matter', '---\ntags: &a\n- b\n---', []],
  ['matter', '---\n{tags: [a]}\n---', []],
  ['matter', '---\ntags: a\n-b: c\n---', ['a']],
];

await test('each case has its tags', () => {
  for (const [group, source, tags] of cases)
    assert.deepEqual(names(source), tags, `${group}: ${source}`);
});

await test('a range holds the name and nothing else', () => {
  for (const [, source, tags] of cases)
    for (const marked of [source, `\uFEFF${source}`]) {
      assert.deepEqual(names(marked), tags, source);
      for (const { range, name, key, place } of extractTags(marked)) {
        assert.equal(
          marked.slice(range.from, range.to).normalize('NFC'),
          name,
          source,
        );
        assert.equal(tagKey(name), key);
        if (place === 'text') assert.equal(marked[range.from - 1], '#');
      }
    }
});

await test('the corpus gives its tags', () => {
  const tags = extractTags(corpusMarkdown);
  assert.deepEqual(indexNote(corpusMarkdown).tags, tags);
  assert.ok(tags.some((tag) => tag.place === 'front-matter'));
});

await test('a word over the longest length is text', () => {
  assert.deepEqual(names(`#${'a'.repeat(tagMaxLength)}`).length, 1);
  assert.deepEqual(names(`#${'a'.repeat(tagMaxLength + 1)}`), []);
  const accented = 'e\u0301'.repeat(tagMaxLength);
  assert.equal(readTag(accented)?.name.length, tagMaxLength);
  assert.equal(names(`#${accented}`).length, 1);
  assert.equal(tagBeingTyped(`#${accented}`)?.query, accented);
  assert.equal(tagBeingTyped(`#${'a'.repeat(tagMaxLength)}`)?.from, 0);
  assert.equal(tagBeingTyped(`#${'a'.repeat(tagMaxLength + 1)}`), null);
});

await test('a scan of each line gives the marks of the whole text', () => {
  const pieces = [
    '#a',
    '#b/c',
    '#fff',
    '[[',
    ']]',
    '|',
    ' ',
    '\n',
    '`',
    '*',
    '_',
    '(',
    '#',
    'x',
    '1',
    '/',
    '-',
    '[',
    '\\',
    '{',
    '🎉',
    '\u0301',
  ] as const;
  for (let seed = 1; seed <= 2000; seed += 1) {
    const random = seededRandom(seed);
    const text = Array.from({ length: 24 }, () =>
      random.pick([...pieces]),
    ).join('');
    let offset = 0;
    const byLine = text.split('\n').flatMap((line) => {
      const start = offset;
      offset += line.length + 1;
      return scanTags(line).map((mark) => ({
        ...mark,
        from: mark.from + start,
        to: mark.to + start,
      }));
    });
    assert.deepEqual(byLine, scanTags(text), JSON.stringify(text));
  }
});

await test('a note that can hold a tag keeps the limits of the parser', () => {
  assert.throws(
    () => extractTags(`#a ${'x'.repeat(markdownLimits.maxInputBytes)}`),
    MarkdownLimitError,
  );
});

await test('a very long list of tags is read', () => {
  const list = '  - a\n'.repeat(150_000);
  assert.equal(names(`---\ntags:\n${list}---`).length, 150_000);
});

await test('many open lists of tags cost linear time', () => {
  const source = `---\n${'tags: [a\n'.repeat(40_000)}---\n`;
  assert.equal(rename(source, 'a', 'b').unread.length, 1);
});

await test('two spellings of a tag are one tag', () => {
  assert.equal(tagKey('❤️'), tagKey('❤'));
  assert.equal(tagKey('CAFE\u0301'), tagKey('café'));
  assert.deepEqual(distinctTags(extractTags('#Work #work #home #WORK')), [
    { name: 'Work', key: 'work' },
    { name: 'home', key: 'home' },
  ]);
});

await test('a tag holds the tags below it', () => {
  assert.ok(tagWithin('area/topic', 'area'));
  assert.ok(tagWithin('area', 'area'));
  assert.ok(!tagWithin('areas', 'area'));
  assert.ok(!tagWithin('area', 'area/topic'));
  assert.deepEqual(tagLevels('a/b/c'), ['a', 'a/b', 'a/b/c']);
});

await test('a typed name is a tag only when a note would read it so', () => {
  assert.deepEqual(readTag(' #Area/Topic '), {
    name: 'Area/Topic',
    key: 'area/topic',
  });
  for (const input of [
    '',
    '#',
    'a b',
    '12',
    'fff',
    'a/',
    'a-',
    '-a',
    '##a',
    'a.b',
  ])
    assert.equal(readTag(input), null, input);
});

await test('the tag at the caret is found while a person types it', () => {
  assert.deepEqual(tagBeingTyped('see #'), { from: 4, query: '' });
  assert.deepEqual(tagBeingTyped('see #ar'), { from: 4, query: 'ar' });
  assert.deepEqual(tagBeingTyped('#area/'), { from: 0, query: 'area/' });
  assert.deepEqual(tagBeingTyped('[[a]] #b'), { from: 6, query: 'b' });
  assert.deepEqual(tagBeingTyped('#read-'), { from: 0, query: 'read-' });
  for (const before of [
    '',
    'see',
    '# ',
    '##',
    'C#',
    'a #b ',
    'a#b',
    '\\#a',
    '[[#Par',
    '[[Note|#la',
    '[x](#he',
    '{ #id',
    '{: #id',
    '{.wide #id',
  ])
    assert.equal(tagBeingTyped(before), null, before);
});

const clean = { problem: null, unread: [] };

function rename(source: string, from: string, to: string) {
  const old = readTag(from);
  const next = readTag(to);
  assert.ok(old && next);
  const { edits, ...renamed } = renameTag(source, old, next);
  let text = source;
  for (const { offset, length, text: name } of edits.toReversed())
    text = text.slice(0, offset) + name + text.slice(offset + length);
  assert.equal(text, renamed.text);
  assert.equal(edits.length, renamed.count);
  return renamed;
}

await test('a rename changes each place of the tag and nothing else', () => {
  const source =
    '---\ntags: [work, "#Work/Today", workshop]\n---\n# work\n#work `#work` #WORK/a/b #workshop [#work](a.md) work';
  assert.deepEqual(rename(source, 'work', 'job'), {
    text: '---\ntags: [job, "#job/Today", workshop]\n---\n# work\n#job `#work` #job/a/b #workshop [#work](a.md) work',
    count: 4,
    ...clean,
  });
});

await test('a rename of a lower level moves the tags below it', () => {
  assert.deepEqual(rename('#a/b #a/b/c #a #a/bc', 'a/b', 'x'), {
    text: '#x #x/c #a #a/bc',
    count: 2,
    ...clean,
  });
});

await test('a rename to the same name changes nothing', () => {
  assert.deepEqual(rename('#work', 'work', 'work'), {
    text: '#work',
    count: 0,
    ...clean,
  });
  assert.deepEqual(rename('#work', 'work', 'Work'), {
    text: '#Work',
    count: 1,
    ...clean,
  });
});

await test('a renamed note has the new tag in each place of the old one', () => {
  for (const [, source] of cases)
    for (const tag of distinctTags(extractTags(source))) {
      const next = { name: 'new/name', key: 'new/name' };
      const renamed = renameTag(source, tag, next);
      const short = extractTags(source).some(
        ({ key, name, place }) =>
          place === 'front-matter' &&
          tagWithin(key, tag.key) &&
          /^.$/u.test(name),
      );
      assert.equal(renamed.problem, short ? 'front-matter' : null, source);
      if (short) continue;
      const keys = extractTags(renamed.text).map((found) => found.key);
      assert.equal(keys.length, extractTags(source).length, source);
      assert.ok(!keys.some((key) => tagWithin(key, tag.key)), source);
    }
});

await test('a rename that makes a tag too long changes nothing', () => {
  const source = '#a #a/b';
  assert.deepEqual(rename(source, 'a', 'x'.repeat(tagMaxLength)), {
    text: source,
    count: 0,
    problem: 'too-long',
    unread: [],
  });
});

await test('a rename that would not read back changes nothing', () => {
  const source = '---\ntags: [work]\n---\n#work';
  assert.deepEqual(rename(source, 'work', 'null'), {
    text: source,
    count: 0,
    problem: 'unclear',
    unread: [],
  });
});

await test('a name of one character in the front matter stays', () => {
  for (const [source, from, to] of [
    ['---\ntags: [a]\n---\n#a', 'a', 'work'],
    ['---\ntags: 本\n---', '本', '日本'],
    ['---\ntags: "\u{20bb7}"\n---', '\u{20bb7}', '日本'],
    ['---\ntags: [work]\n---\n#work', 'work', 'a'],
  ] as const)
    assert.deepEqual(rename(source, from, to), {
      text: source,
      count: 0,
      problem: 'front-matter',
      unread: [],
    });
  assert.equal(rename('#本 #本/a', '本', '日本').text, '#日本 #日本/a');
  assert.equal(
    rename('---\ntags: [a/b, home]\n---', 'a', 'work').text,
    '---\ntags: [work/b, home]\n---',
  );
});

await test('a rename that would change an address changes nothing', () => {
  const source = '#work and #work&#64;a.example';
  assert.deepEqual(rename(source, 'work', 'job'), {
    text: source,
    count: 0,
    problem: 'unclear',
    unread: [],
  });
});

await test('a rename leaves a value that it cannot read and reports it', () => {
  const source =
    '---\ntags: [caf\u00e9, "caf\\u00e9", &x other, &y caf\u00e9, *y] # caf\u00e9\n---';
  const { text, count, unread } = rename(source, 'caf\u00e9', 'bar');
  assert.equal(text, source.replace('[caf\u00e9', '[bar'));
  assert.equal(count, 1);
  assert.deepEqual(
    unread.map(({ from, to }) => source.slice(from, to)),
    ['"caf\\u00e9"', '&y caf\u00e9', '*y'],
  );
});

await test('a rename changes no comment and no address', () => {
  const source =
    '---\ntags: [\n  work,\n  home # old, work\n]\n---\n[see https://a.example/x_#work] #work';
  assert.equal(
    rename(source, 'work', 'job').text,
    '---\ntags: [\n  job,\n  home # old, work\n]\n---\n[see https://a.example/x_#work] #job',
  );
});

await test('a rename reports a property in a form that it cannot read', () => {
  for (const [front, places] of [
    ['Tags: x\ntags: [work, "work/a"]', ['work', 'work/a']],
    ['tags: &a\n- work', ['&a\n- work\n']],
    ['tags: !!seq\n- work', ['!!seq\n- work\n']],
    ['{tags: [work]}', ['{tags: [work]}\n']],
    ['# note\n{ a: b, "tags": work }', ['{ a: b, "tags": work }\n']],
    ['  tags: [work]', ['  tags: [work]\n']],
    ['tags: |\n  # work\na: b', ['|\n  # work']],
    ['tags:\n  -\n- work', ['- work\n']],
    ['tags: a\n&b Tags: work', ['&b Tags: work\n']],
    ['&a\n  tags: work', ['  tags: work\n']],
    ['? tags\n: [work]', ['? tags\n: [work]\n']],
    ['meta:\n  tags: [work]', []],
    ['{hashtags: [work]}', []],
  ] as const) {
    const source = `---\n${front}\n---\n`;
    const { text, count, unread } = rename(source, 'work', 'job');
    assert.equal(text, source);
    assert.equal(count, 0);
    assert.deepEqual(
      unread.map(({ from, to }) => source.slice(from, to)),
      places,
      front,
    );
  }
});

await test('a rename over the limits of the parser changes nothing', () => {
  const stays = { count: 0, problem: 'unclear', unread: [] };
  const marks = '#work '.repeat(70);
  assert.deepEqual(rename(marks, 'work', 'my_big_work'), {
    text: marks,
    ...stays,
  });
  const long = `#work ${'x'.repeat(markdownLimits.maxInputBytes)}`;
  assert.deepEqual(rename(long, 'work', 'job'), { text: long, ...stays });
});

await test('the properties name the same tags alone and in a note', () => {
  for (const front of [
    '---\ntags: [one, "two", \'a/b\', 12, not-, #c]\n',
    '---\ntitle: A #no\ntags:\n  - one\n  - "#two"\n  - two words\n',
    '---\ntags: one, two\nother: three\n',
    '---\ntitle: A\n',
    '---\n',
  ])
    assert.deepEqual(
      frontMatterTags(front).map(({ name, from, to }) => [name, from, to]),
      extractTags(`${front}---\nText\n`).map(({ name, range }) => [
        name,
        range.from,
        range.to,
      ]),
      front,
    );
});

await test('a tag has a place only in the values of the property tags', () => {
  const placeOf = (text: string) => {
    const position = text.indexOf('‸');
    const front = text.replace('‸', '');
    const place = frontMatterTagAt(front, position);
    return place === null ? null : front.slice(place.from, place.to);
  };
  for (const [text, word] of [
    ['---\ntags: ‸\n', ''],
    ['---\ntags: re‸\n', 're'],
    ['---\ntags: [one, re‸ad, two]\n', 'read'],
    ['---\ntags: [one, ‸]\n', ''],
    ['---\ntags: ["re‸"]\n', 're'],
    ['---\ntags: ["#re‸"]\n', 're'],
    ['---\ntags:\n  - one\n  - re‸\n', 're'],
    ['---\ntags:\n  - ‸\n', ''],
    ['---\ntags:‸\n', null],
    ['---\nta‸gs: one\n', null],
    ['---\ntitle: re‸\ntags: one\n', null],
    ['---\ntags: one # re‸\n', null],
    ['---\ntags: ["one"‸]\n', null],
    ['---\ntags:\n  - two wo‸rds\n', null],
  ] as const)
    assert.equal(placeOf(text), word, text);
});
