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

const steps = text('- [ ] One', '- [ ] Two', '- [ ] Three');
const byMia = text(
  '- [ ] One',
  '- [ ] Two by Mia',
  '- [ ] Three by Mia',
  '- [ ] Four',
);

await test('a check mark in lines that the other person wrote again changes nothing', () => {
  assert.deepEqual(
    mergeLines(steps, steps.replace('[ ] Two', '[x] Two'), byMia),
    { lost: '- [ ] Two' },
  );
  assert.deepEqual(mergeLines(steps, steps.replace('- [ ] Two\n', ''), byMia), {
    lost: '- [ ] Two',
  });
});

await test('new words do not bring the old lines beside them back', () => {
  assert.deepEqual(mergeLines(steps, steps.replace('Two', 'Mine'), byMia), {
    text: text(
      '- [ ] One',
      '- [ ] Two by Mia',
      '- [ ] Three by Mia',
      '- [ ] Four',
      '- [ ] Mine',
    ),
  });
});

await test('a check mark and a new line below it are two changes', () => {
  assert.deepEqual(
    mergeLines(
      steps,
      steps.replace('- [ ] Two', '- [x] Two\n- [ ] New'),
      steps.replace('[ ] Two', '[x] Two').replace('Three', 'Three by Mia'),
    ),
    {
      text: text('- [ ] One', '- [x] Two', '- [ ] New', '- [ ] Three by Mia'),
    },
  );
});

await test('two removals that share a line remove the lines of both', () => {
  const lines = text('A', 'B', 'C', 'D');
  assert.deepEqual(mergeLines(lines, 'A\nD', 'A\nB'), { text: 'A' });
});

await test('Windows line ends are no change', () => {
  assert.deepEqual(
    mergeLines(
      steps.replaceAll('\n', '\r\n'),
      steps.replace('One', 'Mine'),
      steps.replace('Three', 'Mia').replaceAll('\n', '\r\n'),
    ),
    { text: steps.replace('One', 'Mine').replace('Three', 'Mia') },
  );
});

await test('a line that both added is there one time beside the other new lines', () => {
  assert.deepEqual(
    mergeLines(
      base,
      text(base, '- [ ] Same', '- [ ] Mine'),
      text(base, '- [ ] Same', '- [ ] Mia'),
    ),
    { text: text(base, '- [ ] Same', '- [ ] Mia', '- [ ] Mine') },
  );
});

await test('lines that are too many to compare are not there two times', () => {
  const many = Array.from({ length: 1_200 }, (_, index) => String(index));
  assert.deepEqual(
    mergeLines(
      many.join('\n'),
      ['Mine', ...many.slice(1), 'New'].join('\n'),
      many.with(600, 'Mia').join('\n'),
    ),
    { lost: null },
  );
});

const [start, first] = ['Call Bob\nBuy milk', 'Call Bob at 5\nBuy milk'];
const second = 'Call Bob at 5 pm\nBuy milk';
for (const [name, theirs, expected] of [
  [
    'discarded',
    'Call Bob\nBuy milk and eggs\nBread',
    'Call Bob at 5 pm\nBuy milk and eggs\nBread',
  ],
  [
    'applied',
    'Call Bob at 5\nBuy milk and eggs',
    'Call Bob at 5 pm\nBuy milk and eggs',
  ],
  [
    'discarded, and the other person changed the same line',
    'Call Ann\nBuy milk',
    'Call Ann\nCall Bob at 5 pm\nBuy milk',
  ],
] as const)
  await test(`a change replaces its line when my earlier change was ${name}`, () => {
    assert.deepEqual(mergeLines(first, second, theirs, start), {
      text: expected,
    });
  });

await test('a line that my discarded change removed stays beside my new line', () => {
  assert.deepEqual(
    mergeLines('A\nC', 'A\nMine\nC', 'A\nB\nC\nMia', 'A\nB\nC'),
    { text: 'A\nB\nMine\nC\nMia' },
  );
});

