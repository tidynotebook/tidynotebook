import assert from 'node:assert/strict';
import test from 'node:test';
import * as Y from 'yjs';
import { documentBounds } from './bounds.ts';
import {
  applyDocumentUpdate,
  documentStateVector,
  editDocumentRanges,
  encodeDocumentDelta,
  readDocumentText,
  replaceDocumentText,
  startDocument,
  type DocumentRangeEdit,
  type DocumentResult,
  type AppliedDocument,
} from './document.ts';

function value(result: DocumentResult<AppliedDocument>) {
  assert.ok(result.ok, JSON.stringify(result));
  return result.value;
}
await test('range edits preserve repeated character identities in either merge order', () => {
  const base = startDocument('aba');
  const deletion = value(
    editDocumentRanges(base, [{ offset: 0, length: 2, text: '' }]),
  );
  const device = value(
    editDocumentRanges(base, [{ offset: 2, length: 1, text: 'X' }]),
  );
  for (const [one, two] of [
    [deletion, device],
    [device, deletion],
  ] as const) {
    const merged = value(
      applyDocumentUpdate(
        one.document,
        encodeDocumentDelta(two.document, documentStateVector(base)),
      ),
    );
    assert.equal(merged.text, 'X');
  }
  const insert = value(
    editDocumentRanges(base, [{ offset: 2, length: 0, text: 'a' }]),
  );
  const merged = value(
    applyDocumentUpdate(
      device.document,
      encodeDocumentDelta(insert.document, documentStateVector(base)),
    ),
  );
  assert.equal(merged.text, 'abaX');
});
await test('ranges refer to original offsets and apply last to first', () => {
  const base = startDocument('abcdef');
  assert.equal(
    value(
      editDocumentRanges(base, [
        { offset: 0, length: 1, text: 'START' },
        { offset: 5, length: 1, text: 'END' },
        { offset: 2, length: 2, text: '' },
      ]),
    ).text,
    'STARTbeEND',
  );
  assert.equal(
    value(
      editDocumentRanges(base, [
        { offset: 1, length: 1, text: 'B' },
        { offset: 2, length: 1, text: 'C' },
      ]),
    ).text,
    'aBCdef',
  );
  assert.equal(value(editDocumentRanges(base, [])).text, 'abcdef');
});
await test('invalid ranges refuse atomically, including Unicode pair boundaries', () => {
  const base = startDocument('a😀bc');
  const copy = base.slice();
  const invalid: readonly DocumentRangeEdit[][] = [
    [{ offset: -1, length: 0, text: '' }],
    [{ offset: 1, length: -1, text: '' }],
    [{ offset: 0.5, length: 1, text: '' }],
    [{ offset: NaN, length: 1, text: '' }],
    [{ offset: 6, length: 0, text: '' }],
    [{ offset: 4, length: 2, text: '' }],
    [{ offset: 1, length: 1, text: '' }],
    [{ offset: 2, length: 0, text: 'X' }],
    [
      { offset: 0, length: 3, text: '' },
      { offset: 1, length: 2, text: 'x' },
    ],
    [
      { offset: 1, length: 0, text: 'x' },
      { offset: 1, length: 0, text: 'y' },
    ],
    [
      { offset: 1, length: 0, text: 'x' },
      { offset: 1, length: 2, text: 'y' },
    ],
  ];
  for (const edits of invalid) {
    assert.deepEqual(editDocumentRanges(base, edits), {
      ok: false,
      refusal: 'invalid-range',
    });
    assert.deepEqual(base, copy);
  }
  assert.deepEqual(
    editDocumentRanges(base, [{ offset: 0, length: 0, text: '\ud800' }]),
    { ok: false, refusal: 'not-well-formed' },
  );
  assert.equal(
    value(editDocumentRanges(base, [{ offset: 1, length: 2, text: '🌈' }]))
      .text,
    'a🌈bc',
  );
  assert.equal(readDocumentText(base), 'a😀bc');
});
await test('range count, inserted text, update bytes, structures and document bounds refuse atomically', () => {
  const base = startDocument('abcdef');
  const edits = [{ offset: 2, length: 0, text: 'more' }];
  for (const bounds of [
    { ...documentBounds, maxRangeEdits: 0 },
    { ...documentBounds, maxDocumentBytes: 2 },
    { ...documentBounds, maxUpdateBytes: 1 },
    { ...documentBounds, maxUpdateStructs: 0 },
    { ...documentBounds, maxDocumentBytes: base.byteLength },
  ])
    assert.deepEqual(editDocumentRanges(base, edits, bounds), {
      ok: false,
      refusal: 'too-large',
    });
  assert.equal(readDocumentText(base), 'abcdef');
});

