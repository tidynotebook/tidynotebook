/**
 * Properties of every document, on random documents with fixed seeds.
 *
 * The package writes no document of its own: a tool changes a range of the
 * source and leaves the rest. So a round trip here moves a note and its
 * targets and moves them back, or writes a link and reads it.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { Nodes } from 'mdast';
import { seededRandom, type Random } from '../test-data/random.ts';
import {
  linesOf,
  MarkdownLimitError,
  markdownLimits,
  measureParts,
} from './limits.ts';
import { extractLinks } from './links.ts';
import {
  limitsOfMeasure,
  lineLimits,
  parseMarkdown,
  withinParseLimits,
} from './parse.ts';
import { renderMarkdown } from './render.ts';
import {
  mapRelativeReferences,
  portableRelativePath,
  rewriteRelativeReferences,
} from './rewrite.ts';
import {
  convertWikiLinks,
  standardNoteLink,
  wikiLinkResolver,
} from './wiki-links.ts';

/** Runs one property on many seeds and names the seed that breaks it. */
async function holds(
  cases: number,
  property: (random: Random) => void | Promise<void>,
): Promise<void> {
  for (let seed = 1; seed <= cases; seed += 1)
    try {
      await property(seededRandom(seed));
    } catch (cause: unknown) {
      throw new Error(`The property fails for seed ${String(seed)}.`, {
        cause,
      });
    }
}

const some = <T>(
  random: Random,
  most: number,
  make: (random: Random) => T,
): T[] => Array.from({ length: random.below(most + 1) }, () => make(random));

const nameCharacters = ' ()#?<>:%&[]*_`$~!"\'+=|;@^{}é漢-.';

/** A name with each character that a path may hold and a link must escape. */
const name = (random: Random): string =>
  `a${some(random, 6, () =>
    random.pick(['b', '%20', '&amp;', '🙂', ...nameCharacters.split('')]),
  ).join('')}z`;

const notePath = (random: Random): string =>
  [...some(random, 2, name), `${name(random)}.md`].join('/');

const word = (random: Random): string =>
  random.pick(['one', 'two words', 'café', '漢字', '$5', 'a_b', '🙂', '3*4']);

function inline(random: Random, paths: readonly string[], at: string): string {
  const target = paths[random.below(paths.length)] ?? at;
  const label = word(random).replace(/[$_*]/g, '');
  const fragment = random.chance(0.3) ? '#part' : '';
  return random.pick([
    word,
    word,
    () => `*${label}*`,
    () => `**${label}**`,
    () => `~~${label}~~`,
    () => `==${label}==`,
    () => `\`[[${label}]](x.md)\``,
    () => `$x_1 + y$`,
    () => `<kbd>${label}</kbd>`,
    () => 'https://example.com/a_b',
    () => '\\[not a link](x.md)',
    () => `[[${label}]]`,
    () => `[${label}](${portableRelativePath(at, target)}${fragment})`,
    () => `[${label}](<${portableRelativePath(at, target)}> "title")`,
    () => `![${label}](${portableRelativePath(at, target)})`,
    () => '[site](https://example.com/x.md)',
    () => '[old](/notes/0a1b2c3d-4e5f-4a6b-8c9d-0e1f2a3b4c5d)',
  ])(random);
}

/** One document with most constructs of the grammar. */
function document(
  random: Random,
  paths: readonly string[],
  at: string,
): string {
  const line = (): string =>
    ['', ...some(random, 5, () => inline(random, paths, at))].join(' ').trim();
  const blocks = some(random, 8, () =>
    random.pick<() => string>([
      line,
      line,
      () => `## ${line()}`,
      () => `- ${line()}\n  - [x] ${line()}\n- ${line()}`,
      () => `1. ${line()}\n\n   ${line()}`,
      () => `> ${line()}\n> > ${line()}`,
      () => `| a | b |\n| - | -: |\n| ${line()} | ${line()} |`,
      () => `\`\`\`ts\n[a](b.md)\n\`\`\``,
      () => `$$\n${word(random)}\n$$`,
      () => `[ref]: <${portableRelativePath(at, at)}>\n\n[ref] ${line()}`,
      () => `[^1]: ${line()}\n\ntext[^1]`,
      () => `<details>\n\n${line()}\n\n</details>`,
      () => '---',
    ])(),
  );
  const start = random.pick(['', '', '\ufeff', '---\ntitle: a\n---\n\n']);
  return `${start}${blocks.join('\n\n')}\n`
    .split('\n')
    .join(random.pick(['\n', '\n', '\r\n']));
}

/** The marks, the markers and the breaks that a document is made of. */
const pieces: readonly [string, ...string[]] = [
  'word',
  ...[
    '*',
    '_',
    '~~',
    '==',
    '[',
    ']',
    '](',
    ')',
    '<',
    '>',
    '\\',
    '`',
    '```',
    '$',
  ],
  ...['$$', '|', '-', '- ', '1. ', '> ', '#', ' ', '    ', '\t', ':', '!'],
  ...['\n', '\n', '\n\n', '\r', '\r\n', '[^', ']:', '&#0;', '</b>'],
  ...['<b onclick="x()">', '<script>', '[a](javascript:x)'],
];

/** The same with characters that no text holds. */
const brokenPieces: typeof pieces = [...pieces, '\0', '\ud800'];

/** A text that no author writes: pieces in any order. */
const noise = (random: Random, most: number, from: typeof pieces): string =>
  some(random, most, () => random.pick(from)).join('');

/** The source with each relative destination left out. */
const around = (source: string, path: string): string =>
  mapRelativeReferences(source, path, () => 'x').text;

