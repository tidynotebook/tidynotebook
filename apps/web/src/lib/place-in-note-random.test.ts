/** Finds the places of the real search again in notes that a seed makes. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { searchableNote } from '@tidynotebook/markdown';
import { createNoteIndex } from '@tidynotebook/sync';
import { findPlace, placeOfExcerpt } from './place-in-note.ts';

const vocabulary =
  'the a of and with Anna Ben Carl on Monday Friday plan review for summer team call about costs open done next week house travel report draft note list send read check new'.split(
    ' ',
  );
const addresses = [
  'https://a.example/plan',
  'https://docs.example.com/document/d/1Xy_Za-bC/edit?usp=sharing&tab=t.0#heading=h.abc',
  'https://a.example/budget/review/123',
  '/notes/0197a',
];

let seed = 7;
function random(): number {
  seed = (seed * 48_271) % 2_147_483_647;
  return seed / 2_147_483_647;
}
const between = (least: number, most: number): number =>
  least + Math.floor(random() * (most - least + 1));
const oneOf = (list: readonly string[]): string =>
  list[between(0, list.length - 1)] ?? '';
const words = (least: number, most: number): string =>
  Array.from({ length: between(least, most) }, () =>
    random() < 0.12 ? 'budget' : oneOf(vocabulary),
  ).join(' ');
const lines = (
  least: number,
  most: number,
  line: (last: boolean) => string,
): string => {
  const count = between(least, most);
  return Array.from({ length: count }, (_unused, index) =>
    line(index === count - 1),
  ).join('');
};

/** `~` stands before each part that no reader sees, up to the next `~`. */
function inline(): string {
  const kind = random();
  if (kind < 0.7) return words(1, 6);
  if (kind < 0.85) return `[${words(1, 3)}]~(${oneOf(addresses)})~`;
  if (kind < 0.9) return `${words(1, 2)} ~<!-- ${words(1, 3)} -->~`;
  if (kind < 0.95) return `**${words(2, 2)}**`;
  return `\`${words(1, 1)}\``;
}

function block(): string {
  const kind = random();
  if (kind < 0.2) return `## ${words(2, 2)}\n\n`;
  if (kind < 0.6)
    return `${lines(2, 5, () => `- ${inline()} ${inline()}\n`)}\n`;
  if (kind < 0.75)
    return `| A | B |\n| --- | --- |\n${lines(3, 3, () => `| ${words(2, 2)} | ${words(2, 2)} |\n`)}\n`;
  return `${lines(2, 5, (last) => `${inline()}${last ? '.' : ' '}`)}\n\n`;
}

/** A note, and where a reader sees the word in its source. */
function randomNote(): { source: string; seen: readonly number[] } {
  const parts = [
    random() < 0.5 ? '~---\ntags: [budget, plan]\n---\n\n~' : '',
    lines(3, 12, block),
  ]
    .join('')
    .split('~');
  const seen: number[] = [];
  let source = '';
  for (const [index, part] of parts.entries()) {
    if (index % 2 === 0)
      for (const match of part.matchAll(/budget/g))
        seen.push(source.length + match.index);
    source += part;
  }
  return { source, seen };
}

await test('no result opens another place of the note', () => {
  let checked = 0;
  let missed = 0;
  for (let count = 0; count < 500; count += 1) {
    const { source, seen } = randomNote();
    const { text } = searchableNote(source, { title: 'Note' });
    const inText = Array.from(text.matchAll(/budget/g), ({ index }) => index);
    assert.equal(inText.length, seen.length, source);
    const index = createNoteIndex();
    index.put({ fileId: 'a', path: 'Note.md', text: source, revisionId: '1' });
    while (index.readNext());
    let from = 0;
    for (const excerpt of index.list('budget', 'match', 1).notes[0]?.excerpts ??
      []) {
      const place = placeOfExcerpt(excerpt);
      assert.ok(place);
      const shown = excerpt
        .map((part) => part.text)
        .join('')
        .replace(/^\.\.\.|\.\.\.$/g, '');
      const at = text.indexOf(shown, from);
      assert.ok(at >= 0);
      from = at + shown.length;
      const lead = place.before.replace(/^\.\.\./, '').length;
      const found = findPlace(source, place);
      checked += 1;
      if (found === null) missed += 1;
      else assert.equal(found.from, seen[inText.indexOf(at + lead)], source);
    }
  }
  assert.ok(checked > 1_500);
  assert.ok(missed < checked / 100, `${missed} of ${checked} not found`);
});
