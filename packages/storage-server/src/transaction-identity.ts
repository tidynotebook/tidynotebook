/**
 * The two settings that the access rules of the database read: the account of
 * the transaction and the workspace that the transaction works on.
 *
 * The account decides the rights. The workspace only lets the rules answer one
 * time for all of its rows, so a row of another workspace gets its own answer.
 * Both settings end with the transaction, so none reaches the next user of a
 * pooled connection.
 */

/** Names the account and the workspace of the open transaction. */
export const nameTransaction =
  "select set_config('notesapp.account_id', $1, true), set_config('notesapp.workspace_id', $2, true)";

/** The settings of `nameTransaction` for a batch, from two SQL literals. */
export const transactionName = (account: string, workspace: string): string =>
  `set_config('notesapp.account_id', ${account}, true),
                set_config('notesapp.workspace_id', ${workspace}, true)`;
