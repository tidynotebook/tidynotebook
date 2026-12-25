import * as encoding from 'lib0/encoding';
import * as Y from 'yjs';

const stringItem = 4;
const hasOrigin = 128;

/** The document with one more writer, so that its load has another order. */
export function inOppositeOrder(document: Uint8Array): Uint8Array {
  const writers = [
    ...Y.decodeStateVector(Y.encodeStateVectorFromUpdate(document)),
  ].sort(([one], [other]) => one - other);
  const last = writers.at(-1);
  if (last === undefined) return document;
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, 1);
  encoding.writeVarUint(encoder, writers.length);
  encoding.writeVarUint(encoder, last[0] + 1);
  encoding.writeVarUint(encoder, 0);
  for (const [client, clock] of writers) {
    encoding.writeUint8(encoder, stringItem | hasOrigin);
    encoding.writeVarUint(encoder, client);
    encoding.writeVarUint(encoder, clock - 1);
    encoding.writeVarString(encoder, ' ');
  }
  encoding.writeVarUint(encoder, 0);
  return Y.mergeUpdates([document, encoding.toUint8Array(encoder)]);
}