/** The two ways in which an app or the server changes a range. */
const edits = {
  ranges: (base: Uint8Array, changes: readonly DocumentRangeEdit[]) =>
    value(editDocumentRanges(base, changes)),
  text: (base: Uint8Array, changes: readonly DocumentRangeEdit[]) =>
    value(replaceDocumentText(base, spliced(readDocumentText(base), changes))),
};
type Edit = (typeof edits)[keyof typeof edits];
function spliced(source: string, changes: readonly DocumentRangeEdit[]) {
  return changes.reduceRight(
    (text, { offset, length, text: next }) =>
      text.slice(0, offset) + next + text.slice(offset + length),
    source,
  );
}
/** The merge of an edit and of text that a device typed without the edit. */
function mergedWith(
  edit: Edit,
  base: Uint8Array,
  changes: readonly DocumentRangeEdit[],
  typed: DocumentRangeEdit,
): string {
  const edited = edit(base, changes).document;
  const device = value(editDocumentRanges(base, [typed])).document;
  const [one, two] = [
    value(applyDocumentUpdate(edited, device)).text,
    value(applyDocumentUpdate(device, edited)).text,
  ];
  assert.equal(one, two, 'both devices have the same text');
  return one;
}
// Each document gets a random number that decides the order of two texts at
// one place, so a wrong rule passes one round in two.
const rounds = Array.from({ length: 30 }, (_, index) => index);
/** Numbers that look random and are the same in each run. */
function random(seed: number) {
  let state = seed;
  const below = (most: number): number => {
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
    return Math.floor((state / 0x80000000) * most);
  };
  const pick = (from: readonly string[]) => from[below(from.length)] ?? '';
  return { below, pick };
}
await test('text that a device typed beside a replaced range stays on its side', () => {
  for (const edit of Object.values(edits))
    for (const [old, next] of [
      ['area', 'FIELD'],
      ['😀😀', '🌈'],
      ['e\u0301e\u0301', 'x'],
      ['👩‍👧👍🏽', 'x'],
    ] as const) {
      const base = startDocument(`#${old} end`);
      const changes = [{ offset: 1, length: old.length, text: next }];
      const end = 1 + old.length;
      for (const _round of rounds) {
        assert.equal(
          mergedWith(edit, base, changes, { offset: 1, length: 0, text: '-' }),
          `#-${next} end`,
        );
        assert.equal(
          mergedWith(edit, base, changes, {
            offset: end,
            length: 0,
            text: '-',
          }),
          `#${next}- end`,
        );
      }
    }
});
await test('text that a device typed before one replaced character stays before it', () => {
  for (const edit of Object.values(edits))
    for (const old of ['a', '😀', '👩‍👧', 'e\u0301'])
      for (const _round of rounds)
        assert.equal(
          mergedWith(
            edit,
            startDocument(`#${old} end`),
            [{ offset: 1, length: old.length, text: 'b' }],
            { offset: 1, length: 0, text: 'c' },
          ),
          '#cb end',
        );
});
await test('text that a device typed between two replaced ranges stays between them', () => {
  for (const _round of rounds)
    assert.equal(
      mergedWith(
        edits.ranges,
        startDocument('abcdef'),
        [
          { offset: 0, length: 3, text: 'ONE' },
          { offset: 3, length: 3, text: 'TWO' },
        ],
        { offset: 3, length: 0, text: '-' },
      ),
      'ONE-TWO',
    );
});
await test('a new text goes in at the border of a whole character', () => {
  for (const old of ['👩‍👧👩‍👧', 'e\u0301e\u0301', '👍🏽👍🏽', '\r\n\r\n']) {
    const doc = new Y.Doc();
    Y.applyUpdate(
      doc,
      edits.ranges(startDocument(old), [
        { offset: 0, length: old.length, text: 'x' },
      ]).document,
    );
    const lengths = [];
    for (let item = doc.getText('text')._start; item; item = item.right)
      lengths.push(item.length);
    assert.deepEqual(lengths, [old.length / 2, 1, old.length / 2]);
  }
});
await test('text that a device typed in an equal part of a replaced range stays at its place', () => {
  const base = startDocument('The area is north of the lake.');
  const changes = [
    { offset: 4, length: 25, text: 'FIELD is north of the lake' },
  ];
  for (const edit of Object.values(edits))
    for (const _round of rounds)
      assert.equal(
        mergedWith(edit, base, changes, { offset: 17, length: 0, text: 'ern' }),
        'The FIELD is northern of the lake.',
      );
});
await test('text typed beside a range with equal ends stays on its side', () => {
  for (const [old, next] of [
    ['area is north', 'FIELD is north'],
    ['north area', 'north FIELD'],
    ['the area is', 'the FIELD is'],
    ['work', 'work/new'],
    ['area', 'my area'],
    ['x area', 'Y area'],
    ['area x', 'area Y'],
    ['aaa', 'aaaa'],
    ['👩‍👧👍🏽', '👩‍👧👍🏽x'],
  ] as const) {
    const base = startDocument(`#${old} end`);
    const changes = [{ offset: 1, length: old.length, text: next }];
    const end = 1 + old.length;
    for (const _round of rounds) {
      const typed = { length: 0, text: '-' };
      assert.equal(
        mergedWith(edits.ranges, base, changes, { ...typed, offset: 1 }),
        `#-${next} end`,
      );
      assert.equal(
        mergedWith(edits.ranges, base, changes, { ...typed, offset: end }),
        `#${next}- end`,
      );
    }
  }
});
await test('a range that is equal to its new text changes nothing', () => {
  const base = startDocument('The area is north.');
  const same = { offset: 4, length: 4, text: 'area' };
  assert.deepEqual(
    documentStateVector(edits.ranges(base, [same]).document),
    documentStateVector(base),
  );
  assert.deepEqual(edits.ranges(base, [same]).document, base);
});
await test('an equal start or end stops at a whole character', () => {
  for (const [old, next, inserted] of [
    ['ab👍🏽cd', 'ab👍🏿cd', '👍🏿'],
    ['abe\u0301cd', 'abe\u0300cd', 'e\u0300'],
    ['ab👩‍👧cd', 'ab👨‍👧cd', '👨‍👧'],
    ['ab🇮🇳cd', 'ab🇮🇹cd', '🇮🇹'],
    ['ab🇮🇳cd', 'ab🇲🇳cd', '🇲🇳'],
    ['ab\r\ncd', 'ab\ncd', '\n'],
  ] as const) {
    const doc = new Y.Doc();
    const base = startDocument(old);
    Y.applyUpdate(doc, base);
    let added = '';
    doc.getText('text').observe((event) => {
      for (const part of event.delta)
        if (typeof part.insert === 'string') added += part.insert;
    });
    Y.applyUpdate(
      doc,
      edits.ranges(base, [{ offset: 0, length: old.length, text: next }])
        .document,
    );
    assert.equal(added, inserted);
  }
});
await test('random edits without another writer give exactly the asked text', () => {
  const parts = ['a', 'b ', '\n', '\r\n', 'é', 'e\u0301', '😀', '👩‍👧', 'word '];
  const { below, pick } = random(11);
  const words = (most: number) =>
    Array.from({ length: below(most) }, () => pick(parts));
  for (let round = 0; round < 400; round += 1) {
    const pieces = words(30);
    const source = pieces.join('');
    const changes: DocumentRangeEdit[] = [];
    let offset = 0;
    for (let index = 0; index < pieces.length;) {
      const count = 1 + below(4);
      const length = pieces.slice(index, index + count).join('').length;
      const kept = pieces.slice(index, index + count);
      kept[below(count)] = pick(parts);
      if (below(2) === 0)
        changes.push({
          offset,
          length,
          text: (below(2) === 0 ? words(5) : kept).join(''),
        });
      offset += length;
      index += count;
    }
    const wanted = spliced(source, changes);
    const base = startDocument(source);
    for (const edit of Object.values(edits)) {
      const { document, text } = edit(base, changes);
      assert.equal(text, wanted);
      assert.equal(readDocumentText(document), wanted);
    }
  }
});
