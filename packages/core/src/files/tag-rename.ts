/**
 * The rename of a tag in all live notes of a workspace, and its undo.
 *
 * A rename is a stored list of notes. Each request for a step changes some of
 * them, one note in one transaction: the save of the note and the mark in the
 * list commit together. So a rename can stop between two notes at any time, a
 * repeated request changes no note twice, and the saves of other people wait
 * for one note at most. The other devices hear of a step one time, at its end.
 *
 * The change of a note is an edit of its shared document at the places of the
 * tag, so work that arrives at the same time or later merges with it. The list
 * keeps the document work that puts the old names back. The undo applies this
 * work, so each later edit of the note stays. A note where the work would not
 * give exactly the old names back stays as it is.
 */
import { actsAsApp, authorize, type Actor } from '../identity/actor.ts';
import { generateUUID } from '../identity/uuid.ts';
import { acceptWithDocuments } from './documents.ts';
import {
  fail,
  isNoteRefusal,
  ok,
  type AcceptedInput,
  type DomainErrorCode,
  type Result,
} from './model.ts';
import {
  documentRefusals,
  type DocumentRangeEdit,
  type TransactOptions,
  type WorkspaceStore,
  type WorkspaceTransaction,
} from './ports.ts';
import { permitRead, stableRead } from './permit.ts';
import { readOnlyFor } from './read-only.ts';
import {
  planRename,
  planUndo,
  renameProblem,
  stays,
  type LiveNote,
  type NotePlan,
} from './tag-rename-note.ts';
import type { TagFill } from './tags.ts';

/** `renaming` and `undoing` have notes left. Only these two are open. */
export type TagRenameState = 'renaming' | 'renamed' | 'undoing' | 'undone';

/**
 * - `waiting`: the rename did not read the note yet.
 * - `same`: the note does not have the tag.
 * - `renamed`, then `undone`, or `left` when the undo kept the note.
 * - `kept`: the rename did not change the note.
 */
export type TagRenameNoteState =
  'waiting' | 'same' | 'renamed' | 'kept' | 'undone' | 'left';

/**
 * Why a note, or a part of it, stays as it is:
 *
 * - `too-long`: a tag below the renamed one would get too long;
 * - `unclear`: the new text would not read as the new tag;
 * - `front-matter`: the property names the tag in a form that is not read, or
 *   one of the two names has one character there;
 * - `too-many`: the note has more places than one save can change;
 * - `in-trash`: the note is in Trash;
 * - `changed`: the saved undo does not fit the note any more, because the note
 *   changed after the rename, by a person or by another rename;
 * - `busy`: other saves of the note came first each time;
 * - `read-only`: an app did the step, and apps can only read this folder;
 * - `refused`: the workspace does not accept the new text.
 */
export type TagRenameReason =
  | 'too-long'
  | 'unclear'
  | 'front-matter'
  | 'too-many'
  | 'in-trash'
  | 'changed'
  | 'busy'
  | 'read-only'
  | 'refused';

export type TagRename = {
  readonly renameId: string;
  /** The names without `#`. */
  readonly from: string;
  readonly to: string;
  readonly state: TagRenameState;
  readonly startedAt: string;
  /** The rename can be undone before this instant. */
  readonly undoUntil: string;
  /** Each note counts in one of these numbers. */
  readonly waiting: number;
  readonly renamed: number;
  readonly kept: number;
  readonly undone: number;
  readonly notUndone: number;
};

/** A note that a rename or an undo did not change in all its places. */
export type TagRenameException = {
  readonly fileId: string;
  readonly path: string;
  readonly state: 'renamed' | 'kept' | 'left';
  readonly reason: TagRenameReason;
};

export type RenamedNote = {
  readonly fileId: string;
  readonly undoWork: Uint8Array | null;
  readonly undoEpoch: number | null;
  /** The places that the rename changed in the note. */
  readonly places: number | null;
};

/** What the list keeps of one note after its step. */
export type TagRenameNoteChange = {
  readonly state: TagRenameNoteState;
  readonly reason: TagRenameReason | null;
  readonly undoWork?: Uint8Array | null;
  readonly undoEpoch?: number | null;
  readonly places?: number | null;
};