const targetsOf = (source: string, path: string): readonly (string | null)[] =>
  extractLinks(source, path).map(({ targetPath }) => targetPath);

await test('each node lies inside its parent and after its sibling', () =>
  holds(300, (random) => {
    const at = notePath(random);
    const source = document(random, [at, notePath(random)], at);
    const visit = (node: Nodes, from: number, to: number): void => {
      const start = node.position?.start.offset ?? from;
      const end = node.position?.end.offset ?? to;
      assert.ok(from <= start && start <= end && end <= to, node.type);
      let next = start;
      for (const child of 'children' in node ? node.children : []) {
        visit(child, next, end);
        next = child.position?.end.offset ?? next;
      }
    };
    visit(parseMarkdown(source), 0, source.length);
  }));

await test('a rewrite that changes no link changes no character', () =>
  holds(300, (random) => {
    const at = notePath(random);
    const source = document(random, [at, notePath(random)], at);
    assert.equal(mapRelativeReferences(source, at, () => null).text, source);
    assert.equal(rewriteRelativeReferences(source, at, new Map()).text, source);
  }));

await test('a move and the move back keep each target and all other text', () =>
  holds(300, (random) => {
    const at = notePath(random);
    const paths = [at, ...Array.from({ length: 3 }, () => notePath(random))];
    const source = document(random, paths, at);
    const moves = new Map<string, string>();
    for (const [index, path] of paths.entries())
      if (random.chance(0.6)) moves.set(path, `new/${String(index)}/${path}`);
    const back = new Map([...moves].map(([from, to]) => [to, from]));
    const movedTo = moves.get(at) ?? at;

    const moved = rewriteRelativeReferences(source, at, moves).text;
    assert.deepEqual(
      targetsOf(moved, movedTo),
      targetsOf(source, at).map((path) =>
        path === null ? null : (moves.get(path) ?? path),
      ),
    );
    assert.equal(around(moved, movedTo), around(source, at));

    const returned = rewriteRelativeReferences(moved, movedTo, back).text;
    assert.deepEqual(targetsOf(returned, at), targetsOf(source, at));
    assert.equal(around(returned, at), around(source, at));
  }));

await test('a written link reads back as its target and its label', () =>
  holds(2000, (random) => {
    const from = notePath(random);
    const to = notePath(random);
    const label = name(random);
    const source = `- ${standardNoteLink(from, to, label)} end`;
    const [link, ...others] = extractLinks(source, from);
    assert.equal(link?.targetPath, to, source);
    assert.equal(link?.label, label, source);
    assert.deepEqual(others, []);
  }));

await test('the conversion of wiki links leaves none that resolves', () =>
  holds(300, (random) => {
    const at = notePath(random);
    const paths = [at, 'one.md', 'folder/two words.md', 'café.md'];
    const resolve = wikiLinkResolver(paths);
    const source = document(random, paths, at);
    const { text, count } = convertWikiLinks(source, at, resolve);
    assert.equal(convertWikiLinks(text, at, resolve).count, 0, text);
    assert.ok(extractLinks(text, at).length >= count, text);
  }));

await test('any text parses or meets one of the limits', () =>
  holds(1500, (random) => {
    const source = noise(random, random.pick([20, 60, 400]), brokenPieces);
    const lines = [...linesOf(source)];
    const quick = lineLimits(lines);
    const within = withinParseLimits(source);
    assert.equal(limitsOfMeasure(measureParts(lines)), quick);
    if (quick !== 'unsure') assert.equal(within, quick === 'within');
    try {
      parseMarkdown(source);
      assert.ok(within);
    } catch (error: unknown) {
      assert.ok(error instanceof MarkdownLimitError, String(error));
      if (within) assert.equal(error.reason, 'nesting-depth');
    }
  }));

await test('each limit accepts its last value and refuses the next one', () =>
  holds(40, (random) => {
    const refusal = (source: string): string | null => {
      try {
        parseMarkdown(source);
        return null;
      } catch (error: unknown) {
        if (error instanceof MarkdownLimitError) return error.reason;
        throw error;
      }
    };
    const { maxBlockMarks, maxNestingDepth, maxTableCells } = markdownLimits;
    const over = random.below(3);
    const marks = (count: number): string =>
      Array.from(
        { length: count },
        () => `a ${random.pick(['*', '_', '$', ']'])} `,
      ).join('');
    assert.equal(refusal(marks(maxBlockMarks - over)), null);
    assert.equal(refusal(marks(maxBlockMarks + 1 + over)), 'block-marks');
    const quotes = (count: number): string => `${'> '.repeat(count)}text`;
    assert.equal(refusal(quotes(maxNestingDepth - over)), null);
    assert.equal(refusal(quotes(maxNestingDepth + 1 + over)), 'nesting-depth');
    const columns = 2 + random.below(6);
    const table = (rows: number): string =>
      [`${'| a '.repeat(columns)}|`, `${'| - '.repeat(columns)}|`]
        .concat(
          Array.from({ length: rows }, () => `${'| b '.repeat(columns)}|`),
        )
        .join('\n');
    assert.equal(
      refusal(table(Math.ceil(maxTableCells / columns))),
      'table-cells',
    );
  }));

await test('no text renders a script, a handler or a script address', () =>
  holds(400, async (random) => {
    const source = noise(random, 60, pieces);
    if (!withinParseLimits(source)) return;
    const html = await renderMarkdown(source);
    for (const [tag] of html.matchAll(/<[a-z][^>]*>/gi)) {
      assert.doesNotMatch(tag, /^<script|\son[a-z]+\s*=/i, source);
      assert.doesNotMatch(tag, /(?:href|src)="\s*javascript:/i, source);
    }
  }));
