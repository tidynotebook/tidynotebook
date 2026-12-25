/**
 * Writes into a stored document within a limit of work.
 *
 * Most of the work is the load of the document, and the next small edit loads
 * it again. So a write also answers for the document that it leaves.
 */
import { documentBounds, type DocumentBounds } from './bounds.ts';
import {
  applyDocumentUpdate,
  loadDocument,
  type DocumentResult,
  type WrittenDocument,
} from './document.ts';
import { inOppositeOrder } from './load-order.ts';
import { countWork, type WorkCount } from './work-limit.ts';

/** The limits of one write, in the unit of `countWork`. */
export type WorkLimits = {
  /** Most work of the write with every load that it needs. */
  readonly total: number;
  /** Most work of the write without the loads. */
  readonly update: number;
  /** Most work of one load of a document that takes any write. */
  readonly large: number;
  /** Most work of one load of a document that takes a small write. */
  readonly stored: number;
  /** Most work of a small write without the loads. */
  readonly small: number;
  /** Most items that a small write adds. */
  readonly smallItems: number;
  /** Most items of a document after a write that is not small. */
  readonly items: number;
  /** Takes the work of each step, also of a refused one. */
  readonly onWork?: (work: WorkCount) => void;
};

const refused = { ok: false, refusal: 'too-much-work' } as const;

/** Runs one write of a stored document, and refuses it past a limit. */
export function writeWithin(
  limits: WorkLimits,
  write: () => DocumentResult<WrittenDocument>,
): DocumentResult<WrittenDocument> {
  const { total, update, large, stored, small, onWork } = limits;
  const written = countWork({ own: update, load: stored }, write);
  onWork?.(written);
  if (!written.done) return refused;
  if (!written.value.ok) return written.value;
  const { own, largestLoad, items, added } = written;
  // The load of a short document is always below the limit.
  if (items ** 2 <= large) return written.value;
  const isSmall = own <= small && added <= limits.smallItems;
  const limit = isSmall ? stored : large;
  if (largestLoad > limit || (!isSmall && items > limits.items)) return refused;

  let left = total - own - written.loads;
  const loads = (document: Uint8Array): boolean => {
    const load = countWork({ own: 0, load: Math.min(limit, left) }, () => {
      loadDocument(document).destroy();
    });
    onWork?.(load);
    left -= load.loads;
    return load.done;
  };
  const { document, keepsOrder } = written.value.value;
  // In the same order, each item passes at most the added ones more.
  const growth = added * items;
  const isKnown = largestLoad + own + growth <= limit && keepsOrder();
  if (!isKnown && !loads(document)) return refused;
  if (isSmall && growth <= large) return written.value;
  return loads(inOppositeOrder(document)) ? written.value : refused;
}

/** Whether one load of a stored document stays within a limit of work. */
export function loadsWithin(document: Uint8Array, load: number): boolean {
  return countWork({ own: 0, load }, () => {
    loadDocument(document).destroy();
  }).done;
}

/** Applies one foreign update to a stored document, or refuses it. */
export function saveUpdateWithin(
  document: Uint8Array,
  update: Uint8Array,
  limits: WorkLimits,
  bounds: DocumentBounds = documentBounds,
): DocumentResult<WrittenDocument> {
  return writeWithin(limits, () =>
    applyDocumentUpdate(document, update, bounds),
  );
}
