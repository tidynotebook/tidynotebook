/**
 * Writes into a stored document within a limit of work.
 *
 * A stored document must stay open for the next small edit, so a write answers
 * for the document that it leaves.
 */
import { documentBounds, type DocumentBounds } from './bounds.ts';
import {
  applyDocumentUpdate,
  loadDocument,
  type AppliedDocument,
  type DocumentResult,
} from './document.ts';
import { inOppositeOrder } from './load-order.ts';
import { countWork, type WorkCount } from './work-limit.ts';

/** The limits of work, in the unit of `countWork`. */
export type WorkLimits = {
  /** Most work of one write without the loads. */
  readonly update: number;
  /** The load from which a document takes only small writes. */
  readonly large: number;
  /** Most work that a stored document may need when it loads. */
  readonly stored: number;
  /** As `stored`, for each order of the load that a later edit can cause. */
  readonly anyOrder: number;
  /** Most work of a small write. */
  readonly small: number;
  /** Takes the work of each step, also of a refused one. */
  readonly onWork?: (work: WorkCount) => void;
};

const refused = { ok: false, refusal: 'too-much-work' } as const;

/** Runs one write of a stored document, and refuses it past a limit. */
export function writeWithin(
  limits: WorkLimits,
  write: () => DocumentResult<AppliedDocument>,
): DocumentResult<AppliedDocument> {
  const { update, large, stored, anyOrder, small, onWork } = limits;
  const loads = (document: Uint8Array, limit: number): boolean => {
    const load = countWork({ own: 0, load: limit }, () => {
      loadDocument(document).destroy();
    });
    onWork?.(load);
    return load.done;
  };
  const written = countWork({ own: update, load: stored }, write);
  onWork?.(written);
  if (!written.done) return refused;
  if (!written.value.ok) return written.value;
  // The load of a short document is always below the limit.
  if (written.items ** 2 <= large) return written.value;
  const isSmall = written.own <= small;
  if (!isSmall && written.largestLoad > large) return refused;
  const { document } = written.value.value;
  if (!loads(document, isSmall ? stored : large)) return refused;
  if (written.added * written.items <= small) return written.value;
  return loads(inOppositeOrder(document), isSmall ? anyOrder : large)
    ? written.value
    : refused;
}

/** Applies one foreign update to a stored document, or refuses it. */
export function saveUpdateWithin(
  document: Uint8Array,
  update: Uint8Array,
  limits: WorkLimits,
  bounds: DocumentBounds = documentBounds,
): DocumentResult<AppliedDocument> {
  return writeWithin(limits, () =>
    applyDocumentUpdate(document, update, bounds),
  );
}
