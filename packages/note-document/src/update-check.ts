/** Reads one update, which must have the form that Yjs writes. */
import * as decoding from 'lib0/decoding';
import * as Y from 'yjs';
import type { DocumentBounds } from './bounds.ts';
import { rangesAreSeparate } from './deleted-ranges.ts';
import { inLoadOrder } from './load-order.ts';
import { noteTextRoot, type DocumentRefusal } from './refusal.ts';

export type DecodedUpdate = ReturnType<typeof Y.decodeUpdate>;
/** Yjs gives each writer a number of 32 bits. */
const largestWriter = 0xffffffff;

type Struct = DecodedUpdate['structs'][number];

/**
 * Only plain text belongs to a note: a string or a deletion inside the text
 * root. A map entry, a formatting mark, an embed, a nested type, or any other
 * value is refused, because no reader of the note can hold it.
 */
function isPlainText(item: Y.Item): boolean {
  const { content, parentSub } = item;
  // A decoded item names its root by a string, which the type does not say.
  const parent: unknown = item.parent;
  return (
    parentSub === null &&
    (parent === null || parent === noteTextRoot) &&
    (content instanceof Y.ContentString || content instanceof Y.ContentDeleted)
  );
}

/** Whether each writer has one part, with no empty item and no empty range. */
function isWellMade(
  update: Uint8Array,
  { structs, ds }: DecodedUpdate,
): boolean {
  const writers = new Set(structs.map((struct) => struct.id.client));
  for (const writer of writers) if (writer > largestWriter) return false;
  if (decoding.readVarUint(decoding.createDecoder(update)) !== writers.size)
    return false;
  if (structs.some((it) => it.length <= 0 && !(it instanceof Y.Skip)))
    return false;
  return [...ds.clients.values()].every(rangesAreSeparate);
}

/** Decodes an update, or names the reason to refuse it. */
export function readUpdate(
  update: Uint8Array,
  bounds: DocumentBounds,
): DecodedUpdate | DocumentRefusal {
  if (update.byteLength > bounds.maxUpdateBytes) return 'too-large';
  let decoded: DecodedUpdate;
  try {
    decoded = Y.decodeUpdate(update);
  } catch {
    return 'malformed';
  }
  if (decoded.structs.length > bounds.maxUpdateStructs) return 'too-large';
  if (!isWellMade(update, decoded)) return 'malformed';
  for (const struct of decoded.structs)
    if (struct instanceof Y.Item && !isPlainText(struct))
      return 'unsupported-structure';
  return decoded;
}

/**
 * Whether an update names an insertion that it cannot reach. `held` gives the
 * clock that the document reached for a writer.
 */
export function waitsForInsertions(
  { structs }: DecodedUpdate,
  held: (client: number) => number,
): boolean {
  const writers = new Map<number, Struct[]>();
  for (const struct of structs) {
    const list = writers.get(struct.id.client);
    if (list === undefined) writers.set(struct.id.client, [struct]);
    else list.push(struct);
  }
  return !inLoadOrder(writers, held);
}