/** What an earlier rename, which can still be undone, keeps of one note. */
export type EarlierNote = Pick<TagRename, 'renameId' | 'from' | 'to'> &
  Omit<RenamedNote, 'fileId'> & {
    /** The newer renames whose undo comes before its own undo. */
    readonly waitsFor: readonly string[];
  };

export type EarlierUndo = {
  readonly renameId: string;
  readonly undoWork: Uint8Array;
};

export type TagName = { readonly name: string; readonly key: string };

export type TagRenameRefusal = Extract<
  DomainErrorCode,
  | 'mutation_reused'
  | 'tag_rename_open'
  | 'tag_rename_limit'
  | 'tag_rename_newer'
  | 'quota'
  | 'managed_quota'
>;

/** The rows of the renames. A rename whose time is over is not there. */
export type TagRenameRepository = {
  /** Writes a rename with the list of its notes, or says why it cannot. */
  start(
    renameId: string,
    from: TagName,
    to: TagName,
  ): Promise<TagRenameRefusal | null>;
  /** The bytes that a rename of this tag and its undo store. */
  room(
    key: string,
  ): Promise<{ readonly bytes: number; readonly enough: boolean }>;
  /** The newest renames, or the one with this identifier. */
  list(renameId?: string): Promise<readonly TagRename[]>;
  /** The notes that a rename of this tag reads, after a file identifier. */
  candidates(
    key: string,
    after: string | null,
    limit: number,
  ): Promise<{ readonly fileIds: readonly string[]; readonly left: number }>;
  /** Some notes of one state, in the order of their identifiers. */
  notes(
    renameId: string,
    state: TagRenameNoteState,
    limit: number,
  ): Promise<readonly RenamedNote[]>;
  /** Whether another rename can still be undone. */
  hasEarlier(renameId: string): Promise<boolean>;
  /** What the other renames keep of one note, the newest first. */
  earlierNotes(
    renameId: string,
    fileId: string,
  ): Promise<readonly EarlierNote[]>;
  setUndoWork(fileId: string, undo: EarlierUndo): Promise<void>;
  /** All notes of one state. */
  fileIds(
    renameId: string,
    state: TagRenameNoteState,
  ): Promise<readonly string[]>;
  exceptions(
    renameId: string,
    after: string | null,
    limit: number,
  ): Promise<readonly TagRenameException[]>;
  /**
   * Writes the new state of a rename, and moves the end of its undo when that
   * is less than `days` away. Or says why the rename cannot take the state.
   */
  move(
    renameId: string,
    state: TagRenameState,
    days: number,
  ): Promise<TagRenameRefusal | null>;
  /** Takes or keeps the turn of a rename for one step, or gives `false`. */
  hold(renameId: string, stepId: string, seconds: number): Promise<boolean>;
  release(renameId: string, stepId: string): Promise<void>;
  /** Locks one note, and tells whether both states are still these. */
  claim(
    renameId: string,
    fileId: string,
    state: TagRenameState,
    note: TagRenameNoteState,
  ): Promise<boolean>;
  setNote(
    renameId: string,
    fileId: string,
    change: TagRenameNoteChange,
  ): Promise<void>;
};

/** What a rename of a tag gives for the text of one note. */
export type TagTextRename = {
  readonly text: string;
  readonly edits: readonly DocumentRangeEdit[];
  readonly problem: 'too-long' | 'unclear' | 'front-matter' | null;
  readonly unread: readonly unknown[];
};

export type TagTextRenamer = {
  /** The names have no `#`. */
  readonly renameTag: (
    text: string,
    from: string,
    to: string,
  ) => Promise<TagTextRename>;
};

export type TagRenameStore = WorkspaceStore & Partial<TagFill> & TagTextRenamer;

/** The days in which a rename can be undone, from its last step. */
export const tagRenameUndoDays = 7;
/** An undo that started has this time at least for its other steps. */
const undoStepDays = 1;
const maxRenameNotesPerStep = 50;
export const maxRenameExceptionPageSize = 100;
/** One request then answers long before a client stops waiting. */
const stepMs = 2000;
/**
 * A step that ends without a word, as in a crash, gives its turn back then.
 * Each note starts this time again, and a very long note with many earlier
 * renames can take half of it.
 */
