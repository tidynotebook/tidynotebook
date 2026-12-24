/**
 * The first read of the tags of the notes that a workspace already had.
 *
 * A save writes the tags of its note. Notes of before the tags, and notes that
 * a server of an earlier release saved, have none, and the start of a server
 * reads no note for them. The first read of the tags of a workspace starts
 * this fill. It works with the rights of the person who asked, so no part of
 * the server reads the notes of every account.
 *
 * One process fills one workspace at a time. Each batch reads some notes,
 * parses them with no transaction open, and writes their tags in one short
 * statement. A stop loses one batch at most, and the next read goes on.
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
import { tagRows } from './note-tags.ts';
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
  const fills = new Map<string, Promise<void>>();
  let last = Promise.resolve();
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
    const rows: { readonly fileId: string; readonly tag: Tag }[] = [];
    for (const { fileId, text } of notes) {
      for (const tag of tagRows(await tagsOf(text))) rows.push({ fileId, tag });
    }
    // The identity ends with the statement, as with a transaction. One
    // statement keeps the rows of the notes locked for the shortest time.
    await write((client) =>
      client.query(
        `with actor as materialized (
           select set_config('notesapp.account_id', $1, true) as account
         )
         select public.notesapp_fill_note_tags($2, $3, $4, $5, $6, $7)
         from actor where actor.account <> ''`,
        [
          actor.accountId,
          workspaceId,
          notes.map(({ fileId }) => fileId),
          notes.map(({ revisionId }) => revisionId),
          rows.map(({ fileId }) => fileId),
          rows.map(({ tag }) => tag.key),
          rows.map(({ tag }) => tag.name),
        ],
      ),
    );
    return end.fileId;
  };

  const fill = async (actor: Actor, workspaceId: string): Promise<void> => {
    let after: string | null = firstFile;
    try {
      while (!stopped && after !== null) {
        after = await fillBatch(actor, workspaceId, after);
        if (after !== null) await pause(limits.restMs);
      }
    } catch (error) {
      if (!endsFill(error)) throw error;
    }
  };

  return {
    async fillTags(actor, workspaceId) {
      let running = fills.get(workspaceId);
      if (running === undefined) {
        if (stopped || fills.size >= limits.waiting) return;
        running = last
          .then(() => fill(actor, workspaceId))
          .finally(() => fills.delete(workspaceId));
        fills.set(workspaceId, running);
        last = running.catch(() => undefined);
      }
      const answer = new AbortController();
      try {
        await Promise.race([
          running,
          pause(limits.answerMs, undefined, { signal: answer.signal }),
        ]);
      } finally {
        answer.abort();
      }
    },
    async stop() {
      stopped = true;
      await last;
    },
  };
}
