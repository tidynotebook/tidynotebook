/** The rule that finds the properties agrees with the parser of the package. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { seededRandom } from '../test-data/random.ts';
import { parseMarkdown } from './parse.ts';
import { frontMatterLines } from './tag-property.ts';

await test('the lines of the properties are those of the parser', () => {
  const random = seededRandom(20_261_227);
  const lines = [
    '---',
    '--- ',
    '---\t',
    ' ---',
    '----',
    'tags: a',
    '',
    '...',
    '--- a',
  ] as const;
  let found = 0;
  for (let round = 0; round < 2_000; round += 1) {
    const mark = random.pick(['', '', '\uFEFF'] as const);
    const text = Array.from({ length: 1 + random.below(5) }, () =>
      random.pick(lines),
    ).join(random.pick(['\n', '\r\n'] as const));
    const source = `${mark}${text}`;
    const [first] = parseMarkdown(source).children;
    const read = frontMatterLines(source);
    assert.equal(read !== null, first?.type === 'yaml', JSON.stringify(source));
    if (read === null) continue;
    found += 1;
    assert.equal(read.from, mark.length);
    assert.match(source.slice(read.close), /^---[ \t]*(?:\r?\n|$)/);
    assert.equal(source.slice(read.from, read.from + 3), '---');
  }
  assert.ok(found > 100, String(found));
});
