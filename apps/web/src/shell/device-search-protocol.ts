import type { SearchHit } from '@notesapp/core';
import type { LocalSearchFile } from '@notesapp/sync';

/** A change to the notes that the worker holds. */
export type DeviceSearchSync = {
  readonly type: 'sync';
  /** True when the worker drops every note it holds first. */
  readonly reset: boolean;
  readonly upserts: readonly LocalSearchFile[];
  readonly removes: readonly string[];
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
 * The notes that changed between two reads of the device: a new or changed
 * note goes again, and a note that went is removed. A draft keeps the
 * revision it leads from, so its text decides too.
 */
export function searchFileChanges(
  before: ReadonlyMap<string, LocalSearchFile>,
  after: ReadonlyMap<string, LocalSearchFile>,
): {
  readonly upserts: readonly LocalSearchFile[];
  readonly removes: readonly string[];
} {
  const upserts: LocalSearchFile[] = [];
  for (const [fileId, file] of after) {
    const old = before.get(fileId);
    if (
      old === undefined ||
      old.revisionId !== file.revisionId ||
      old.path !== file.path ||
      old.text !== file.text
    )
      upserts.push(file);
  }
  const removes = [...before.keys()].filter((fileId) => !after.has(fileId));
  return { upserts, removes };
}
