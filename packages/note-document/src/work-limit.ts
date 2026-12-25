/**
 * A limit on the work of one document operation.
 *
 * Yjs has no limit of its own, so this module counts what Yjs does while one
 * synchronous call runs and stops the call at the limit. It counts the items
 * that an insertion passes to find its place, and the items that move when
 * one is divided or joined. The count depends only on the bytes, so each
 * computer gives the same answer for the same work.
 *
 * Yjs offers no place to count, so the methods below are replaced for the time
 * of the call and put back after it. `work-limit.test.ts` names the exact count
 * of small documents, so a release of Yjs that no longer calls one of them
 * fails there.
 */
import * as Y from 'yjs';

/** Moved items cost much less than passed items, so this many count as one. */
const movedPerUnit = 32;

/** Thrown out of a call that reached its limit. */
export class WorkLimitError extends Error {
  constructor() {
    super('The document operation reached its work limit.');
    this.name = 'WorkLimitError';
  }
}

/** The outcome of one counted call. */
export type CountedWork<T> =
  | { readonly done: true; readonly value: T; readonly work: number }
  | { readonly done: false; readonly work: number };

type Counter = {
  readonly limit: number;
  passed: number;
  moved: number;
  /** The store of the document that the call works on now. */
  store: Y.Doc['store'] | null;
  /** Whether an item was divided and its move is not counted yet. */
  divided: boolean;
  /** The clock and client of the last item that took its neighbour. */
  joined: Y.ID | null;
};

let active: Counter | null = null;

const workOf = (counter: Counter): number =>
  counter.passed + Math.floor(counter.moved / movedPerUnit);

function check(counter: Counter): void {
  if (workOf(counter) > counter.limit) throw new WorkLimitError();
}

/** Counts the items behind one place in the list of a writer. */
function countMoved(counter: Counter, id: Y.ID): void {
  const structs = counter.store?.clients.get(id.client);
  if (structs === undefined) return;
  counter.moved += structs.length - Y.findIndexSS(structs, id.clock);
  check(counter);
}

/** Whether both are the parts of one divided item, which moves items once. */
function follows(left: Y.Item | null, right: Y.Item): boolean {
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
    counter.passed += 1;
    check(counter);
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
      'integrate',
      (integrate) =>
        function (this: Y.Item, transaction, offset) {
          if (active !== null) {
            active.store = transaction.doc.store;
            if (active.divided) {
              active.divided = false;
              const { left, right } = this;
              if (left !== null) countMoved(active, left.id);
              if (right !== null && !follows(left, right))
                countMoved(active, right.id);
            }
            countPassed(active, this, offset, transaction.doc.store);
          }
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
            if (active.divided) {
              active.divided = false;
              countMoved(active, this.id);
            }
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
          if (active !== null) active.divided = true;
          return divide.call(this, offset);
        },
    ),
  () =>
    replace(
      Y.ContentDeleted.prototype,
      'splice',
      (divide) =>
        function (this: Y.ContentDeleted, offset) {
          if (active !== null) active.divided = true;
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

/**
 * Runs one synchronous document operation, and stops it past `limit`.
 *
 * A counted call inside another counts for both, and it stops at the smaller
 * of its own limit and what remains of the outer one.
 */
export function countWork<T>(limit: number, run: () => T): CountedWork<T> {
  const outer = active;
  const remaining =
    outer === null ? limit : Math.min(limit, outer.limit - workOf(outer));
  const counter: Counter = {
    limit: remaining,
    passed: 0,
    moved: 0,
    store: null,
    divided: false,
    joined: null,
  };
  const putBack = outer === null ? replaceMethods() : null;
  active = counter;
  try {
    const value = run();
    return { done: true, value, work: workOf(counter) };
  } catch (error) {
    if (!(error instanceof WorkLimitError)) throw error;
    return { done: false, work: workOf(counter) };
  } finally {
    active = outer;
    putBack?.();
    if (outer !== null) {
      outer.passed += counter.passed;
      outer.moved += counter.moved;
    }
  }
}
