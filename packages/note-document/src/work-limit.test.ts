import assert from 'node:assert/strict';
import test from 'node:test';
import * as Y from 'yjs';
import {
  applyDocumentUpdate,
  noteTextRoot,
  readDocumentText,
} from './document.ts';
import { saveUpdateWithin, type WorkLimits } from './limited-update.ts';
import { countLoad, countWork } from './work-limit.ts';

/** A device that opened a document, with a fixed identity. */
function device(clientID: number, document?: Uint8Array): Y.Doc {
  const doc = new Y.Doc();
  doc.clientID = clientID;
  if (document !== undefined) Y.applyUpdate(doc, document);
  return doc;
}

function write(doc: Y.Doc, count: number): Y.Doc {
  const text = doc.getText(noteTextRoot);
  for (let line = 0; line < count; line += 1) text.insert(0, 'a\n');
  return doc;
}

const noLimit = { own: Infinity, load: Infinity };
const bytesOf = (doc: Y.Doc): Uint8Array => Y.encodeStateAsUpdate(doc);
const lines = bytesOf(write(device(1), 64));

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
  const doc = device(9, document);
  return countWork(noLimit, () => {
    Y.applyUpdate(doc, update);
  }).own;
}

const counted = [
  [Y.Item.prototype, 'getMissing'],
  [Y.Item.prototype, 'integrate'],
  [Y.GC.prototype, 'integrate'],
  [Y.Item.prototype, 'delete'],
  [Y.Item.prototype, 'mergeWith'],
  [Y.GC.prototype, 'mergeWith'],
  [Y.ContentString.prototype, 'splice'],
  [Y.ContentDeleted.prototype, 'splice'],
] as const;

const methods = (): unknown[] =>
  counted.map(([owner, name]) => Reflect.get(owner, name));

await test('an insertion counts', () => {
  const later = bytesOf(write(device(2), 10));
  assert.equal(workOf(lines, later), 640);
  const earlier = bytesOf(write(device(1), 10));
  assert.equal(workOf(bytesOf(write(device(2), 64)), earlier), 64);
});

await test('a usual edit counts nothing', () => {
  assert.equal(workOf(bytesOf(device(1)), lines), 0);
  assert.equal(
    workOf(
      lines,
      change(lines, (text) => text.insert(0, 'word')),
    ),
    0,
  );
});

await test('an edit inside an item counts', () => {
  const divided = change(lines, (text) => text.insert(127, 'word'));
  assert.equal(workOf(lines, divided), 2);
  const removed = change(lines, (text) => text.delete(127, 1));
  assert.equal(workOf(lines, removed), 2);
});

await test('an edit that joins items counts', () => {
  const doc = device(1);
  const text = doc.getText(noteTextRoot);
  text.insert(0, 'abc');
  text.delete(1, 1);
  write(doc, 64);
  const document = bytesOf(doc);
  const joined = change(document, (now) => {
    now.delete(128, 2);
  });
  assert.equal(workOf(document, joined), 2);
});

await test('an edit inside deleted text counts', () => {
  const doc = device(1);
  doc.gc = false;
  const text = doc.getText(noteTextRoot);
  text.insert(0, 'abcd');
  const before = bytesOf(doc);
  text.delete(0, 4);
  write(doc, 64);
  const { own } = countWork(noLimit, () => {
    Y.applyUpdate(
      doc,
      change(before, (now) => now.insert(2, 'x')),
    );
  });
  assert.equal(own, 2);
});

await test('a call past its limit stops, and Yjs is whole again', () => {
  const before = methods();
  const later = bytesOf(write(device(2), 10));
  const limit = { own: 100, load: Infinity };
  const stopped = countWork(limit, () => applyDocumentUpdate(lines, later));
  assert.equal(stopped.done, false);
  assert.equal(stopped.own, 101);
  assert.deepEqual(methods(), before);
  assert.throws(
    () =>
      countWork(limit, () => {
        throw new Error('Another failure.');
      }),
    /Another failure/,
  );
  assert.deepEqual(methods(), before);
  assert.ok(applyDocumentUpdate(lines, later).ok);
});

