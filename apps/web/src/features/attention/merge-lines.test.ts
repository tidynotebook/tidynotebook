import assert from 'node:assert/strict';
import test from 'node:test';
import { lineEdits, mergeLines } from './merge-lines.ts';

const text = (...lines: string[]) => lines.join('\n');
const base = text('Bring', '- [ ] One', '- [ ] Two', '- [ ] Three');

const cases: readonly [
  name: string,
  mine: string,
  theirs: string,
  expected: string | { lost: string },
][] = [
  [
    'a check mark goes to its line in the newest text',
    base.replace('[ ] One', '[x] One'),
    text(base, 'Words of Mia'),
    text(base.replace('[ ] One', '[x] One'), 'Words of Mia'),
  ],
  [
    'check marks on two lines side by side both stay',
    base.replace('[ ] One', '[x] One'),
    base.replace('[ ] Two', '[x] Two'),
    base.replace('[ ] One', '[x] One').replace('[ ] Two', '[x] Two'),
  ],
  [
    'an added line goes to its place',
    base.replace('- [ ] Two', '- [ ] New\n- [ ] Two'),
    base.replace('Bring', 'Bring it').replace('Two', 'Two by Mia'),
    text(
      'Bring it',
      '- [ ] One',
      '- [ ] New',
      '- [ ] Two by Mia',
      '- [ ] Three',
    ),
  ],
  [
    'lines that both added at one place both stay',
    text(base, '- [ ] Mine'),
    text(base, '- [ ] Mia'),
    text(base, '- [ ] Mia', '- [ ] Mine'),
  ],
  [
    'the same change of both is there one time',
    text(base, 'Same'),
    text(base, 'Same'),
    text(base, 'Same'),
  ],
  [
    'new words of both for one line both stay',
    base.replace('One', 'Mine'),
    base.replace('One', 'Mia'),
    base.replace('- [ ] One', '- [ ] Mia\n- [ ] Mine'),
  ],
  [
    'new words keep the check mark of the other person',
    base.replace('One', 'Mine'),
    base.replace('[ ] One', '[x] One'),
    base.replace('[ ] One', '[x] Mine'),
  ],
  [
    'new words stay when the line is gone',
    base.replace('One', 'Mine'),
    base.replace('- [ ] One\n', ''),
    base.replace('One', 'Mine'),
  ],
  [
    'a check mark does not go to other words',
    base.replace('[ ] One', '[x] One'),
    base.replace('One', 'Mia'),
    { lost: '- [ ] One' },
  ],
  [
    'a check mark does not bring a removed line back',
    base.replace('[ ] One', '[x] One'),
    base.replace('- [ ] One\n', ''),
    { lost: '- [ ] One' },
  ],
  [
    'a removal does not take the new words of the other person',
    base.replace('- [ ] One\n', ''),
    base.replace('One', 'Mia'),
    { lost: '- [ ] One' },
  ],
  [
    'an empty text keeps the line that the other person added',
    '',
    text(base, 'Mia'),
    'Mia',
  ],
  ['the first words of both stay', 'Mine', 'Mia', text('Mia', 'Mine')],
];

for (const [name, mine, theirs, expected] of cases)
  await test(name, () => {
    const before = name.startsWith('the first words') ? '' : base;
    assert.deepEqual(
      mergeLines(before, mine, theirs),
      typeof expected === 'string' ? { text: expected } : expected,
    );
  });

await test('only the changed lines are edits', () => {
  assert.deepEqual(
    lineEdits(base, base.replace('[ ] Two', '[x] Two').replace('Bring\n', '')),
    [
      { at: 0, removed: ['Bring'], added: [] },
      { at: 2, removed: ['- [ ] Two'], added: ['- [x] Two'] },
    ],
  );
});

await test('one change alone gives its own text, and no change gives the newest', () => {
  const words = ['A', 'B', 'C', '- [ ] D', '- [x] D', ''];
  let seed = 7;
  const next = (size: number) =>
    (seed = (seed * 48_271) % 2_147_483_647) % size;
  const some = () =>
    Array.from({ length: next(7) + 1 }, () => words[next(6)] ?? '').join('\n');
  for (let round = 0; round < 2_000; round += 1) {
    const [before, after] = [some(), some()];
    assert.deepEqual(mergeLines(before, after, before), { text: after });
    assert.deepEqual(mergeLines(before, before, after), { text: after });
  }
});
