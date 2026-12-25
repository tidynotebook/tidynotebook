import type { NoteSort } from '@tidynotebook/sync';

/** The name of the screen that lists every note of a search. */
export const searchTitle = 'Search';

const noteSorts: readonly NoteSort[] = ['match', 'changed', 'name'];

export type PageSearch = { readonly query: string; readonly sort: NoteSort };

/**
 * The address of the search page. The query stays after `#`, so the browser
 * never sends it to the server.
 */
export function searchAddress(
  workspaceId: string,
  { query, sort }: PageSearch,
): string {
  const parts = [
    ...(query === '' ? [] : [`q=${encodeURIComponent(query)}`]),
    ...(sort === 'match' ? [] : [`sort=${sort}`]),
  ];
  const page = `/w/${workspaceId}/search`;
  return parts.length === 0 ? page : `${page}#${parts.join('&')}`;
}

/** Reads one part of a hash. A broken escape stays as it is. */
function partOf(hash: string, name: string): string | null {
  const start = `${name}=`;
  const part = hash
    .replace(/^#/, '')
    .split('&')
    .find((text) => text.startsWith(start));
  if (part === undefined) return null;
  const value = part.slice(start.length);
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Reads the search from the part of an address after `#`. */
export function searchOfHash(hash: string): PageSearch {
  const sort = noteSorts.find((name) => name === partOf(hash, 'sort'));
  return { query: partOf(hash, 'q') ?? '', sort: sort ?? 'match' };
}