const stepTurnSeconds = 60;
/** The wait of a request that finds another step at work. */
const otherStepMs = 1000;
/** The first page of a preview is short, because a person waits for it. */
const firstPageMs = 300;
/**
 * The rest after each note, as a part of the time that the note took. A busy
 * server takes longer for a note and then gets a longer rest for other saves.
 */
const restPerWork = 1;
const attempts = 3;
const mostExamples = 3;
const notesPerPreview = 100;
/** The documents that a preview holds in memory at the same time. */
const documentsAtOnce = 10;

const writing = { workload: 'changeset' } as const satisfies TransactOptions;

async function permitWrite(
  tx: Pick<WorkspaceTransaction, 'role'>,
  actor: Actor,
  workspaceId: string,
): Promise<Result<void>> {
  const role = await tx.role();
  if (role === null) return fail('forbidden');
  return authorize(actor, workspaceId, role, 'write');
}

/** The notes among these that are live now, with their documents. */
function readNotes(
  store: WorkspaceStore,
  actor: Actor,
  workspaceId: string,
  fileIds: readonly string[],
): Promise<Result<ReadonlyMap<string, LiveNote>>> {
  return store.transact<Result<ReadonlyMap<string, LiveNote>>>(
    actor,
    workspaceId,
    async (tx) => {
      const permitted = await permitRead(tx, actor, workspaceId);
      if (!permitted.ok) return permitted;
      const heads = await tx.headStates(fileIds);
      const documents = await tx.documents(fileIds);
      const notes = new Map<string, LiveNote>();
      for (const fileId of fileIds) {
        const head = heads.get(fileId);
        const document = documents.get(fileId);
        if (head?.deleted === false && document !== undefined)
          notes.set(fileId, { head, document });
      }
      return ok(notes);
    },
    stableRead,
  );
}

/** Whether a refused save tells about this note, and not the workspace. */
function refusesNote(code: DomainErrorCode): boolean {
  return (
    isNoteRefusal(code) ||
    code === 'invalid_content' ||
    documentRefusals.includes(code)
  );
}

/**
 * One kind of step: the state of its rename, of the notes that it takes, and
 * of the notes that it cannot change.
 */
const steps = {
  rename: {
    state: 'renaming',
    takes: 'waiting',
    keeps: 'kept',
    ended: 'renamed',
    days: tagRenameUndoDays,
  },
  undo: {
    state: 'undoing',
    takes: 'renamed',
    keeps: 'left',
    ended: 'undone',
    days: undoStepDays,
  },
} as const;

export type TagRenameAction = keyof typeof steps;

type Step = {
  readonly store: TagRenameStore;
  readonly actor: Actor;
  readonly workspaceId: string;
  readonly rename: TagRename;
  readonly stepId: string;
  readonly action: TagRenameAction;
  readonly hasEarlier: boolean;
};

/** The transaction whose saves belong to a rename or to its undo. */
const savingFor = (
  tx: WorkspaceTransaction,
  tagRename: NonNullable<AcceptedInput['tagRename']>,
): WorkspaceTransaction => ({
  ...tx,
  accept: (actor, input, digest, superseded) =>
    tx.accept(actor, { ...input, tagRename }, digest, superseded),
});

