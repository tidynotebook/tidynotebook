/**
 * The edits that came after the latest completion of a to-do.
 *
 * A reopen puts the date and the checks back only when nobody edited them after
 * the completion. A completion comes from a command of a person, or from a
 * device that gave the to-do back after the server lost it.
 */

/** One event of a to-do, as far as its completions are concerned. */
export type CompletionEvent = {
  readonly command: 'complete' | 'reopen' | 'edit' | 'return';
  /** The fields whose value a person or the return changed. */
  readonly edited: readonly string[];
  /** The completions that the return added. */
  readonly added: readonly string[];
  /** The ones of `added` that the to-do still has. */
  readonly kept: readonly string[];
  /** The completions that the return took back. */
  readonly removed: readonly string[];
};

/**
 * Reads the events from the newest one back to the one that made the completion.
 *
 * A complete event does not name its completion, and a reopen takes the latest
 * completion back. So a reopen cancels the complete before it, and a return
 * cancels one for each completion that it took back and that no return added.
 */
export function editedAfterCompletion(
  newestFirst: readonly CompletionEvent[],
  completionId: string,
): { readonly due: boolean; readonly description: boolean } {
  const edited = new Set<string>();
  const answer = () => ({
    due: edited.has('due'),
    description: edited.has('description'),
  });
  const isReturned = newestFirst.some(({ added }) =>
    added.includes(completionId),
  );
  /** What the event after this one did to a completion that a return names. */
  const next = new Map<string, 'added' | 'removed'>();
  let canceled = 0;
  for (const [index, event] of newestFirst.entries()) {
    if (event.added.includes(completionId)) return answer();
    if (event.command === 'complete' && !isReturned) {
      if (canceled === 0) return answer();
      canceled -= 1;
    }
    if (event.command === 'reopen') canceled += 1;
    for (const id of event.added) {
      const isReopened =
        next.get(id) === 'added' || (!next.has(id) && !event.kept.includes(id));
      if (isReopened) canceled -= 1;
      next.set(id, 'added');
    }
    for (const id of event.removed) {
      const older = newestFirst.slice(index + 1);
      if (!older.some(({ added }) => added.includes(id))) canceled += 1;
      next.set(id, 'removed');
    }
    for (const field of event.edited) edited.add(field);
  }
  return answer();
}
