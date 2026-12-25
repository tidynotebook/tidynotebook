/**
 * The first read of the tags of the notes that a workspace already had.
 *
 * A save writes the tags of its note. Notes of before the tags, and notes that
 * a server of an earlier release saved, have none, and the start of a server
 * reads no note for them. The first read of the tags of a workspace starts
 * this fill. It works with the rights of the person who asked, so no part of
 * the server reads the notes of every account.
 *
 * One process works on one batch at a time, and the workspaces that wait take
 * turns. Each batch reads some notes, parses them with no transaction open, and
 * writes their tags in one short statement. A stop loses one batch at most, and
 * the next read goes on.
 */
import { setTimeout as pause } from 'node:timers/promises';
import type pg from 'pg';
import {
  isOperationalError,
  permitRead,
  type Actor,
  type TagFill,
  type WorkspaceStore,
} from '@tidynotebook/core';
import { MarkdownLimitError, type Tag } from '@tidynotebook/markdown';
import { readNoteTags } from './note-parser.ts';
import { tagRow, type TagRow } from './note-tags.ts';
import { WorkspaceUnavailableError } from './workspace-store/errors.ts';

export type TagFillLimits = {
  /** The most notes, and the most text, that one batch holds in memory. */
  readonly batchNotes: number;
  readonly batchBytes: number;
  /** The rest between two batches, for the other work of the server. */
  readonly restMs: number;
  /** The most workspaces that wait. A read after them starts no fill. */
  readonly waiting: number;
  /** The longest time that a read waits for its fill. */
  readonly answerMs: number;
};

const defaultLimits: TagFillLimits = {
  batchNotes: 50,
  batchBytes: 1024 * 1024,
  restMs: 10,
  waiting: 100,
  answerMs: 1000,
};

/** The fill of one workspace, and the last note that it read. */
type Fill = {
  readonly actor: Actor;
  readonly after: string;
  readonly ended: PromiseWithResolvers<void>;
};

const firstFile = '00000000-0000-0000-0000-000000000000';

/** The tags of a note. A note that the grammar refuses has none. */
async function tagsOf(markdown: string): Promise<readonly Tag[]> {
  try {
    return await readNoteTags(markdown);
  } catch (error) {
    if (error instanceof MarkdownLimitError) return [];
    throw error;
  }
}

/** A failure after which the notes wait for the next read of the tags. */
function endsFill(error: unknown): boolean {
  return (
    isOperationalError(error) || error instanceof WorkspaceUnavailableError
  );
}

export function createTagFill(
  store: Pick<WorkspaceStore, 'transact'>,
  write: <T>(run: (client: pg.PoolClient) => Promise<T>) => Promise<T>,
  given: Partial<TagFillLimits> = {},
): TagFill & { readonly stop: () => Promise<void> } {
  const limits = { ...defaultLimits, ...given };
  const fills = new Map<string, Fill>();
  let working = Promise.resolve();
  let stopped = false;

  /** Fills one batch, and gives its last note or `null` at the end. */
  const fillBatch = async (
    actor: Actor,
    workspaceId: string,
    after: string,
  ): Promise<string | null> => {
    const notes = await store.transact(
      actor,
      workspaceId,
      async (tx) =>
        (await permitRead(tx, actor, workspaceId)).ok
          ? tx.unreadNotes(after, limits.batchNotes, limits.batchBytes)
          : [],
      { readOnly: true },
    );
    const end = notes.at(-1);
    if (end === undefined) return null;
    const rows: TagRow[] = [];
    for (const { fileId, revisionId, text } of notes)
      rows.push(tagRow(fileId, revisionId, await tagsOf(text)));
    // The identity ends with the statement, as with a transaction. One
    // statement keeps the rows of the notes locked for the shortest time.
    await write((client) =>
      client.query(
        `with actor as materialized (
           select set_config('notesapp.account_id', $1, true) as account
         )
         select public.notesapp_fill_note_tags($2, $3)
         from actor where actor.account <> ''`,
        [actor.accountId, workspaceId, JSON.stringify(rows)],
      ),
    );
    return end.fileId;
  };

  /** Gives each workspace one batch in turn, so a large one holds up no other. */
  const work = async (): Promise<void> => {
    for (;;) {
      const next = fills.entries().next();
      if (next.done === true) return;
      const [workspaceId, fill] = next.value;
      let after: string | null = null;
      try {
        if (!stopped)
          after = await fillBatch(fill.actor, workspaceId, fill.after);
      } catch (error) {
        if (!endsFill(error)) fill.ended.reject(error);
      }
      fills.delete(workspaceId);
      if (after === null) {
        fill.ended.resolve();
        continue;
      }
      fills.set(workspaceId, { ...fill, after });
      await pause(limits.restMs);
    }
  };

  return {
    async fillTags(actor, workspaceId) {
      let fill = fills.get(workspaceId);
      if (fill === undefined) {
        if (stopped || fills.size >= limits.waiting) return;
        fill = { actor, after: firstFile, ended: Promise.withResolvers() };
        // A failure after the answer has no reader.
        fill.ended.promise.catch(() => undefined);
        const idle = fills.size === 0;
        fills.set(workspaceId, fill);
        if (idle) working = work();
      }
      const answer = new AbortController();
      try {
        await Promise.race([
          fill.ended.promise,
          pause(limits.answerMs, undefined, { signal: answer.signal }),
        ]);
      } finally {
        answer.abort();
      }
    },
    async stop() {
      stopped = true;
      await working;
    },
  };
}
