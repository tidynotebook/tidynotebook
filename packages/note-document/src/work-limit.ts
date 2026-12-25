/**
 * A limit on the work of one document operation.
 *
 * The count depends only on the bytes, so each computer gives the same answer.
 * Yjs offers no place to count, so the methods below are replaced for the time
 * of one synchronous call and put back after it.
 */
import * as Y from 'yjs';

const movedPerUnit = 256;

/** Thrown out of a call that reached its limit. */
export class WorkLimitError extends Error {
  constructor() {
    super('The document operation reached its work limit.');
    this.name = 'WorkLimitError';
  }
}

/** The limits of one call. */
export type WorkLimit = {
  /** Most work of the call without the loads of stored documents. */
  readonly own: number;
  /** Most work of each load. */
  readonly load: number;
};

/** What one call needed. */
export type WorkCount = {
  readonly own: number;
  /** The work of all loads, and of the largest one. */
  readonly loads: number;
  readonly largestLoad: number;
  /** The items that were read, which is at least the size of the result. */
  readonly items: number;
  /** The items that were read without the loads. */
  readonly added: number;
};

/** The outcome of one counted call. */
export type CountedWork<T> = WorkCount &
  ({ readonly done: true; readonly value: T } | { readonly done: false });

type Tally = { passed: number; moved: number };

type Counter = {
  readonly limit: WorkLimit;
  readonly own: Tally;
  /** The load that runs now. */
  load: Tally | null;
  loads: number;
  largestLoad: number;
  items: number;
  added: number;
  /** The store of the document that the call works on now. */
  store: Y.Doc['store'] | null;
  /** The divided items whose moves are not counted yet. */
  divided: number;
  /** The clock and client of the last item that took its neighbour. */
  joined: Y.ID | null;
};

let active: Counter | null = null;

const workOf = ({ passed, moved }: Tally): number =>
  passed + Math.floor(moved / movedPerUnit);

function add(counter: Counter, passed: number, moved: number): void {
  const tally = counter.load ?? counter.own;
  tally.passed += passed;
  tally.moved += moved;
  const { load, own } = counter.limit;
  if (workOf(tally) > (counter.load === null ? own : load))
    throw new WorkLimitError();
}

function addItems(counter: Counter, count: number): void {
  counter.items += count;
  if (counter.load === null) counter.added += count;
}

/** Counts the items behind one place in the list of a writer. */
function countMoved(counter: Counter, id: Y.ID, times = 1): void {
  const structs = counter.store?.clients.get(id.client);
  if (structs === undefined) return;
  add(counter, 0, times * (structs.length - Y.findIndexSS(structs, id.clock)));
}

/** Whether both are the parts of one divided item, which moves items once. */
function follows(
  left: Y.AbstractStruct | null,
  right: Y.AbstractStruct,
): boolean {
  return (
    left !== null &&
    left.id.client === right.id.client &&
    left.id.clock + left.length === right.id.clock
  );
}

/**
 * Counts the items that `item` passes, and stops where Yjs stops. The document
 * can hold the first `offset` characters of the item already, and the rest then
 * goes behind them.
 */
function countPassed(
  counter: Counter,
  item: Y.Item,
  offset: number,
  store: Y.Doc['store'],
): void {
  const { right, parent } = item;
  const { client, clock } = item.id;
  if (!(parent instanceof Y.AbstractType)) return;
  const held = offset === 0 ? null : Y.createID(client, clock + offset - 1);
  const origin = held ?? item.origin;
  const left = held === null ? item.left : Y.getItem(store, held);
  if (left !== null && !(left instanceof Y.Item)) return;
  if (
    left === null ? right !== null && right.left === null : left.right === right
  )
    return;
  const first = left === null ? parent._start : left.right;
  let seen: Set<Y.Item> | null = null;
  for (
    let other = first;
    other !== null && other !== right;
    other = other.right
  ) {
    add(counter, 1, 0);
    seen?.add(other);
    if (Y.compareIDs(origin, other.origin)) {
      if (
        other.id.client >= client &&
        Y.compareIDs(item.rightOrigin, other.rightOrigin)
      )
        return;
      continue;
    }
    if (other.origin === null) return;
    if (seen === null) {
      seen = new Set();
      for (let at = first; at !== null; at = at.right) {
        seen.add(at);
        if (at === other) break;
      }
    }
    const before = Y.getItem(store, other.origin);
    if (!(before instanceof Y.Item) || !seen.has(before)) return;
  }
}

/** One run of joined neighbours leaves the list in one step. */
function countJoined(left: Y.ID, right: Y.ID): void {
  if (active === null) return;
  const inRun = active.joined !== null && Y.compareIDs(active.joined, right);
  active.joined = left;
  if (!inRun) countMoved(active, left);
}

/** Counts the moves of the items that were divided beside a new one. */
function countDivided(
  counter: Counter,
  left: Y.AbstractStruct | null,
  right: Y.AbstractStruct | null,
): void {
  if (counter.divided === 0) return;
  addItems(counter, counter.divided);
  counter.divided = 0;
  if (left !== null) countMoved(counter, left.id);
  if (right !== null && !follows(left, right)) countMoved(counter, right.id);
}

