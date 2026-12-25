import { forgetRecords, type RecordStorage } from './account-records.ts';

/** The name of the records of `task-words.ts`. */
export const recordName = 'task-words';

/** Forgets the words that one account typed in its tasks and did not save. */
export function forgetTaskWords(
  accountId: string,
  storage: RecordStorage = window.localStorage,
): void {
  forgetRecords(recordName, storage, (owner) => owner === accountId);
}

/** Forgets those of each account but the signed in one, `null` for none. */
export function forgetIdleTaskWords(
  signedIn: string | null,
  storage: RecordStorage = window.localStorage,
): void {
  forgetRecords(recordName, storage, (owner) => owner !== signedIn);
}
