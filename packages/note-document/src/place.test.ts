import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyDocumentUpdate,
  documentBounds,
  insertAtPlace,
  offsetOfPlace,
  openDocumentSession,
  placeAt,
  readDocumentText,
  replaceDocumentText,
  startDocument,
} from './index.ts';

const changed = (document: Uint8Array, text: string): Uint8Array => {
  const written = replaceDocumentText(document, text);
  assert.ok(written.ok);
  return written.value.document;
};

/** The text of `document` with `X` at the place that `offset` had in `from`. */
function insertedAt(from: Uint8Array, offset: number, document: Uint8Array) {
  const session = openDocumentSession(from);
  const place = placeAt(session, offset);
  session.destroy();
  const written = insertAtPlace(document, place, (_text, at) => ({
    offset: at ?? 0,
    text: at === null ? 'gone' : 'X',
    end: 1,
  }));
  assert.ok(written.ok);
  const applied = applyDocumentUpdate(document, written.value.update);
  assert.ok(applied.ok);
  return { ...applied.value, place: written.value.place };
}

await test('a place stays right while text before and after it changes', () => {
  const start = startDocument('one two three');
  const later = changed(start, 'zero one two and three four');
  assert.equal(
    insertedAt(start, 7, later).text,
    'zero one twoX and three four',
  );
  assert.equal(insertedAt(start, 0, start).text, 'Xone two three');
  assert.equal(insertedAt(start, 13, start).text, 'one two threeX');
});

await test('the place of a deleted text is where the text was', () => {
  const start = startDocument('one 222 three');
  const later = changed(start, 'one three');
  assert.match(insertedAt(start, 6, later).text, /^one ?X ?three$/);
});

await test('a document that never had the place answers no offset', () => {
  const other = startDocument('other');
  assert.equal(insertedAt(startDocument('one'), 2, other).text, 'goneother');
});

await test('the next place follows the inserted text', () => {
  const start = startDocument('ab');
  const { document, place } = insertedAt(start, 1, start);
  const session = openDocumentSession(document);
  assert.equal(offsetOfPlace(session, place), 2);
  assert.equal(offsetOfPlace(session, new Uint8Array([9, 9, 9])), null);
  session.destroy();
});

await test('an insertion past the bound changes nothing', () => {
  const start = startDocument('ab');
  const bounds = { ...documentBounds, maxDocumentBytes: 10 };
  const add = (text: string) => ({
    offset: text.length,
    text: 'long text',
    end: 9,
  });
  assert.deepEqual(insertAtPlace(start, null, add, bounds), {
    ok: false,
    refusal: 'too-large',
  });
  assert.equal(readDocumentText(start), 'ab');
});