/** Saves one note and its mark, or gives `false` when the note moved on. */
async function settleNote(
  { store, actor, workspaceId, rename, stepId, action }: Step,
  fileId: string,
  live: LiveNote | null,
  { change, save, earlier = [] }: NotePlan,
): Promise<Result<boolean>> {
  const { renameId, from, to } = rename;
  const { state, takes, keeps } = steps[action];
  return store.transact<Result<boolean>>(
    actor,
    workspaceId,
    async (tx) => {
      const permitted = await permitWrite(tx, actor, workspaceId);
      if (!permitted.ok) return permitted;
      const renames = tx.tagRenames();
      if (!(await renames.claim(renameId, fileId, state, takes)))
        return ok(true);
      await renames.hold(renameId, stepId, stepTurnSeconds);
      if (save === null || live === null) {
        await renames.setNote(renameId, fileId, change);
        return ok(true);
      }
      const head = (await tx.headStates([fileId])).get(fileId);
      if (head === undefined || head.revisionId !== live.head.revisionId)
        return ok(false);
      const mutationId = generateUUID();
      const accepted = await acceptWithDocuments(
        store.documents,
        savingFor(tx, { renameId, action }),
        actor,
        {
          workspaceId,
          mutationId,
          deviceId: renameId,
          expectedHeads: { [fileId]: head.revisionId },
          revisions: [
            {
              id: generateUUID(),
              fileId,
              parents: [head.revisionId],
              path: head.path,
              deleted: false,
              content: {
                kind: 'markdown',
                document: {
                  work: { kind: 'update', update: save },
                  epoch: live.document.epoch,
                  observed: null,
                },
              },
              clientTime: new Date().toISOString(),
              message:
                action === 'rename'
                  ? `Renamed #${from} to #${to}`
                  : `Undid the rename of #${from} to #${to}`,
              restoredFrom: null,
            },
          ],
        },
        `tag-rename:${renameId}:${fileId}:${action}`,
      );
      if (!accepted.ok) {
        if (accepted.error.code === 'epoch_mismatch') return ok(false);
        // A person can still undo the note, so the undo of an app stops here.
        const readOnly =
          action === 'rename' && accepted.error.code === 'read_only_folder';
        if (!readOnly && !refusesNote(accepted.error.code)) return accepted;
        await renames.setNote(renameId, fileId, {
          state: keeps,
          reason: readOnly ? 'read-only' : 'refused',
        });
        return ok(true);
      }
      await renames.setNote(renameId, fileId, change);
      for (const undo of earlier) await renames.setUndoWork(fileId, undo);
      return ok(true);
    },
    { ...writing, hint: 'held' },
  );
}

/** Reads, changes and saves one note, again when another save came first. */
async function stepNote(step: Step, note: RenamedNote): Promise<Result<void>> {
  const { store, actor, workspaceId, rename, action } = step;
  const { from, to } = rename;
  const { fileId } = note;
  const { keeps } = steps[action];
  const chain =
    action === 'rename' && step.hasEarlier
      ? await store.transact(
          actor,
          workspaceId,
          (tx) => tx.tagRenames().earlierNotes(rename.renameId, fileId),
          stableRead,
        )
      : [];
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const read = await readNotes(store, actor, workspaceId, [fileId]);
    if (!read.ok) return read;
    const live = read.value.get(fileId) ?? null;
    const plan =
      live === null
        ? stays(keeps, 'in-trash')
        : action === 'rename'
          ? await planRename(store, live, rename, chain)
          : await planUndo(store, live, { ...note, from, to });
    const settled = await settleNote(step, fileId, live, plan);
    if (!settled.ok) return settled;
    if (settled.value) return ok(undefined);
  }
  const busy = await settleNote(step, fileId, null, stays(keeps, 'busy'));
  return busy.ok ? ok(undefined) : busy;
}

/** The stored rename, or `not_found` after its time. */
async function readRename(
  renames: TagRenameRepository,
  renameId: string,
): Promise<Result<TagRename>> {
  const [rename] = await renames.list(renameId);
  return rename === undefined ? fail('not_found') : ok(rename);
}

/** Whether a step of this kind has nothing to do in this state. */
const isLate = (state: TagRenameState, action: TagRenameAction): boolean =>
  action === 'rename' ? state !== 'renaming' : state === 'undone';

/**
 * Refuses an app when it cannot change one of these notes, so it changes none
 * of them. A person and the server read nothing here.
 */
async function permitNotes(
  tx: WorkspaceTransaction,
  actor: Actor,
  fileIds: () => Promise<readonly string[]>,
): Promise<Result<void>> {
  if (!actsAsApp(actor)) return ok(undefined);
  const marks = await tx.readOnlyFolders();
  if (marks.length === 0) return ok(undefined);
  const heads = await tx.headStates(await fileIds());
  const refused = readOnlyFor(
    actor,
    marks,
    [...heads].map(([fileId, { path }]) => ({ fileId, paths: [path] })),
  );
  return refused.length === 0
    ? ok(undefined)
    : fail('read_only_folder', refused);
}

