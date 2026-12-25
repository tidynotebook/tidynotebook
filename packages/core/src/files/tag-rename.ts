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
import { authorize, type Actor } from '../identity/actor.ts';
import { generateUUID } from '../identity/uuid.ts';
import { acceptWithDocuments } from './documents.ts';
import {
  fail,
  isNoteRefusal,
  ok,
  type DomainErrorCode,
  type Result,
} from './model.ts';
import {
  documentRefusals,
  type AppliedDocument,
  type DocumentRangeEdit,
  type DocumentService,
  type HeadState,
  type StoredDocument,
  type TransactOptions,
  type WorkspaceStore,
  type WorkspaceTransaction,
} from './ports.ts';
import { permitRead, stableRead } from './permit.ts';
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
 * - `front-matter`: the property names the tag in a form that is not read;
 * - `too-many`: the note has more places than one save can change;
 * - `in-trash`: the note is in Trash;
 * - `edited`: a later edit changed a renamed tag;
 * - `busy`: other saves of the note came first each time;
 * - `refused`: the workspace does not accept the new text.
 */
export type TagRenameReason =
  | 'too-long'
  | 'unclear'
  | 'front-matter'
  | 'too-many'
  | 'in-trash'
  | 'edited'
  | 'busy'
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
};

/** What the list keeps of one note after its step. */
export type TagRenameNoteChange = {
  readonly state: TagRenameNoteState;
  readonly reason: TagRenameReason | null;
  readonly undoWork?: Uint8Array | null;
  readonly undoEpoch?: number | null;
};

export type TagName = { readonly name: string; readonly key: string };

