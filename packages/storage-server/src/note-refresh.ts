/**
 * The second read of the notes that a workspace already had.
 *
 * The search row of a note states in `text_rule` the rule by which a server
 * read the note. A row that is missing, that has an earlier rule or that
 * belongs to another version makes the note stale: after a new rule, after a
 * restore of an old backup, or after a save of an older server. The read makes
 * the search row and changes the links of version 0.1.0.
 *
 * The start of a server reads no note. The first use of a workspace starts this
 * work, with the rights of the person who uses it, so no part of the server
 * reads the notes of every account. A member who can only read also starts it,
 * and the text of the notes then stays as it is.
 *
 * Each batch parses its notes with no transaction open and writes their rows in
 * short statements that wait for no save. A row marks its note as done, so a
 * stop loses one batch at most. A lock on the workspace keeps two servers from
 * the same batch, and the second one does not wait for it.
 */
import {
  authorize,
  isOperationalError,
  type Actor,
  type WorkspaceStore,
} from '@tidynotebook/core';
import { MarkdownLimitError } from '@tidynotebook/markdown';
import type pg from 'pg';
import { parseSearchableNote } from './note-parser.ts';
import { noteTerms, type NoteTerms } from './note-terms.ts';
import { changeOldLinks } from './old-links.ts';
import { restoreQueryWorkload, setQueryWorkload } from './pool.ts';
import { mayHoldOldLink, noteTitle, searchTextRule } from './search-text.ts';
import { settleSome } from './search-words.ts';
import {
  DatabaseFailure,
  WorkspaceUnavailableError,
  isDatabaseTimeout,
  isDatabaseUnavailable,
  operational,
} from './workspace-store/errors.ts';
import { batchesOf } from './workspace-store/prepared-notes.ts';
import type { WorkspaceTurns } from './workspace-turns.ts';

export type NoteRefreshLimits = {
  /** The most notes, and the most text, that one batch holds in memory. */
  readonly batchNotes: number;
  readonly batchBytes: number;
  /** The most text of one write, which holds its notes for a short time. */
  readonly writeLength: number;
  /** The most workspaces that wait. The next use of another one starts it. */
  readonly waiting: number;
  /** The time until a use of the workspace looks for stale notes again. */
  readonly againMs: number;
  /**
   * The same time after an error, or after another server had the workspace.
   * It is also the shortest time between two reports.
   */
  readonly retryMs: number;
};

const defaultLimits: NoteRefreshLimits = {
  batchNotes: 25,
  batchBytes: 256 * 1024,
  writeLength: 64 * 1024,
  waiting: 100,
  againMs: 60 * 60_000,
  retryMs: 60_000,
};

/** The most checks whose time a process remembers. */
const rememberedChecks = 10_000;

const firstFile = '00000000-0000-0000-0000-000000000000';

type StaleNote = {
  readonly file_id: string;
  readonly revision_id: string;
  readonly path: string;
  readonly row_rule: number | null;
  readonly markdown: string;
};

/** One row to write. With no body, only the marks of the present row change. */
type SearchRow = Partial<NoteTerms> & {
  readonly file_id: string;
  readonly revision_id: string;
  readonly path: string;
  readonly title: string;
  readonly body: string | null;
  readonly rule: number;
  readonly old_links: boolean;
};

export type NoteRefresh = {
  /**
   * Starts the read of the stale notes, unless a check ran a short time ago.
   * With `found`, a search met a stale note, so the check comes sooner.
   */
  readonly refreshNotes: (
    actor: Actor,
    workspaceId: string,
    found?: boolean,
  ) => Promise<void> | undefined;
};

/**
 * The readable text and the words of a note. A note that the grammar refuses
 * has no text, so a search finds it by its name.
 */
async function textOf({ markdown, path }: StaleNote) {
  try {
    const { body, terms } = await parseSearchableNote(markdown, path, 'worker');
    return { body, ...terms };
  } catch (error) {
    if (error instanceof MarkdownLimitError)
      return { body: '', ...noteTerms(path, '', [], []) };
    throw error;
  }
}