/** The notes that a rename of this tag reads. */
async function allCandidates(
  renames: TagRenameRepository,
  key: string,
): Promise<readonly string[]> {
  const found: string[] = [];
  for (;;) {
    const page = await renames.candidates(
      key,
      found.at(-1) ?? null,
      notesPerPreview,
    );
    found.push(...page.fileIds);
    if (page.left <= page.fileIds.length) return found;
  }
}

type NextNotes = {
  readonly rename: TagRename;
  readonly notes: readonly RenamedNote[];
  /** Another step works, so this one does nothing. */
  readonly busy: boolean;
  readonly hasEarlier: boolean;
};

/**
 * Opens or closes one step. It starts an undo at its first step, ends a rename
 * or an undo that has no notes left, and gives the rename with its next notes.
 * One step works at a time, so a client that sends many at once does not take
 * the turns of other saves.
 */
function nextNotes(
  {
    store,
    actor,
    workspaceId,
    stepId,
    action,
  }: Omit<Step, 'rename' | 'hasEarlier'>,
  renameId: string,
  part: 'open' | 'close',
): Promise<Result<NextNotes>> {
  return store.transact<Result<NextNotes>>(
    actor,
    workspaceId,
    async (tx) => {
      const permitted = await permitWrite(tx, actor, workspaceId);
      if (!permitted.ok) return permitted;
      const renames = tx.tagRenames();
      if (part === 'close') await renames.release(renameId, stepId);
      const read = await readRename(renames, renameId);
      if (!read.ok) return read;
      const { state: active, takes, ended, days } = steps[action];
      const { state } = read.value;
      const answer = async (
        notes: readonly RenamedNote[],
        busy = false,
      ): Promise<Result<NextNotes>> => {
        const rename = await readRename(renames, renameId);
        const hasEarlier =
          notes.length > 0 && (await renames.hasEarlier(renameId));
        return rename.ok
          ? ok({ rename: rename.value, notes, busy, hasEarlier })
          : rename;
      };
      if (state !== active) {
        if (isLate(state, action)) return answer([]);
        const allowed = await permitNotes(tx, actor, () =>
          renames.fileIds(renameId, takes),
        );
        if (!allowed.ok) return allowed;
        const refusal = await renames.move(renameId, active, days);
        if (refusal !== null) return fail(refusal);
      }
      if (
        part === 'open' &&
        !(await renames.hold(renameId, stepId, stepTurnSeconds))
      )
        return answer([], true);
      const notes = await renames.notes(renameId, takes, maxRenameNotesPerStep);
      if (notes.length > 0) return answer(notes);
      await renames.release(renameId, stepId);
      const refusal = await renames.move(renameId, ended, days);
      return refusal === null ? answer([]) : fail(refusal);
    },
    part === 'close' ? { ...writing, hint: 'sent' } : writing,
  );
}

const rest = (ms: number) =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, ms);
  });

/**
 * Renames, or undoes, some notes of a rename, and gives its state after them.
 *
 * A step that does not fit the state changes nothing, so a late request to go
 * on never works against an undo. A failure of the workspace, such as a full
 * storage, stops the step. The notes before it stay done, and the next step
 * goes on after them. In a full storage an undo still has the bytes that its
 * rename paid.
 */
export async function stepTagRename(
  store: TagRenameStore,
  actor: Actor,
  workspaceId: string,
  renameId: string,
  action: TagRenameAction,
): Promise<Result<TagRename>> {
  const scope = { store, actor, workspaceId, stepId: generateUUID(), action };
  // A step that comes too late takes no turn of the saves of other people.
  const seen = await store.transact<Result<TagRename>>(
    actor,
    workspaceId,
    async (tx) => {
      const permitted = await permitWrite(tx, actor, workspaceId);
      return permitted.ok ? readRename(tx.tagRenames(), renameId) : permitted;
    },
    stableRead,
  );
  if (!seen.ok || isLate(seen.value.state, action)) return seen;
  const first = await nextNotes(scope, renameId, 'open');
  if (!first.ok) return first;
  const { rename, notes, busy, hasEarlier } = first.value;
  if (busy) await rest(otherStepMs);
  if (notes.length === 0) return ok(rename);
  const step = { ...scope, rename, hasEarlier };
  const end = Date.now() + stepMs;
  let done: Result<void> = ok(undefined);
  for (const note of notes) {
    const started = Date.now();
    done = await stepNote(step, note);
    const now = Date.now();
    if (!done.ok || now >= end) break;
    await rest((now - started) * restPerWork);
  }
  const last = await nextNotes(scope, renameId, 'close');
  if (!done.ok) return done;
  return last.ok ? ok(last.value.rename) : last;
}

