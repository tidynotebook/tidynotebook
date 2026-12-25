/** The order in which Yjs joins the items of a document when it loads. */
import * as encoding from 'lib0/encoding';
import * as Y from 'yjs';

const stringItem = 4;
const hasOrigin = 128;

type Struct = Y.AbstractStruct;

/** Gives the clock that a writer reached. */
type Clocks = (client: number) => number;

/** The other writer that one item waits for, or `null`. */
function waitsFor(struct: Struct, clockOf: Clocks): number | null {
  if (!(struct instanceof Y.Item)) return null;
  for (const id of [struct.origin, struct.rightOrigin])
    if (
      id !== null &&
      id.client !== struct.id.client &&
      id.clock >= clockOf(id.client)
    )
      return id.client;
  return null;
}

/**
 * Gives each item to `take` in the order of a load. The answer is false when an
 * item names one that is in neither the list nor `held`.
 */
export function inLoadOrder(
  writers: ReadonlyMap<number, readonly Struct[]>,
  held: Clocks,
  take?: (struct: Struct) => void,
): boolean {
  const queues = new Map(
    [...writers]
      .sort(([one], [other]) => other - one)
      .map(([client, structs]) => [client, { next: 0, structs }]),
  );
  const reached = new Map<number, number>();
  const clockOf: Clocks = (client) => reached.get(client) ?? held(client);
  for (const queue of queues.values()) {
    const waiting: Struct[] = [];
    for (;;) {
      const struct = waiting.pop() ?? queue.structs[queue.next++];
      if (struct === undefined) break;
      if (struct instanceof Y.Skip) continue;
      const { client, clock } = struct.id;
      if (clock > clockOf(client)) return false;
      const needed = waitsFor(struct, clockOf);
      if (needed === null) {
        reached.set(client, Math.max(clockOf(client), clock + struct.length));
        take?.(struct);
        continue;
      }
      const other = queues.get(needed);
      const following = other?.structs[other.next];
      if (other === undefined || following === undefined) return false;
      other.next += 1;
      waiting.push(struct, following);
    }
  }
  return true;
}

/** The clock that a document reached for each writer. */
export function clocksOf({ store }: Y.Doc): ReadonlyMap<number, number> {
  return new Map(
    [...store.clients.keys()].map((client) => [
      client,
      Y.getState(store, client),
    ]),
  );
}

/** The parts of the load that `before` names, as client, start and end. */
function partsOf(
  writers: ReadonlyMap<number, readonly Struct[]>,
  before: ReadonlyMap<number, number>,
): number[] {
  const parts: number[] = [];
  inLoadOrder(
    writers,
    () => 0,
    ({ id: { client, clock }, length }) => {
      const end = Math.min(clock + length, before.get(client) ?? 0);
      if (end <= clock) return;
      if (parts.at(-3) === client && parts.at(-1) === clock) parts.pop();
      else parts.push(client, clock);
      parts.push(end);
    },
  );
  return parts;
}

/** Whether the items that `before` names load in the same order as before. */
export function keepsLoadOrder(
  { clients }: Y.Doc['store'],
  before: ReadonlyMap<number, number>,
): boolean {
  const earlier = new Map(
    [...clients].map(([client, structs]) => [
      client,
      structs.filter(({ id }) => id.clock < (before.get(client) ?? 0)),
    ]),
  );
  const now = partsOf(clients, before);
  const then = partsOf(earlier, before);
  return (
    now.length === then.length && now.every((value, at) => value === then[at])
  );
}

/** A copy of the document that loads in another order. */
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
