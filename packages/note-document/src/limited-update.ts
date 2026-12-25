/**
 * Applies one foreign update within a limit of work.
 *
 * A document that needs much work to load needs it again at each save and at
 * each open of the note, so the update that would cause it is refused. A
 * document that already needs much stays open: an update that adds little is
 * accepted up to a higher limit, so the note takes the next small edit.
 */
import { documentBounds, type DocumentBounds } from './bounds.ts';
import {
  joinUpdate,
  loadDocument,
  updateRefusal,
  type AppliedDocument,
  type DocumentResult,
} from './document.ts';
import { countWork } from './work-limit.ts';

/** The limits of work, in the unit of `countWork`. */
export type WorkLimits = {
  /** Most work that one update may need, and a document that takes it. */
  readonly update: number;
  /** Most work that a stored document may need when it loads. */
  readonly stored: number;
  /** The work of an update that a document past `update` still accepts. */
  readonly small: number;
  /** Takes the work of each load of the document. */
  readonly onLoad?: (work: number) => void;
};

const refused = { ok: false, refusal: 'too-much-work' } as const;

/**
 * Applies one update to a document whose result is not stored, so the result
 * is not loaded again to count it. `joined` is the work of the update alone.
 */
export function applyUpdateWithin(
  document: Uint8Array,
  update: Uint8Array,
  limits: Pick<WorkLimits, 'update' | 'stored' | 'onLoad'>,
  bounds: DocumentBounds = documentBounds,
): DocumentResult<AppliedDocument & { readonly joined: number }> {
  const refusal = updateRefusal(update, bounds);
  if (refusal !== null) return { ok: false, refusal };
  const loaded = countWork(limits.stored, () => loadDocument(document));
  limits.onLoad?.(loaded.work);
  if (!loaded.done) return refused;
  const doc = loaded.value;
  try {
    const joined = countWork(limits.update, () =>
      joinUpdate(doc, update, bounds),
    );
    if (!joined.done) return refused;
    if (!joined.value.ok) return joined.value;
    return {
      ok: true,
      value: {
        ...joined.value.value,
        joined: joined.work,
      },
    };
  } finally {
    doc.destroy();
  }
}

/**
 * Applies one update to a stored document, or refuses it.
 *
 * The update answers only for the work that it needs itself, so a small edit
 * never pays for the work that the note holds already.
 */
export function saveUpdateWithin(
  document: Uint8Array,
  update: Uint8Array,
  limits: WorkLimits,
  bounds: DocumentBounds = documentBounds,
): DocumentResult<AppliedDocument> {
  const applied = applyUpdateWithin(document, update, limits, bounds);
  if (!applied.ok) return applied;
  const { document: next, text, joined } = applied.value;
  const again = countWork(limits.stored, () => {
    loadDocument(next).destroy();
  });
  limits.onLoad?.(again.work);
  if (!again.done) return refused;
  if (again.work > limits.update && joined > limits.small) return refused;
  return { ok: true, value: { document: next, text } };
}