/**
 * Starts a rename. It then has the list of its notes and changed none of them.
 *
 * The identifier comes from the client, so a request that is sent again starts
 * no second rename. A workspace has one open rename at a time.
 */
export function startTagRename(
  store: TagRenameStore,
  actor: Actor,
  workspaceId: string,
  renameId: string,
  from: TagName,
  to: TagName,
): Promise<Result<TagRename>> {
  return store.transact<Result<TagRename>>(
    actor,
    workspaceId,
    async (tx) => {
      const permitted = await permitWrite(tx, actor, workspaceId);
      if (!permitted.ok) return permitted;
      const renames = tx.tagRenames();
      const [held] = await renames.list(renameId);
      if (held !== undefined)
        return held.from === from.name && held.to === to.name
          ? ok(held)
          : fail('mutation_reused');
      if ((await tx.notesToRead()) > 0) return fail('tags_unread');
      const allowed = await permitNotes(tx, actor, () =>
        allCandidates(renames, from.key),
      );
      if (!allowed.ok) return allowed;
      const refusal = await renames.start(renameId, from, to);
      return refusal === null ? readRename(renames, renameId) : fail(refusal);
    },
    writing,
  );
}

/** The newest renames that can still be undone or go on. */
export function listTagRenames(
  store: Pick<TagRenameStore, 'transact'>,
  actor: Actor,
  workspaceId: string,
): Promise<Result<readonly TagRename[]>> {
  return store.transact<Result<readonly TagRename[]>>(
    actor,
    workspaceId,
    async (tx) => {
      const permitted = await permitRead(tx, actor, workspaceId);
      return permitted.ok ? ok(await tx.tagRenames().list()) : permitted;
    },
    stableRead,
  );
}

/** The notes of a rename that are not changed in all their places. */
export function listTagRenameExceptions(
  store: Pick<TagRenameStore, 'transact'>,
  actor: Actor,
  workspaceId: string,
  renameId: string,
  after: string | null,
  limit = maxRenameExceptionPageSize,
): Promise<
  Result<{ notes: readonly TagRenameException[]; next: string | null }>
> {
  const most = Math.max(1, Math.min(limit, maxRenameExceptionPageSize));
  return store.transact<
    Result<{ notes: readonly TagRenameException[]; next: string | null }>
  >(
    actor,
    workspaceId,
    async (tx) => {
      const permitted = await permitRead(tx, actor, workspaceId);
      if (!permitted.ok) return permitted;
      const renames = tx.tagRenames();
      const rename = await readRename(renames, renameId);
      if (!rename.ok) return rename;
      const found = await renames.exceptions(renameId, after, most + 1);
      const notes = found.slice(0, most);
      return ok({
        notes,
        next: found.length > most ? (notes.at(-1)?.fileId ?? null) : null,
      });
    },
    stableRead,
  );
}

/** One line of a note before and after the rename. */
export type TagRenameExample = {
  readonly fileId: string;
  readonly path: string;
  readonly before: string;
  readonly after: string;
};

/** What a rename would do with some of its notes. */
export type TagRenamePreview = {
  /** The live notes whose tags the server did not read yet. */
  readonly notesToRead: number;
  /** Whether a note has the new tag already, so the two become one tag. */
  readonly exists: boolean;
  /** The notes of this page that change, and the places in them. */
  readonly notes: number;
  readonly places: number;
  /** The notes that this page read, and those that later pages read. */
  readonly read: number;
  readonly left: number;
  readonly examples: readonly TagRenameExample[];
  readonly exceptions: readonly TagRenameException[];
  /**
   * The bytes that the rename and its undo store, and whether the owner of the
   * workspace has room for them. Only the first page has them.
   */
  readonly storageBytes: number | null;
  readonly enoughStorage: boolean | null;
  readonly next: string | null;
};

