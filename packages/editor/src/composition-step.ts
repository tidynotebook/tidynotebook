/**
 * One word of an input method is one undo step.
 *
 * The undo manager of the document starts a new step after a short pause. A
 * word of an input method is written in many small changes, so a slow word was
 * many steps, and an undo gave back a part of a word. The history of CodeMirror
 * joins the changes of one composition, and this rule does the same.
 *
 * The first change of a composition follows the usual rule, so a pause between
 * two words still starts a new step. A keyboard on Android can keep one
 * composition open over many words. There, a new word after a pause also starts
 * a new step.
 */
import type { Extension, Transaction } from '@codemirror/state';
import { ViewPlugin, type ViewUpdate } from '@codemirror/view';
import type { EditorBinding } from '@tidynotebook/note-document/editor-bridge';

type UndoSteps = Pick<EditorBinding['undoManager'], 'lastChange'>;

/** The length of the text that two strings share from their start. */
function sharedStart(before: string, after: string): number {
  let length = 0;
  while (length < before.length && before[length] === after[length])
    length += 1;
  return length;
}

/**
 * Whether a change only adds text that starts a new word.
 *
 * A keyboard can write the full composition again for each letter, so the text
 * that stays the same at the start does not count. A change that takes text
 * away corrects the present word.
 */
function startsWord({ changes, startState, newDoc }: Transaction): boolean {
  let starts = false;
  changes.iterChanges((fromA, toA, fromB, toB) => {
    const removed = startState.doc.sliceString(fromA, toA);
    const written = newDoc.sliceString(fromB, toB);
    const shared = sharedStart(removed, written);
    if (shared < removed.length || shared === written.length) return;
    const at = fromB + shared;
    const isAfterSpace = /\s/.test(
      newDoc.sliceString(Math.max(0, at - 1), at + 1),
    );
    const isBeforeWord = /^[\p{L}\p{M}\p{N}]/u.test(
      newDoc.sliceString(toB, toB + 2),
    );
    starts ||= isAfterSpace && !isBeforeWord;
  });
  return starts;
}

/** Joins the changes of one composition, before the document takes them. */
export function compositionSteps(
  steps: UndoSteps,
  hasLongCompositions: boolean,
): (transaction: Transaction) => void {
  return (transaction) => {
    if (
      transaction.docChanged &&
      transaction.isUserEvent('input.type.compose') &&
      !transaction.isUserEvent('input.type.compose.start') &&
      // A step that something else closed, such as an undo, stays closed.
      steps.lastChange > 0 &&
      !(hasLongCompositions && startsWord(transaction))
    )
      steps.lastChange = Date.now();
  };
}

/** Stands before the binding, which writes each update to the document. */
export function compositionAsOneStep(steps: UndoSteps): Extension {
  return ViewPlugin.define((view) => {
    const agent = view.dom.ownerDocument.defaultView?.navigator.userAgent ?? '';
    const join = compositionSteps(steps, agent.includes('Android'));
    return {
      update: ({ transactions }: ViewUpdate) => transactions.forEach(join),
    };
  });
}
