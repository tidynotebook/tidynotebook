import assert from 'node:assert/strict';
import test from 'node:test';
import * as encoding from 'lib0/encoding';
import * as Y from 'yjs';
import { applyDocumentUpdate, noteTextRoot } from './document.ts';

type Part = {
  readonly client: number;
  readonly clock: number;
  readonly after?: readonly [client: number, clock: number];
  readonly text: string;
};

/** Writes an update by hand, with the parts and the deleted ranges as given. */
function updateOf(
  parts: readonly Part[],
  ranges: readonly (readonly [clock: number, len: number])[] = [],
): Uint8Array {
  const encoder = encoding.createEncoder();
  const add = (...values: number[]): void => {
    for (const value of values) encoding.writeVarUint(encoder, value);
  };
  add(parts.length);
  for (const { client, clock, after, text } of parts) {
    add(1, client, clock);
    encoding.writeUint8(encoder, after === undefined ? 4 : 4 | 128);
    if (after === undefined) {
      add(1);
      encoding.writeVarString(encoder, noteTextRoot);
    } else add(...after);
    encoding.writeVarString(encoder, text);
  }
  add(ranges.length === 0 ? 0 : 1);
  if (ranges.length > 0) add(1, ranges.length, ...ranges.flat());
  return encoding.toUint8Array(encoder);
}

const start = updateOf([{ client: 1, clock: 0, text: 'abcdef' }]);

function answer(update: Uint8Array): string {
  const applied = applyDocumentUpdate(start, update);
  return applied.ok ? applied.value.text : applied.refusal;
}

await test('an update as a device writes it is accepted', () => {
  assert.equal(
    answer(updateOf([{ client: 2, clock: 0, after: [1, 5], text: 'g' }])),
    'abcdefg',
  );
  assert.equal(
    answer(
      updateOf(
        [],
        [
          [0, 1],
          [2, 2],
        ],
      ),
    ),
    'bef',
  );
});

await test('an update of another form is refused', () => {
  const twice = [
    { client: 2, clock: 0, text: 'x' },
    { client: 2, clock: 1, after: [2, 0], text: 'y' },
  ] as const;
  assert.equal(answer(updateOf(twice)), 'malformed');
  for (const ranges of [
    [
      [0, 3],
      [2, 2],
    ],
    [
      [2, 2],
      [2, 2],
    ],
    [[3, 0]],
  ] as const)
    assert.equal(answer(updateOf([], ranges)), 'malformed');
  for (const part of [
    { client: 2, clock: 0, text: '' },
    { client: 2 ** 32, clock: 0, text: 'x' },
  ])
    assert.equal(answer(updateOf([part])), 'malformed');
});

await test('an update that waits for other work is refused', () => {
  const waits = (after: readonly [number, number], clock = 0) =>
    answer(updateOf([{ client: 2, clock, after, text: 'x' }]));
  assert.equal(waits([1, 6]), 'missing-dependency');
  assert.equal(waits([3, 0]), 'missing-dependency');
  assert.equal(waits([1, 5], 1), 'missing-dependency');
  assert.equal(
    answer(
      updateOf([
        { client: 3, clock: 0, after: [2, 0], text: 'x' },
        { client: 2, clock: 0, after: [3, 0], text: 'y' },
      ]),
    ),
    'missing-dependency',
  );
});

await test('writers that build on each other are accepted', () => {
  const update = updateOf([
    { client: 4, clock: 0, after: [3, 0], text: 'z' },
    { client: 3, clock: 0, after: [2, 0], text: 'y' },
    { client: 2, clock: 0, after: [1, 5], text: 'x' },
  ]);
  assert.equal(answer(update), 'abcdefxyz');
  assert.equal(answer(Y.mergeUpdates([update, start])), 'abcdefxyz');
});
