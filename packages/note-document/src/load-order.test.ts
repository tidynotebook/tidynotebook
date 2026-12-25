import assert from 'node:assert/strict';
import test from 'node:test';
import * as Y from 'yjs';
import { clocksOf, keepsLoadOrder } from './load-order.ts';
import { noteTextRoot } from './refusal.ts';

/** The writer that a load of the document joins first. */
function firstWriter(document: Uint8Array): number | undefined {
  let first: number | undefined;
  const integrate: unknown = Reflect.get(Y.Item.prototype, 'integrate');
  assert.ok(typeof integrate === 'function');
  Y.Item.prototype.integrate = function (...given) {
    first ??= this.id.client;
    Reflect.apply(integrate, this, given);
  };
  try {
    Y.applyUpdate(new Y.Doc(), document);
  } finally {
    Reflect.set(Y.Item.prototype, 'integrate', integrate);
  }
  return first;
}

/** A document of two writers that do not know each other. */
function twoWriters(): Y.Doc {
  const doc = new Y.Doc();
  for (const clientID of [10, 20]) {
    const writer = new Y.Doc();
    writer.clientID = clientID;
    writer.getText(noteTextRoot).insert(0, 'word');
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(writer));
  }
  return doc;
}

/** Writes one letter behind the last character of one writer. */
function letterBehind(doc: Y.Doc, writer: number, clientID: number): void {
  const text = doc.getText(noteTextRoot);
  let at = 0;
  for (let item = text._start; item !== null; item = item.right) {
    at += item.length;
    if (item.id.client === writer) break;
  }
  doc.clientID = clientID;
  text.insert(at, 'x');
}

for (const [writer, clientID, first] of [
  [10, 5, 20],
  [20, 30, 20],
  [10, 30, 10],
] as const)
  await test(`a letter of writer ${clientID} behind writer ${writer}`, () => {
    const doc = twoWriters();
    const before = clocksOf(doc);
    assert.equal(firstWriter(Y.encodeStateAsUpdate(doc)), 20);
    letterBehind(doc, writer, clientID);
    assert.equal(firstWriter(Y.encodeStateAsUpdate(doc)), first);
    assert.equal(keepsLoadOrder(doc.store, before), first === 20);
  });