/** The rows of the renames. A rename whose time is over is not there. */
export type TagRenameRepository = {
  /** Writes a rename with the list of its notes. */
  start(renameId: string, from: TagName, to: TagName): Promise<void>;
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
  exceptions(
    renameId: string,
    after: string | null,
    limit: number,
  ): Promise<readonly TagRenameException[]>;
  /**
   * Writes the new state of a rename, and moves the end of its undo when that
   * is less than `days` away.
   */
  setState(
    renameId: string,
    state: TagRenameState,
    days: number,
  ): Promise<void>;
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
  readonly problem: 'too-long' | 'unclear' | null;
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
/** The first page of a preview is short, because a person waits for it. */
const firstPageMs = 300;
/**
 * The rest after each note, as a part of the time that the note took. A busy
 * server takes longer for a note and then gets a longer rest for other saves.
 */
const restPerWork = 1;
const attempts = 3;
/** The largest edit of one document, and how many of them one note takes. */
const editsAtOnce = 100;
const mostEdits = 1000;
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

type LiveNote = {
  readonly head: HeadState;
  readonly document: StoredDocument;
};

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

/** Edits a document at any number of places, from the last to the first. */
function editDocument(
  service: DocumentService,
  document: Uint8Array,
  edits: readonly DocumentRangeEdit[],
): Result<AppliedDocument> {
  let written: Result<AppliedDocument> = fail('invalid_content');
  let bytes = document;
  for (let end = edits.length; end > 0; end -= editsAtOnce) {
    written = service.editRanges(
      bytes,
      edits.slice(Math.max(0, end - editsAtOnce), end),
    );
    if (!written.ok) return written;
    bytes = written.value.bytes;
  }
  return written;
}

/** The edits that change the text after `edits` back. */
function reversed(
  source: string,
  edits: readonly DocumentRangeEdit[],
): readonly DocumentRangeEdit[] {
  let moved = 0;
  return edits.map(({ offset, length, text }) => {
    const back = {
      offset: offset + moved,
      length: text.length,
      text: source.slice(offset, offset + length),
    };
    moved += text.length - length;
    return back;
  });
}

/** What a step does with one note. */
type NotePlan = {
  readonly change: TagRenameNoteChange;
  /** The document work to save, or `null` for a note that stays. */
  readonly save: Uint8Array | null;
};

const stays = (
  state: TagRenameNoteState,
  reason: TagRenameReason | null,
): NotePlan => ({ change: { state, reason }, save: null });

/** Why a rename does not change this text, or `null` when it does. */
function renameProblem(renamed: TagTextRename): TagRenameReason | null {
  if (renamed.problem !== null) return renamed.problem;
  if (renamed.edits.length > mostEdits) return 'too-many';
  return renamed.edits.length === 0 && renamed.unread.length > 0
    ? 'front-matter'
    : null;
}

async function planRename(
  store: TagRenameStore,
  { document }: LiveNote,
  from: string,
  to: string,
): Promise<NotePlan> {
  const service = store.documents;
  const source = service.readText(document.bytes);
  const renamed = await store.renameTag(source, from, to);
  const problem = renameProblem(renamed);
  if (problem !== null) return stays('kept', problem);
  if (renamed.edits.length === 0) return stays('same', null);
  const after = editDocument(service, document.bytes, renamed.edits);
  if (!after.ok || after.value.text !== renamed.text)
    return stays('kept', 'refused');
  const back = editDocument(
    service,
    after.value.bytes,
    reversed(source, renamed.edits),
  );
  if (!back.ok || back.value.text !== source) return stays('kept', 'refused');
  return {
    change: {
      state: 'renamed',
      reason: renamed.unread.length > 0 ? 'front-matter' : null,
      undoWork: service.delta(
        back.value.bytes,
        service.stateVector(after.value.bytes),
      ),
      undoEpoch: document.epoch,
    },
    save: service.delta(after.value.bytes, service.stateVector(document.bytes)),
  };
}

/**
 * The undo of one note. The stored work applies to a copy first. The note
 * changes only when a rename of the copy gives the text of now again, so the
 * undo changes the names of tags and nothing else.
 */
async function planUndo(
  store: TagRenameStore,
  { document }: LiveNote,
  { undoWork, undoEpoch }: RenamedNote,
  from: string,
  to: string,
): Promise<NotePlan> {
  const service = store.documents;
  if (undoWork === null || undoEpoch !== document.epoch)
    return stays('left', 'edited');
  const after = service.apply(document.bytes, undoWork);
  if (!after.ok) return stays('left', 'edited');
  const text = after.value.text;
  const source = service.readText(document.bytes);
  if (text === source) return stays('left', 'edited');
  const again = await store.renameTag(text, from, to);
  const exact =
    again.problem === null &&
    again.edits.length > 0 &&
    (again.text === source ||
      again.text === (await store.renameTag(source, from, to)).text);
  if (!exact) return stays('left', 'edited');
  return {
    change: { state: 'undone', reason: null },
    save: undoWork,
  };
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
  rename: { state: 'renaming', takes: 'waiting', keeps: 'kept' },
  undo: { state: 'undoing', takes: 'renamed', keeps: 'left' },
} as const;

export type TagRenameAction = keyof typeof steps;

type Step = {
  readonly store: TagRenameStore;
  readonly actor: Actor;
  readonly workspaceId: string;
  readonly rename: TagRename;
  readonly action: TagRenameAction;
};

/** Saves one note and its mark, or gives `false` when the note moved on. */
async function settleNote(
  { store, actor, workspaceId, rename, action }: Step,
  fileId: string,
  live: LiveNote | null,
  { change, save }: NotePlan,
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
        tx,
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
        if (!refusesNote(accepted.error.code)) return accepted;
        await renames.setNote(renameId, fileId, {
          state: keeps,
          reason: 'refused',
        });
        return ok(true);
      }
      await renames.setNote(renameId, fileId, change);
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
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const read = await readNotes(store, actor, workspaceId, [fileId]);
    if (!read.ok) return read;
    const live = read.value.get(fileId) ?? null;
    const plan =
      live === null
        ? stays(keeps, 'in-trash')
        : action === 'rename'
          ? await planRename(store, live, from, to)
          : await planUndo(store, live, note, from, to);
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

/**
 * Starts an undo at its first step, ends a rename or an undo that has no notes
 * left, and gives the rename with the notes of the next step.
 */
function nextNotes(
  store: TagRenameStore,
  actor: Actor,
  workspaceId: string,
  renameId: string,
  action: TagRenameAction,
  hint: { readonly hint?: 'sent' } = {},
): Promise<Result<{ rename: TagRename; notes: readonly RenamedNote[] }>> {
  return store.transact<
    Result<{ rename: TagRename; notes: readonly RenamedNote[] }>
  >(
    actor,
    workspaceId,
    async (tx) => {
      const permitted = await permitWrite(tx, actor, workspaceId);
      if (!permitted.ok) return permitted;
      const renames = tx.tagRenames();
      let rename = await readRename(renames, renameId);
      if (!rename.ok) return rename;
      const { state: active, takes } = steps[action];
      const { state } = rename.value;
      const starts =
        action === 'undo' && (state === 'renaming' || state === 'renamed');
      if (!starts && state !== active)
        return ok({ rename: rename.value, notes: [] });
      const notes = await renames.notes(renameId, takes, maxRenameNotesPerStep);
      const ended = action === 'rename' ? 'renamed' : 'undone';
      const next = notes.length === 0 ? ended : active;
      if (next !== state) {
        await renames.setState(
          renameId,
          next,
          action === 'rename' ? tagRenameUndoDays : undoStepDays,
        );
        rename = await readRename(renames, renameId);
        if (!rename.ok) return rename;
      }
      return ok({ rename: rename.value, notes });
    },
    { ...writing, ...hint },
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
 * goes on after them.
 */
export async function stepTagRename(
  store: TagRenameStore,
  actor: Actor,
  workspaceId: string,
  renameId: string,
  action: TagRenameAction,
): Promise<Result<TagRename>> {
  const first = await nextNotes(store, actor, workspaceId, renameId, action);
  if (!first.ok || first.value.notes.length === 0)
    return first.ok ? ok(first.value.rename) : first;
  const { rename, notes } = first.value;
  const step = { store, actor, workspaceId, rename, action };
  const end = Date.now() + stepMs;
  let done: Result<void> = ok(undefined);
  for (const note of notes) {
    const started = Date.now();
    done = await stepNote(step, note);
    const now = Date.now();
    if (!done.ok || now >= end) break;
    await rest((now - started) * restPerWork);
  }
  const last = await nextNotes(store, actor, workspaceId, renameId, action, {
    hint: 'sent',
  });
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
      const open = (await renames.list()).some(
        ({ state }) => state === 'renaming' || state === 'undoing',
      );
      if (open) return fail('tag_rename_open');
      if ((await tx.notesToRead()) > 0) return fail('tags_unread');
      await renames.start(renameId, from, to);
      return readRename(renames, renameId);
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
        return ok({
          notesToRead: await tx.notesToRead(),
          exists: (await tx.taggedNotes(to.key, 1)).length > 0,
          ...(await tx
            .tagRenames()
            .candidates(from.key, after, notesPerPreview)),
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
  const { fileIds, left, notesToRead, exists } = page.value;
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
      const source = store.documents.readText(document.bytes);
      const renamed = await store.renameTag(source, from.name, to.name);
      const problem = renameProblem(renamed);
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
    next: left > read ? (fileIds[read - 1] ?? null) : null,
  });
}