/** Puts one method in the place of another, and gives the way back. */
function replace<T extends object, K extends keyof T>(
  target: T,
  name: K,
  wrap: (method: T[K]) => T[K],
): () => void {
  const method = target[name];
  if (!Object.hasOwn(target, name) || typeof method !== 'function')
    throw new Error(`This release of Yjs has no ${String(name)} to count.`);
  target[name] = wrap(method);
  return () => {
    target[name] = method;
  };
}

const replacements: readonly (() => () => void)[] = [
  () =>
    replace(
      Y.Item.prototype,
      'getMissing',
      (getMissing) =>
        function (this: Y.Item, transaction, store) {
          const missing = getMissing.call(this, transaction, store);
          if (active !== null) {
            active.store = store;
            countDivided(active, this.left, this.right);
          }
          return missing;
        },
    ),
  () =>
    replace(
      Y.Item.prototype,
      'integrate',
      (integrate) =>
        function (this: Y.Item, transaction, offset) {
          if (active !== null) {
            const { store } = transaction.doc;
            active.store = store;
            addItems(active, 1);
            countDivided(active, this.left, this.right);
            countPassed(active, this, offset, store);
          }
          integrate.call(this, transaction, offset);
          // The rest of an item that the document holds in part is no division.
          if (active !== null && offset > 0) active.divided = 0;
        },
    ),
  () =>
    replace(
      Y.GC.prototype,
      'integrate',
      (integrate) =>
        function (this: Y.GC, transaction, offset) {
          if (active !== null) addItems(active, 1);
          integrate.call(this, transaction, offset);
        },
    ),
  () =>
    replace(
      Y.Item.prototype,
      'delete',
      (remove) =>
        function (this: Y.Item, transaction) {
          if (active !== null) {
            active.store = transaction.doc.store;
            const { divided } = active;
            addItems(active, divided);
            active.divided = 0;
            if (divided > 0) countMoved(active, this.id, divided);
          }
          remove.call(this, transaction);
        },
    ),
  () =>
    replace(
      Y.Item.prototype,
      'mergeWith',
      (mergeWith) =>
        function (this: Y.Item, right) {
          const joined = mergeWith.call(this, right);
          if (joined) countJoined(this.id, right.id);
          return joined;
        },
    ),
  () =>
    replace(
      Y.GC.prototype,
      'mergeWith',
      (mergeWith) =>
        function (this: Y.GC, right) {
          const joined = mergeWith.call(this, right);
          if (joined) countJoined(this.id, right.id);
          return joined;
        },
    ),
  () =>
    replace(
      Y.ContentString.prototype,
      'splice',
      (divide) =>
        function (this: Y.ContentString, offset) {
          if (active !== null) active.divided += 1;
          return divide.call(this, offset);
        },
    ),
  () =>
    replace(
      Y.ContentDeleted.prototype,
      'splice',
      (divide) =>
        function (this: Y.ContentDeleted, offset) {
          if (active !== null) active.divided += 1;
          return divide.call(this, offset);
        },
    ),
];

/** Replaces every method, or none of them. Gives the way back. */
function replaceMethods(): () => void {
  const back: (() => void)[] = [];
  const putBack = (): void => {
    for (const step of back) step();
  };
  try {
    for (const start of replacements) back.push(start());
  } catch (error) {
    putBack();
    throw error;
  }
  return putBack;
}

function endLoad(counter: Counter): void {
  if (counter.load === null) return;
  const work = workOf(counter.load);
  counter.loads += work;
  counter.largestLoad = Math.max(counter.largestLoad, work);
  counter.load = null;
}

/** Runs the load of a stored document, which has a limit of its own. */
export function countLoad<T>(run: () => T): T {
  const counter = active;
  if (counter === null || counter.load !== null) return run();
  counter.load = { passed: 0, moved: 0 };
  try {
    return run();
  } finally {
    endLoad(counter);
  }
}

/**
 * Runs one synchronous document operation, and stops it past `limit`.
 *
 * A call inside another keeps to what remains of the outer limit, and counts
 * for both.
 */
export function countWork<T>(limit: WorkLimit, run: () => T): CountedWork<T> {
  const outer = active;
  const counter: Counter = {
    limit:
      outer === null
        ? limit
        : {
            own: Math.min(limit.own, outer.limit.own - workOf(outer.own)),
            load: Math.min(limit.load, outer.limit.load),
          },
    own: { passed: 0, moved: 0 },
    load: null,
    loads: 0,
    largestLoad: 0,
    items: 0,
    added: 0,
    store: null,
    divided: 0,
    joined: null,
  };
  const counted = (): WorkCount => ({
    own: workOf(counter.own),
    loads: counter.loads,
    largestLoad: counter.largestLoad,
    items: counter.items,
    added: counter.added,
  });
  const putBack = outer === null ? replaceMethods() : null;
  active = counter;
  try {
    const value = run();
    return { done: true, value, ...counted() };
  } catch (error) {
    if (!(error instanceof WorkLimitError)) throw error;
    return { done: false, ...counted() };
  } finally {
    active = outer;
    putBack?.();
    if (outer !== null) {
      outer.own.passed += counter.own.passed;
      outer.own.moved += counter.own.moved;
      outer.loads += counter.loads;
      outer.largestLoad = Math.max(outer.largestLoad, counter.largestLoad);
      outer.items += counter.items;
      outer.added += counter.added;
    }
  }
}
