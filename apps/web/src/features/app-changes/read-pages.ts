import {
  statesAreKnown,
  withOlder,
  type AppChangeList,
} from '../../lib/app-changes.ts';

export type AppChangePage = Pick<AppChangeList, 'changes' | 'nextCursor'>;

/**
 * Reads older pages until the list has enough and can tell the state of each
 * row, or until the list ends. It gives null when a page cannot be read, and
 * the pages before that one stay.
 */
export async function readPages(
  from: AppChangeList | null,
  enough: (list: AppChangeList) => boolean,
  readPage: (cursor: string | null) => Promise<AppChangePage | null>,
  onPage: (list: AppChangeList) => void,
): Promise<AppChangeList | null> {
  let list = from;
  while (
    list === null ||
    (list.nextCursor !== null && !(enough(list) && statesAreKnown(list)))
  ) {
    const page = await readPage(list?.nextCursor ?? null);
    if (page === null) return null;
    list = withOlder(list, page);
    onPage(list);
  }
  return list;
}