/** One batch: the connection that holds the lock, and a store on it. */
type Work = {
  /** Learns that something failed, and nothing about the note. */
  readonly report: () => void;
  readonly client: pg.PoolClient;
  readonly store: WorkspaceStore;
  readonly actor: Actor;
  readonly workspaceId: string;
};

/**
 * Runs `run` while no other server works on the notes of the workspace, and
 * gives `null` at once when one does.
 */
async function withNotesLock<T>(
  connect: () => Promise<pg.PoolClient>,
  workspaceId: string,
  run: (client: pg.PoolClient) => Promise<T>,
): Promise<T | null> {
  const key: [string] = [`notesapp:notes:${workspaceId}`];
  let client: pg.PoolClient;
  try {
    client = await connect();
  } catch (error) {
    throw operational(error);
  }
  // A session that cannot free its lock closes, which frees it.
  let broken = true;
  try {
    const taken = await client
      .query('select pg_try_advisory_lock(hashtext($1)::bigint) as taken', key)
      .catch((error: unknown) => {
        throw operational(error);
      });
    if (taken.rows[0]?.taken !== true) {
      broken = false;
      return null;
    }
    try {
      return await run(client);
    } finally {
      broken = await client
        .query('select pg_advisory_unlock(hashtext($1)::bigint)', key)
        .then(
          () => false,
          () => true,
        );
    }
  } finally {
    client.release(broken);
  }
}

/** The next stale notes, and whether the actor can change their text. */
function readStale(
  { client, store, actor, workspaceId }: Work,
  after: string,
  limits: NoteRefreshLimits,
) {
  return store.transact(
    actor,
    workspaceId,
    async (tx) => {
      const role = await tx.role();
      if (role === null || !authorize(actor, workspaceId, role, 'read').ok)
        return { notes: [], canWrite: false };
      const { rows } = await client.query(
        `select file_id, revision_id, path, row_rule, markdown
         from public.notesapp_stale_notes($1, $2, $3, $4, $5)
         /* not null: file_id, revision_id, path, markdown */`,
        [
          workspaceId,
          after,
          searchTextRule,
          limits.batchNotes,
          limits.batchBytes,
        ],
      );
      return {
        notes: rows,
        canWrite: authorize(actor, workspaceId, role, 'write').ok,
      };
    },
    { readOnly: true, workload: 'bulkRead' },
  );
}

/** The row of a stale note, or `null` when it needs none from this batch. */
async function rowOf(
  { client, store, actor, workspaceId }: Work,
  note: StaleNote,
  canWrite: boolean,
): Promise<SearchRow | null> {
  const { file_id, revision_id, path, row_rule } = note;
  const complete = row_rule !== null && row_rule >= searchTextRule;
  if (complete && !canWrite) return null;
  const links = mayHoldOldLink(note.markdown)
    ? await changeOldLinks(client, store, actor, workspaceId, note, canWrite)
    : 'none';
  // The save wrote the row of the new version.
  if (links === 'saved') return null;
  const row = {
    file_id,
    revision_id,
    path,
    title: noteTitle(path),
    rule: searchTextRule,
    old_links: links === 'later',
  };
  if (complete) return row.old_links ? null : { ...row, body: null };
  return { ...row, ...(await textOf(note)) };
}

/** One long note can need more time than the limit of a usual statement. */
async function writeRows(
  { client, actor, workspaceId }: Work,
  rows: readonly SearchRow[],
): Promise<void> {
  const previous = await setQueryWorkload(client, 'changeset', false);
  try {
    await client.query(
      `with actor as materialized (
         select set_config('notesapp.account_id', $1, true) as account
       )
       select public.notesapp_fill_search_rows($2, $3)
       from actor where actor.account <> ''`,
      [actor.accountId, workspaceId, JSON.stringify(rows)],
    );
  } finally {
    await restoreQueryWorkload(client, previous, false);
  }
}

/** A note whose row the database refuses does not hold up the notes after it. */
async function writeEach(
  work: Work,
  rows: readonly SearchRow[],
): Promise<void> {
  try {
    await writeRows(work, rows);
  } catch (error) {
    if (isDatabaseUnavailable(error)) throw operational(error);
    if (rows.length === 1) {
      work.report();
      return;
    }
    for (const row of rows) await writeEach(work, [row]);
  }
}

