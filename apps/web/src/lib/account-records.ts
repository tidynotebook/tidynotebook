/** The records of this browser that belong to one account. */
export type RecordStorage = Pick<Storage, 'length' | 'key' | 'removeItem'>;

/** Removes the records of a name whose account goes. */
export function forgetRecords(
  name: string,
  storage: RecordStorage,
  goes: (accountId: string) => boolean,
): void {
  const prefix = `notesapp.${name}:`;
  const keys = Array.from({ length: storage.length }, (_, at) =>
    storage.key(at),
  );
  for (const key of keys) {
    if (key === null || !key.startsWith(prefix)) continue;
    if (goes(key.slice(prefix.length).split(':')[0] ?? ''))
      storage.removeItem(key);
  }
}
