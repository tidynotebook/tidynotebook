import type { FoldMemory } from '@tidynotebook/editor';
import { keptAccountId } from '../../app/kept-account.ts';
import {
  readKeptFolds,
  withKeptFolds,
  writeKeptFolds,
} from '../../lib/kept-folds.ts';

/** The closed sections of one note, as this device keeps them. */
export function noteFolds(
  accountId: string,
  workspaceId: string,
  fileId: string,
): FoldMemory {
  return {
    read: () => readKeptFolds(accountId, workspaceId).get(fileId) ?? [],
    keep: (closed) => {
      // The editor closes after a sign-out removed the records of the account.
      if (keptAccountId() !== accountId) return;
      const kept = readKeptFolds(accountId, workspaceId);
      writeKeptFolds(
        accountId,
        workspaceId,
        withKeptFolds(kept, fileId, closed),
      );
    },
  };
}