await test('a call inside another counts for both', () => {
  const later = bytesOf(write(device(2), 10));
  const join = () =>
    countWork({ ...noLimit, own: 700 }, () =>
      applyDocumentUpdate(lines, later),
    );
  const both = countWork(noLimit, () => [join().own, join().own]);
  assert.ok(both.done);
  assert.deepEqual(both.value, [640, 640]);
  assert.equal(both.own, 1280);
  const less = { ...noLimit, own: 1000 };
  assert.equal(countWork(less, () => [join(), join()]).own, 1001);
});

await test('a load has a limit of its own', () => {
  const both = write(device(1), 30);
  Y.applyUpdate(both, bytesOf(write(device(2), 30)));
  const document = bytesOf(both);
  const read = () => readDocumentText(document);
  const { own, loads } = countWork(noLimit, read);
  assert.equal(own, 0);
  assert.ok(countWork({ own: 0, load: loads }, read).done);
  assert.equal(countWork({ own: 0, load: loads - 1 }, read).done, false);
  const two = countWork({ own: 0, load: loads }, () => [read(), read()]);
  assert.ok(two.done);
  assert.equal(two.loads, 2 * loads);
  assert.equal(two.largestLoad, loads);
  assert.equal(
    countLoad(() => 'outside'),
    'outside',
  );
});

for (const [owner, name] of counted)
  await test(`a release of Yjs without ${owner.constructor.name}.${name} is refused`, () => {
    const before = methods();
    const method: unknown = Reflect.get(owner, name);
    Reflect.deleteProperty(owner, name);
    try {
      assert.throws(() => countWork(noLimit, () => null), /to count/);
    } finally {
      Reflect.set(owner, name, method);
    }
    assert.deepEqual(methods(), before);
  });

const refused = { ok: false, refusal: 'too-much-work' };

function limitsOf(limits: Partial<WorkLimits>): WorkLimits {
  return {
    update: 1000,
    large: 100,
    stored: 2000,
    anyOrder: 2000,
    small: 700,
    ...limits,
  };
}

await test('a save past the limit is refused, and a small one is not', () => {
  const later = bytesOf(write(device(2), 10));
  const save = (limits: Partial<WorkLimits>) =>
    saveUpdateWithin(lines, later, limitsOf(limits));
  assert.deepEqual(save({ update: 600 }), refused);
  assert.ok(save({ update: 640 }).ok);
});

/** A note of two writers, and one letter of a third one. */
function sharedNote() {
  const both = write(device(1), 30);
  Y.applyUpdate(both, bytesOf(write(device(2), 30)));
  const document = bytesOf(both);
  const letter = change(document, (text) => text.insert(0, 'x'), 3);
  const applied = applyDocumentUpdate(document, letter);
  assert.ok(applied.ok);
  return { document, letter, next: applied.value.document };
}

await test('a note past the limit still takes a small edit', () => {
  const { document, letter, next } = sharedNote();
  const limits = limitsOf({ large: 500, small: 20 });
  assert.ok(saveUpdateWithin(document, letter, limits).ok);
  const later = change(next, (text) => text.insert(9, 'y'), 4);
  assert.ok(saveUpdateWithin(next, later, limits).ok);
  const more = bytesOf(write(device(5), 1));
  assert.deepEqual(saveUpdateWithin(next, more, limits), refused);
  const closed = { ...limits, stored: 900 };
  assert.deepEqual(saveUpdateWithin(document, letter, closed), refused);
});

await test('the save that adds much is refused, not the letter after it', () => {
  const one = bytesOf(write(device(2), 30));
  const added = bytesOf(write(device(1), 30));
  const limits = limitsOf({ small: 200, anyOrder: 800 });
  assert.deepEqual(saveUpdateWithin(one, added, limits), refused);
  assert.ok(saveUpdateWithin(one, added, { ...limits, anyOrder: 1000 }).ok);
  const { document, letter } = sharedNote();
  assert.ok(saveUpdateWithin(document, letter, limits).ok);
});

await test('every step of a save tells its work', () => {
  const { document, letter } = sharedNote();
  let items = 0;
  const onWork: WorkLimits['onWork'] = (work) => {
    items += work.items;
  };
  assert.ok(saveUpdateWithin(document, letter, limitsOf({ onWork })).ok);
  assert.ok(items > 60);
});