const exampleBefore = 60;
const exampleLength = 160;

/** The line of the first place, cut to a part that shows the tag. */
function exampleOf(
  source: string,
  { text, edits }: TagTextRename,
): Pick<TagRenameExample, 'before' | 'after'> | null {
  const first = edits[0];
  if (first === undefined) return null;
  const lineAt = (value: string) => {
    const line = value.lastIndexOf('\n', first.offset - 1) + 1;
    const from = Math.max(line, first.offset - exampleBefore);
    const end = value.indexOf('\n', first.offset);
    return value
      .slice(
        from,
        Math.min(end === -1 ? value.length : end, from + exampleLength),
      )
      .toWellFormed()
      .trim();
  };
  return { before: lineAt(source), after: lineAt(text) };
}

async function renameIn(
  store: TagRenameStore,
  bytes: Uint8Array,
  from: string,
  to: string,
) {
  const text = store.documents.readText(bytes);
  if (!text.ok)
    return {
      source: '',
      renamed: { text: '', edits: [], unread: [], problem: null },
      problem: 'refused' as const,
    };
  const renamed = await store.renameTag(text.value, from, to);
  return { source: text.value, renamed, problem: renameProblem(renamed) };
}

/**
 * Tries a rename on some notes after `after` and saves nothing. The caller
 * reads each page and adds the numbers.
 */
export async function previewTagRename(
  store: TagRenameStore,
  actor: Actor,
  workspaceId: string,
  from: TagName,
  to: TagName,
  after: string | null,
): Promise<Result<TagRenamePreview>> {
  const open = () =>
    store.transact(
      actor,
      workspaceId,
      async (tx) => {
        const permitted = await permitWrite(tx, actor, workspaceId);
        if (!permitted.ok) return permitted;
        const renames = tx.tagRenames();
        return ok({
          notesToRead: await tx.notesToRead(),
          exists: (await tx.taggedNotes(to.key, 1)).length > 0,
          room: after === null ? await renames.room(from.key) : null,
          ...(await renames.candidates(from.key, after, notesPerPreview)),
        });
      },
      stableRead,
    );
  let page = await open();
  if (page.ok && page.value.notesToRead > 0 && store.fillTags !== undefined) {
    await store.fillTags(actor, workspaceId);
    page = await open();
  }
  if (!page.ok) return page;
  const { fileIds, left, notesToRead, exists, room } = page.value;
  const examples: TagRenameExample[] = [];
  const exceptions: TagRenameException[] = [];
  let notes = 0;
  let places = 0;
  let read = 0;
  const end = Date.now() + (after === null ? firstPageMs : stepMs);
  while (read < fileIds.length && Date.now() < end) {
    const part = fileIds.slice(read, read + documentsAtOnce);
    const live = await readNotes(store, actor, workspaceId, part);
    if (!live.ok) return live;
    read += part.length;
    for (const [fileId, { head, document }] of live.value) {
      const { path } = head;
      const { source, renamed, problem } = await renameIn(
        store,
        document.bytes,
        from.name,
        to.name,
      );
      const changes = problem === null && renamed.edits.length > 0;
      if (changes) {
        notes += 1;
        places += renamed.edits.length;
        const example = exampleOf(source, renamed);
        if (examples.length < mostExamples && example !== null)
          examples.push({ fileId, path, ...example });
      }
      const reason =
        problem ??
        (changes && renamed.unread.length > 0 ? 'front-matter' : null);
      if (reason !== null)
        exceptions.push({
          fileId,
          path,
          state: changes ? 'renamed' : 'kept',
          reason,
        });
    }
  }
  return ok({
    notesToRead,
    exists,
    notes,
    places,
    read,
    left: Math.max(0, left - read),
    examples,
    exceptions,
    storageBytes: room?.bytes ?? null,
    enoughStorage: room?.enough ?? null,
    next: left > read ? (fileIds[read - 1] ?? null) : null,
  });
}
