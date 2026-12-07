import type { SearchHit } from '@notesapp/core';
import type { LocalChange, LocalSearchFile } from '@notesapp/sync';

/** A change to the notes that the worker holds. */
export type DeviceSearchSync = {
  readonly type: 'sync';
  /** True when the notes replace every note that the worker holds. */
  readonly reset: boolean;
  readonly upserts: readonly LocalSearchFile[];
};

/** One query over the notes that the worker holds. */
export type DeviceSearchQuery = {
  readonly type: 'query';
  readonly id: number;
  readonly query: string;
};

export type DeviceSearchMessage = DeviceSearchSync | DeviceSearchQuery;

export type DeviceSearchReply = {
  readonly id: number;
  readonly hits: readonly SearchHit[];
};

/**
 * What one committed change of the device makes stale in the worker.
 *
 * A draft or the work of an editor changes the text of one note, which the
 * drafts alone hold, so a read of the drafts brings it. A file, a purge or a
 * reset changes the accepted notes, which only a read of every note brings.
 * A task, a review or a cursor changes no text.
 */
export function staleness(
  kind: LocalChange['kind'],
): 'none' | 'drafts' | 'all' {
  if (kind === 'draft' || kind === 'document' || kind === 'queue')
    return 'drafts';
  if (kind === 'file' || kind === 'purge' || kind === 'reset') return 'all';
  return 'none';
}
