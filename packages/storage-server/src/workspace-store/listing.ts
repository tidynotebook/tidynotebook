/**
 * The keyset paging of a file listing, shared by the live listing and the
 * trash listing.
 *
 * The two listings read the same `files` table with the same order and the
 * same cursor shape, so the cursor decode, the keyset bound, the order, and
 * the next-page cursor live here once.
 */
import { asc, sql, type SQL } from 'drizzle-orm';
import {
  OperationalError,
  decodeFileCursor,
  encodeFileCursor,
  type FileCursor,
  type FileSort,
} from '@tidynotebook/core';
import { files } from '../schema.ts';

export function listingFolder(folder: string | undefined): SQL | undefined {
  if (folder === undefined) return undefined;
  return folder === ''
    ? sql`strpos(${files.path}, '/') = 0`
    : sql`starts_with(${files.path}, ${folder + '/'})`;
}

/**
 * The position that a file listing continues from, or `null` for its front.
 *
 * A cursor that this server did not issue for this sort is a defect of the
 * caller: the transport validates the parameter before the use case runs, so
 * a value that reaches storage and does not parse is reported as such rather
 * than answered with the wrong rows.
 */
export function listingCursor(page: {
  readonly cursor: string | null;
  readonly sort: FileSort;
}): FileCursor | null {
  if (page.cursor === null) return null;
  const cursor = decodeFileCursor(page.cursor, page.sort);
  if (cursor === null) {
    throw new OperationalError(
      'unexpected',
      'Tidy Notebook: the page cursor does not belong to this listing; the transport must validate it.',
    );
  }
  return cursor;
}

/**
 * The rows of a listing that come after its cursor.
 *
 * The comparison is a keyset one on the whole order, sort key first and file
 * identifier second, so a page boundary that falls between two rows with the
 * same key neither repeats a row nor skips one.
 */
export function listingBound(cursor: FileCursor | null): SQL | undefined {
  if (cursor === null) return undefined;
  // One comparison of the pair, because an index can start at its position. An
  // `or` of the two columns reads every row before the page.
  if (cursor.sort === 'path')
    return sql`(${files.path}, ${files.id}) > (${cursor.key}, ${cursor.fileId}::uuid)`;
  // The bound is compared as a timestamp, not as a JavaScript instant: the
  // column keeps microseconds, and a value rounded to milliseconds would
  // match no row and would drop the whole rest of the listing.
  return sql`(${files.updatedAt}, ${files.id}) < (${cursor.key}::timestamptz, ${cursor.fileId}::uuid)`;
}

/**
 * The order of a file listing: newest change first, or path ascending.
 *
 * `files_recent_idx` holds its columns with nulls last. PostgreSQL uses it only
 * for the same order, also when a column has no nulls.
 */
export function listingOrder(sort: FileSort): readonly SQL[] {
  return sort === 'path'
    ? [asc(files.path), asc(files.id)]
    : [
        sql`${files.updatedAt} desc nulls last`,
        sql`${files.id} desc nulls last`,
      ];
}

/**
 * The exact acceptance instant of a row, in ISO 8601 with microseconds.
 *
 * The driver parses a timestamp into a JavaScript date, which holds only
 * milliseconds. A cursor built from that value would name an instant that no
 * row carries, so the key is read from the database as text instead.
 */
export const listingInstant = sql<string>`to_char(${files.updatedAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

/** The cursor that continues a listing after its last returned row. */
export function nextListingCursor(
  sort: FileSort,
  last:
    | {
        readonly id: string;
        readonly path: string;
        readonly updatedKey: string;
      }
    | undefined,
): string | null {
  if (last === undefined) return null;
  return encodeFileCursor({
    sort,
    key: sort === 'path' ? last.path : last.updatedKey,
    fileId: last.id,
  });
}