await test('a change of a step that my discarded change added keeps the new step', () => {
  assert.deepEqual(
    mergeLines(
      text(steps, '- [ ] Four'),
      text(steps, '- [ ] Five'),
      steps.replace('One', 'One by Mia'),
      steps,
    ),
    { text: text(steps.replace('One', 'One by Mia'), '- [ ] Five') },
  );
});

/** Random changes, where each new line has its own words. */
function randomLines(first: number) {
  let seed = first;
  let written = 0;
  const next = (size: number) =>
    (seed = (seed * 48_271) % 2_147_483_647) % size;
  return {
    old: () =>
      Array.from(
        { length: next(6) + 1 },
        (_, index) => `- [ ] Old ${String(index)}`,
      ),
    change(lines: readonly string[]) {
      const result = [...lines];
      for (let count = next(3) + 1; count > 0; count -= 1) {
        const at = next(result.length + 1);
        const kind = next(4);
        const line = `- [ ] New ${String((written += 1))}`;
        if (kind === 0) result.splice(at, 0, line);
        else if (kind === 1) result.splice(at, 1);
        else if (kind === 2) result.splice(at, 1, line);
        else if (at < result.length)
          result[at] = result[at]?.replace('[ ]', '[x]') ?? '';
      }
      return result;
    },
  };
}
const linesOf = (merged: string) => (merged ? merged.split('\n') : []);
const words = (lines: readonly string[]) =>
  lines.map((line) => line.replace('[x]', '[ ]'));
/** The words of the lines that are in all the first texts and not in the other. */
const only = (texts: readonly (readonly string[])[], not: readonly string[]) =>
  words(texts[0] ?? []).filter(
    (line) =>
      texts.every((lines) => words(lines).includes(line)) &&
      !words(not).includes(line),
  );

await test('no new line or check mark goes away and no old line comes back', () => {
  const random = randomLines(11);
  let merges = 0;
  for (let round = 0; round < 5_000; round += 1) {
    const old = random.old();
    const [mine, theirs] = [random.change(old), random.change(old)];
    const merged = mergeLines(text(...old), text(...mine), text(...theirs));
    if ('lost' in merged) continue;
    merges += 1;
    const lines = linesOf(merged.text);
    const about = JSON.stringify({ old, mine, theirs, lines });
    const kept = only([old, mine, theirs], []);
    assert.deepEqual(
      words(lines).toSorted(),
      [...kept, ...only([mine], old), ...only([theirs], old)].toSorted(),
      about,
    );
    for (const line of kept) {
      const done = line.replace('[ ]', '[x]');
      assert.equal(
        lines.includes(done),
        mine.includes(done) || theirs.includes(done),
        about,
      );
    }
  }
  assert.ok(merges > 2_000);
});

for (const isApplied of [true, false])
  await test(`a second change alone goes in after the first one was ${isApplied ? 'applied' : 'discarded'}`, () => {
    const random = randomLines(23);
    let merges = 0;
    for (let round = 0; round < 5_000; round += 1) {
      const old = random.old();
      const before = random.change(old);
      const mine = random.change(before);
      const other = random.change(old);
      const both = mergeLines(text(...old), text(...before), text(...other));
      if ('lost' in both) continue;
      const theirs = isApplied ? linesOf(both.text) : other;
      const merged = mergeLines(
        text(...before),
        text(...mine),
        text(...theirs),
        text(...old),
      );
      if ('lost' in merged) continue;
      merges += 1;
      const lines = words(linesOf(merged.text));
      const about = JSON.stringify({ old, before, mine, theirs, lines });
      const removed = only([before], mine);
      const expected = [...only([theirs], removed), ...only([mine], before)];
      // The new words replace the line that the first change had replaced.
      const replaced = isApplied ? [] : only([old, theirs], before);
      assert.deepEqual(
        lines.filter((line) => !replaced.includes(line)).toSorted(),
        expected.filter((line) => !replaced.includes(line)).toSorted(),
        about,
      );
    }
    assert.ok(merges > 1_000);
  });