/**
 * Whether the other notes of the workspace cannot work after this error either.
 * A fault of the parser has the same kind as a lost database, but it has no
 * failure of the database as its cause.
 */
function endsWork(error: unknown): boolean {
  if (error instanceof WorkspaceUnavailableError) return true;
  return (
    isDatabaseUnavailable(error) &&
    !(isOperationalError(error) && !(error.cause instanceof DatabaseFailure))
  );
}

/**
 * Moves the new words to the list. The hourly upkeep does what this run leaves,
 * so a failure here does not hold up the notes that wait.
 */
async function settleWords({ client, report }: Work): Promise<void> {
  try {
    await settleSome(client);
  } catch (error) {
    if (!isDatabaseTimeout(error)) report();
  }
}

/** Reads one batch, and gives its last note or `null` at the end. */
async function refreshBatch(
  work: Work,
  after: string,
  limits: NoteRefreshLimits,
): Promise<{ readonly last: string | null }> {
  const { notes, canWrite } = await readStale(work, after, limits);
  const rows: (SearchRow & { readonly size: number })[] = [];
  for (const note of notes) {
    try {
      const row = await rowOf(work, note, canWrite);
      if (row !== null)
        rows.push({
          ...row,
          size: (row.body?.length ?? 0) + (row.terms?.length ?? 0),
        });
    } catch (error) {
      if (endsWork(error)) throw error;
      // A fault with one note leaves that note for the next check.
      work.report();
    }
  }
  for (const part of batchesOf(rows, limits.writeLength))
    await writeEach(work, part);
  if (rows.length > 0) await settleWords(work);
  return { last: notes.at(-1)?.file_id ?? null };
}

/**
 * `storeOn` gives a store whose transactions run on the connection. `report`
 * learns of each failure, but not of more than one in `retryMs`.
 */
export function createNoteRefresh(
  connect: () => Promise<pg.PoolClient>,
  storeOn: (client: pg.PoolClient) => WorkspaceStore,
  turns: WorkspaceTurns,
  reportFault: () => void,
  given: Partial<NoteRefreshLimits> = {},
): NoteRefresh {
  const limits = { ...defaultLimits, ...given };
  const nextChecks = new Map<
    string,
    { readonly use: number; readonly found: number }
  >();
  let nextReport = 0;
  const report = () => {
    const now = performance.now();
    if (now < nextReport) return;
    nextReport = now + limits.retryMs;
    reportFault();
  };
  return {
    refreshNotes(actor, workspaceId, found = false) {
      const granted = actor.grants.flatMap((grant) =>
        grant.workspaceId === workspaceId ? grant.actions : [],
      );
      if (!granted.includes('read')) return undefined;
      // A member who can write also changes links, so a check of a member who
      // can only read does not take the place of the other one.
      const kind = granted.includes('write') ? 'notes' : 'notes-read';
      const check = `${kind}:${workspaceId}`;
      const next = nextChecks.get(check);
      if (
        next !== undefined &&
        (found ? next.found : next.use) > performance.now()
      )
        return undefined;
      const checkIn = (ms: number) => {
        if (nextChecks.size >= rememberedChecks) nextChecks.clear();
        const now = performance.now();
        nextChecks.set(check, {
          use: now + ms,
          found: now + Math.min(ms, limits.retryMs),
        });
      };
      const ended = turns.join(kind, workspaceId, limits.waiting, () => {
        let after = firstFile;
        return async () => {
          try {
            const batch = await withNotesLock(connect, workspaceId, (client) =>
              refreshBatch(
                { client, store: storeOn(client), actor, workspaceId, report },
                after,
                limits,
              ),
            );
            if (batch === null) checkIn(limits.retryMs);
            after = batch?.last ?? after;
            return typeof batch?.last === 'string';
          } catch (error) {
            // A lost access is no failure, and a retry does not bring it back.
            if (!(error instanceof WorkspaceUnavailableError)) {
              checkIn(limits.retryMs);
              report();
            }
            throw error;
          }
        };
      });
      if (ended !== undefined) checkIn(limits.againMs);
      return ended;
    },
  };
}
