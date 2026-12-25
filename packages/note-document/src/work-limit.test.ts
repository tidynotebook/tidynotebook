import assert from 'node:assert/strict';
import test from 'node:test';
import * as Y from 'yjs';
import {
  applyDocumentUpdate,
  noteTextRoot,
  readDocumentText,
} from './document.ts';
import { applyUpdateWithin, saveUpdateWithin } from './limited-update.ts';
import { countWork } from './work-limit.ts';

/** A device that opened a document, with a fixed identity. */
function device(clientID: number, document?: Uint8Array): Y.Doc {
  const doc = new Y.Doc();
  doc.clientID = clientID;
  if (document !== undefined) Y.applyUpdate(doc, document);
  return doc;
}

/** Writes lines on top of a note, one at a time. */
function writeOnTop(doc: Y.Doc, lines: number): Y.Doc {
  const text = doc.getText(noteTextRoot);
  for (let line = 0; line < lines; line += 1) text.insert(0, 'a\n');
  return doc;
}

const bytesOf = (doc: Y.Doc): Uint8Array => Y.encodeStateAsUpdate(doc);
const lines = bytesOf(writeOnTop(device(1), 64));

/** What a device adds to a document, as one update. */
function change(
  document: Uint8Array,
  edit: (text: Y.Text) => void,
  clientID = 2,
): Uint8Array {
  const doc = device(clientID, document);
  edit(doc.getText(noteTextRoot));
  return Y.encodeStateAsUpdate(doc, Y.encodeStateVectorFromUpdate(document));
}

function workOf(document: Uint8Array, update: Uint8Array): number {
  const loaded = countWork(Infinity, () => device(9, document));
  assert.ok(loaded.done);
  const { value: doc } = loaded;
  return countWork(Infinity, () => {
    Y.applyUpdate(doc, update);
  }).work;
}

const counted = [
  [Y.Item.prototype, 'integrate'],
  [Y.Item.prototype, 'delete'],
  [Y.Item.prototype, 'mergeWith'],
  [Y.GC.prototype, 'mergeWith'],
  [Y.ContentString.prototype, 'splice'],
  [Y.ContentDeleted.prototype, 'splice'],
] as const;

const methods = (): unknown[] =>
  counted.map(([owner, name]) => Reflect.get(owner, name));

await test('the items that an insertion passes count one each', () => {
  const later = bytesOf(writeOnTop(device(2), 10));
  assert.equal(workOf(lines, later), 640);
  const earlier = bytesOf(writeOnTop(device(1), 10));
  assert.equal(workOf(bytesOf(writeOnTop(device(2), 64)), earlier), 64);
});

await test('work that joins no other work counts nothing', () => {
  assert.equal(workOf(bytesOf(device(1)), lines), 0);
  assert.equal(
    workOf(
      lines,
      change(lines, (text) => text.insert(0, 'word')),
    ),
    0,
  );
});

await test('the items that a divided item moves count in parts', () => {
  const divided = change(lines, (text) => text.insert(127, 'word'));
  assert.equal(workOf(lines, divided), 2);
  const removed = change(lines, (text) => text.delete(127, 1));
  assert.equal(workOf(lines, removed), 2);
});

await test('the items that joined items move count in parts', () => {
  const doc = device(1);
  const text = doc.getText(noteTextRoot);
  text.insert(0, 'abc');
  text.delete(1, 1);
  writeOnTop(doc, 64);
  const document = bytesOf(doc);
  const joined = change(document, (now) => {
    now.delete(128, 2);
  });
  assert.equal(workOf(document, joined), 2);
});

await test('a divided item of deleted text counts', () => {
  const doc = device(1);
  doc.gc = false;
  const text = doc.getText(noteTextRoot);
  text.insert(0, 'abcd');
  const before = bytesOf(doc);
  text.delete(0, 4);
  writeOnTop(doc, 64);
  const { work } = countWork(Infinity, () => {
    Y.applyUpdate(
      doc,
      change(before, (now) => now.insert(2, 'x')),
    );
  });
  assert.equal(work, 2);
});

await test('a call past its limit stops, and Yjs is whole again', () => {
  const before = methods();
  const later = bytesOf(writeOnTop(device(2), 10));
  const stopped = countWork(100, () => applyDocumentUpdate(lines, later));
  assert.deepEqual(stopped, { done: false, work: 101 });
  assert.deepEqual(methods(), before);
  assert.throws(
    () =>
      countWork(100, () => {
        throw new Error('Another failure.');
      }),
    /Another failure/,
  );
  assert.deepEqual(methods(), before);
  assert.ok(applyDocumentUpdate(lines, later).ok);
});

await test('a call inside another counts for both', () => {
  const later = bytesOf(writeOnTop(device(2), 10));
  const join = () => countWork(700, () => applyDocumentUpdate(lines, later));
  const both = countWork(Infinity, () => [join().work, join().work]);
  assert.deepEqual(both, { done: true, value: [640, 640], work: 1280 });
  assert.equal(countWork(1000, () => [join(), join()]).work, 1001);
});

for (const [owner, name] of counted)
  await test(`a release of Yjs without ${owner.constructor.name}.${name} is refused`, () => {
    const before = methods();
    const method: unknown = Reflect.get(owner, name);
    Reflect.deleteProperty(owner, name);
    try {
      assert.throws(() => countWork(1, () => null), /to count/);
    } finally {
      Reflect.set(owner, name, method);
    }
    assert.deepEqual(methods(), before);
  });

await test('a save past the limit is refused, and a small one is not', () => {
  const later = bytesOf(writeOnTop(device(2), 10));
  const limits = { update: 600, stored: 2000, small: 20 };
  assert.deepEqual(saveUpdateWithin(lines, later, limits), {
    ok: false,
    refusal: 'too-much-work',
  });
  assert.ok(saveUpdateWithin(lines, later, { ...limits, update: 640 }).ok);
});

await test('a note past the limit still takes a small edit', () => {
  const one = writeOnTop(device(1), 30);
  Y.applyUpdate(one, bytesOf(writeOnTop(device(2), 30)));
  const document = bytesOf(one);
  const letter = change(document, (text) => text.insert(0, 'x'), 3);
  const applied = applyDocumentUpdate(document, letter);
  assert.ok(applied.ok);
  const load = countWork(Infinity, () =>
    readDocumentText(applied.value.document),
  ).work;
  assert.equal(load, 930);

  const limits = { update: 500, stored: 1000, small: 20 };
  assert.ok(saveUpdateWithin(document, letter, limits).ok);
  const next = change(applied.value.document, (text) => text.insert(9, 'y'), 4);
  assert.ok(saveUpdateWithin(applied.value.document, next, limits).ok);

  const more = bytesOf(writeOnTop(device(5), 1));
  assert.deepEqual(saveUpdateWithin(applied.value.document, more, limits), {
    ok: false,
    refusal: 'too-much-work',
  });
  const closed = { ...limits, stored: 900 };
  assert.equal(saveUpdateWithin(document, letter, closed).ok, false);
});

await test('the work of a load and of an update are separate', () => {
  const later = bytesOf(writeOnTop(device(2), 10));
  const limits = { update: 640, stored: 0 };
  const applied = applyUpdateWithin(lines, later, limits);
  assert.ok(applied.ok);
  assert.equal(applied.value.joined, 640);
});
