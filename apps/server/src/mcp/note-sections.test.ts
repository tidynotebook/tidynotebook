import assert from 'node:assert/strict';
import test from 'node:test';
import { noteSection, noteSelections } from './note-sections.ts';

const read = (source: string, heading: string, occurrence?: number): string => {
  const { start, end } = noteSection(source, heading, occurrence);
  return source.slice(start, end);
};

await test('a heading without its marks selects the only heading of that name', () => {
  const source = '# Trip\n\n## Plan ##\n\nGo\n\nCosts\n-----\n\nLow\n';
  assert.equal(read(source, 'plan'), '## Plan ##\n\nGo\n\n');
  assert.equal(read(source, 'Costs'), 'Costs\n-----\n\nLow\n');
});

await test('a name of more than one heading selects none, also with an occurrence', () => {
  const source = '# Plan\n\nA\n\n## Plan\n\nB\n\n## Plan\n\nC\n';
  for (const occurrence of [undefined, 1, 2, 3])
    assert.throws(
      () => read(source, 'Plan', occurrence),
      /this name: "# Plan", "## Plan", "## Plan"\. Give one complete heading line/,
    );
  assert.equal(read(source, '## Plan', 2), '## Plan\n\nC\n');
});

await test('a text of more than one line, or another level, selects no heading', () => {
  const source = '## Plan\n\nA\n\nTwo\nlines\n===\n\nB\n\n#\n\nC\n';
  for (const heading of ['Plan\nA', 'Plan\n', '# Plan', 'Two', ' '])
    assert.throws(
      () => read(source, heading),
      /No heading of the note matches/,
    );
});

await test('a table row is found inside the section of its heading', () => {
  const table = (state: string): string =>
    `| ID | State |\n| --- | --- |\n| T-1 | ${state} |\n`;
  const source = `## One\n\n${table('Open')}\n## Two\n\n${table('Done')}`;
  const { tableRow } = noteSelections(source);
  const { start, end } = tableRow('T-1', '## Two');
  assert.equal(source.slice(start, end), '| T-1 | Done |');
  assert.throws(() => tableRow('T-1'), /is in 2 rows/);
  assert.throws(() => tableRow('T-2', '## One'), /The first cells are "T-1"/);
});
