import {
  EditorState,
  type ChangeSpec,
  type Extension,
  type Transaction,
  type TransactionSpec,
} from '@codemirror/state';
import { canBreakTable } from './commands.ts';

/**
 * Takes a letter without the separator that came with it.
 *
 * Safari can put a letter into the hidden separator after the last cell of a
 * table. The editor then hears that the separator and its line break became
 * the letter and a separator, and a table escapes a pipe that a person types.
 */
function separatorFilter(
  transaction: Transaction,
): Transaction | TransactionSpec {
  if (!canBreakTable(transaction) || !transaction.isUserEvent('input.type'))
    return transaction;
  const changes: ChangeSpec[] = [];
  let found = false;
  transaction.changes.iterChanges((from, to, _fromB, _toB, inserted) => {
    const insert = inserted.toString();
    const old = transaction.startState.sliceDoc(from, to);
    const brings = /^\|\n?$/.test(old) && /[^|\\]\|$/.test(insert);
    found ||= brings;
    changes.push(
      brings ? { from, insert: insert.slice(0, -1) } : { from, to, insert },
    );
  });
  if (!found) return transaction;
  return {
    changes,
    selection: transaction.newSelection,
    userEvent: 'input.type',
    scrollIntoView: transaction.scrollIntoView,
  };
}

/** Comes after the table, because the last filter hears a change first. */
export const typedSeparator: Extension =
  EditorState.transactionFilter.of(separatorFilter);
