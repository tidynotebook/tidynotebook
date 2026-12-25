import type { NoteSignals, SearchHit } from '@tidynotebook/core';
import type {
  LocalChange,
  LocalSearchFile,
  NoteList,
  NoteSort,
  NoteUse,
  RelatedNote,
  TagNotes,
} from '@tidynotebook/sync';

/** A change to the notes that the worker holds. */
export type DeviceSearchSync = {
  readonly type: 'sync';
  /** True when the notes replace every note that the worker holds. */
  readonly reset: boolean;
  readonly upserts: readonly LocalSearchFile[];
  /** Notes that are no longer searchable, such as a deleted note. */
  readonly removes: readonly string[];
};

/** One query over the notes that the worker holds. */
export type DeviceSearchQuery = {
  readonly type: 'query';
  readonly id: number;
  readonly query: string;
};

/** What the device knows of the use of each note. */
export type DeviceSearchUse = {
  readonly type: 'use';
  readonly signals: readonly (readonly [string, NoteSignals])[];
  /** The time zone of the account, or `null` for the zone of the device. */
  readonly zone: string | null;
};

/** Asks for the tags of the notes that the worker holds. */
export type DeviceTagsQuery = { readonly type: 'tags'; readonly id: number };

/** Asks for the first notes of all that match, with each place. */
export type DeviceListQuery = {
  readonly type: 'list';
  readonly id: number;
  readonly query: string;
  readonly sort: NoteSort;
  readonly limit: number;
};

/** Asks for the notes that are about the same things as one note. */
export type DeviceRelatedQuery = {
  readonly type: 'related';
  readonly id: number;
  readonly fileId: string;
  readonly limit: number;
};

export type DeviceSearchMessage =
  | DeviceSearchSync
  | DeviceSearchQuery
  | DeviceSearchUse
  | DeviceTagsQuery
  | DeviceListQuery
  | DeviceRelatedQuery;

export type DeviceSearchReply = {
  readonly type: 'hits';
  readonly id: number;
  readonly hits: readonly SearchHit[];
  /** False when the warm up had not parsed every note, so a hit can lack. */
  readonly complete: boolean;
};

export type DeviceTagsReply = {
  readonly type: 'tags';
  readonly id: number;
  readonly tags: readonly TagNotes[];
  /** False when the warm up had not parsed every note, so a tag can lack. */
  readonly complete: boolean;
};

export type DeviceListReply = NoteList & {
  readonly type: 'list';
  readonly id: number;
  /** False when the warm up had not parsed every note, so a note can lack. */
  readonly complete: boolean;
};

export type DeviceRelatedReply = {
  readonly type: 'related';
  readonly id: number;
  readonly notes: readonly RelatedNote[];
  /** False when the warm up had not parsed every note, so a note can lack. */
  readonly complete: boolean;
};

/** One query that the worker could not answer. It keeps its notes. */
export type DeviceSearchFailed = {
  readonly type: 'failed';
  readonly id: number;
};

/**
 * The worker parsed every note after it answered a query before the end of
 * its warm up, so a query again finds the notes that the answer skipped.
 */
export type DeviceSearchWarmed = { readonly type: 'warmed' };

export type DeviceSearchOutput =
  | DeviceSearchReply
  | DeviceTagsReply
  | DeviceListReply
  | DeviceRelatedReply
  | DeviceSearchFailed
  | DeviceSearchWarmed;

/** A question about the notes that the worker holds, apart from a query. */
export type DeviceQuestion =
  DeviceTagsQuery | DeviceListQuery | DeviceRelatedQuery;

/** The answers to a {@link DeviceQuestion}. */
export type DeviceQuestionReply =
  DeviceTagsReply | DeviceListReply | DeviceRelatedReply;

/** Whether a filter such as `after:today` can answer otherwise after a change. */
export function datesDiffer(before: NoteUse, after: NoteUse): boolean {
  if (before.zone !== after.zone) return true;
  if (before.signals.size !== after.signals.size) return true;
  for (const [fileId, { changedAt }] of after.signals)
    if (before.signals.get(fileId)?.changedAt !== changedAt) return true;
  return false;
}

/**
 * What one committed change of the device makes stale in the worker.
 *
 * A change of one note, its draft, its editor work, its save or its
 * accepted file, makes that note stale, and a read of that note brings it.
 * A change with no note, or a reset, makes every note stale. A task, a
 * review, a conflict or a cursor changes no text, and neither does a queue
 * change with no note, which is the queue of task answers.
 */
export function staleness(
  change: Pick<LocalChange, 'kind' | 'fileId'>,
): 'none' | 'note' | 'all' {
  if (change.kind === 'reset') return 'all';
  if (
    change.kind !== 'draft' &&
    change.kind !== 'document' &&
    change.kind !== 'queue' &&
    change.kind !== 'file' &&
    change.kind !== 'purge'
  )
    return 'none';
  if (change.fileId !== null) return 'note';
  return change.kind === 'queue' ? 'none' : 'all';
}
