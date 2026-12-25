/**
 * What the rename of a tag, or its undo, does with the document of one note.
 * Nothing here reads or writes a row.
 */
import { fail, type RequestWork, type Result } from './model.ts';
import { maxNoteWork, startWork } from './request-work.ts';
import type {
  AppliedDocument,
  DocumentRangeEdit,
  DocumentService,
  HeadState,
  StoredDocument,
} from './ports.ts';
import type {
  EarlierNote,
  EarlierUndo,
  TagRenameNoteChange,
  TagRenameNoteState,
  TagRenameReason,
  TagRenameStore,
  TagTextRename,
} from './tag-rename.ts';

/** The largest edit of one document, and how many of them one note takes. */
const editsAtOnce = 100;
const mostEdits = 1000;

export type LiveNote = {
  readonly head: HeadState;
  readonly document: StoredDocument;
};

/** Edits a document at any number of places, from the last to the first. */
async function editDocument(
  service: DocumentService,
  document: Uint8Array,
  edits: readonly DocumentRangeEdit[],
  work: RequestWork,
): Promise<Result<AppliedDocument>> {
  let written: Result<AppliedDocument> = fail('invalid_content');
  let bytes = document;
  for (let end = edits.length; end > 0; end -= editsAtOnce) {
    const open = await work.open(work.fileId);
    if (!open.ok) return open;
    written = service.editRanges(
      bytes,
      edits.slice(Math.max(0, end - editsAtOnce), end),
      work,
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
export type NotePlan = {
  readonly change: TagRenameNoteChange;
  /** The document work to save, or `null` for a note that stays. */
  readonly save: Uint8Array | null;
  /** The new undo work of earlier renames of the note. */
  readonly earlier?: readonly EarlierUndo[];
};

export const stays = (
  state: TagRenameNoteState,
  reason: TagRenameReason | null,
): NotePlan => ({ change: { state, reason }, save: null });

/** Why a rename does not change this text, or `null` when it does. */
export function renameProblem(renamed: TagTextRename): TagRenameReason | null {
  if (renamed.problem !== null) return renamed.problem;
  if (renamed.edits.length > mostEdits) return 'too-many';
  return renamed.edits.length === 0 && renamed.unread.length > 0
    ? 'front-matter'
    : null;
}

export async function planRename(
  store: TagRenameStore,
  { document }: LiveNote,
  { renameId, from, to }: Pick<EarlierNote, 'renameId' | 'from' | 'to'>,
  chain: readonly EarlierNote[],
): Promise<NotePlan> {
  const service = store.documents;
  const text = service.readText(document.bytes);
  if (!text.ok) return stays('kept', 'refused');
  const source = text.value;
  const renamed = await store.renameTag(source, from, to);
  const problem = renameProblem(renamed);
  if (problem !== null) return stays('kept', problem);
  if (renamed.edits.length === 0) return stays('same', null);
  const work = startWork(service, maxNoteWork);
  const after = await editDocument(
    service,
    document.bytes,
    renamed.edits,
    work,
  );
  if (!after.ok || after.value.text !== renamed.text)
    return stays('kept', 'refused');
  const back = await editDocument(
    service,
    after.value.bytes,
    reversed(source, renamed.edits),
    work,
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
      places: renamed.edits.length,
    },
    save: service.delta(after.value.bytes, service.stateVector(document.bytes)),
    earlier: await refitEarlier(
      store,
      renameId,
      document,
      back.value.bytes,
      chain,
      work,
    ),
  };
}

type ReadUndo = {
  readonly after: AppliedDocument;
  /** The undo as edits of the text before it. */
  readonly edits: readonly DocumentRangeEdit[];
};

type UndoNote = Omit<EarlierNote, 'renameId' | 'waitsFor'>;

/**
 * Applies the undo work of a rename to a copy, or gives `null` when it would
 * change something else than the names of tags. A rename of the copy must give
 * the text of now again, and the undo must change as many places as the rename.
 */
async function readUndo(
  { documents: service, renameTag }: TagRenameStore,
  document: StoredDocument,
  { undoWork, undoEpoch, places, from, to }: UndoNote,
): Promise<ReadUndo | null> {
  if (undoWork === null || undoEpoch !== document.epoch) return null;
  const applied = service.apply(document.bytes, undoWork);
  if (!applied.ok) return null;
  const after = applied.value;
  const text = service.readText(document.bytes);
  if (!text.ok) return null;
  const source = text.value;
  if (after.text === source) return null;
  const renamed = await renameTag(after.text, from, to);
  const edits = undoEdits(source, after.text, renamed.edits);
  const exact =
    renamed.problem === null &&
    edits.length === places &&
    (renamed.text === source ||
      renamed.text === (await renameTag(source, from, to)).text);
  return exact ? { after, edits } : null;
}

/** The undo of one note, or the note as it is. */
export async function planUndo(
  store: TagRenameStore,
  { document }: LiveNote,
  note: UndoNote,
): Promise<NotePlan> {
  const undo = await readUndo(store, document, note);
  return undo === null
    ? stays('left', 'changed')
    : { change: { state: 'undone', reason: null }, save: note.undoWork };
}

/**
 * The edits of an undo as places of the text `source` before it. `edits` rename
 * the text `after` it. A place that has the old tag already is of a person, so
 * the undo does not have it.
 */
function undoEdits(
  source: string,
  after: string,
  edits: readonly DocumentRangeEdit[],
): readonly DocumentRangeEdit[] {
  const undone: DocumentRangeEdit[] = [];
  let moved = 0;
  for (const { offset, length, text } of edits) {
    const at = offset + moved;
    const old = after.slice(offset, offset + length);
    const [longer] = [old, text]
      .filter((name) => source.startsWith(name, at))
      .sort((one, other) => other.length - one.length);
    if (longer !== text) continue;
    undone.push({ offset: at, length: text.length, text: old });
    moved += text.length - length;
  }
  return undone;
}

/** Two documents after the same undos, for the next rename of the chain. */
type Undone = {
  readonly ids: readonly string[];
  readonly now: Uint8Array;
  readonly base: Uint8Array;
};

/**
 * Makes the undo work of the earlier renames fit again after the undo of this
 * one. That undo writes the tags as new text, and the work of an earlier
 * rename knows only the text that it wrote itself. `restored` is the document
 * after the undo of this rename.
 *
 * The new work of a rename holds each deletion of the document below it. So
 * that document has only the undos that come before it at all times.
 */
async function refitEarlier(
  store: TagRenameStore,
  renameId: string,
  document: StoredDocument,
  restored: Uint8Array,
  chain: readonly EarlierNote[],
  work: RequestWork,
): Promise<readonly EarlierUndo[]> {
  const service = store.documents;
  const refitted: EarlierUndo[] = [];
  const undos = new Map<
    string,
    {
      readonly before: ReadonlySet<string>;
      readonly work: Uint8Array;
      readonly fits: Uint8Array;
    }
  >();
  const apply = async (
    bytes: Uint8Array,
    update: Uint8Array,
  ): Promise<Uint8Array> => {
    const open = await work.open(work.fileId);
    if (!open.ok) return bytes;
    const applied = service.apply(bytes, update, work);
    return applied.ok ? applied.value.bytes : bytes;
  };
  let last: Undone = { ids: [], now: document.bytes, base: restored };
  for (const { waitsFor, ...note } of chain) {
    const before = new Set(
      waitsFor.flatMap((id) => [id, ...(undos.get(id)?.before ?? [])]),
    );
    const ids = [...undos.keys()].filter((id) => before.has(id));
    if (!last.ids.every((id, at) => id === ids[at]))
      last = { ids: [], now: document.bytes, base: restored };
    let { now, base } = last;
    for (const id of ids.slice(last.ids.length)) {
      const undone = undos.get(id);
      if (undone === undefined) continue;
      now = await apply(now, undone.work);
      base = await apply(base, undone.fits);
    }
    last = { ids, now, base };
    const undo = await readUndo(store, { ...document, bytes: now }, note);
    if (undo === null || note.undoWork === null) continue;
    let fits = note.undoWork;
    if (before.has(renameId)) {
      const next = await editDocument(service, base, undo.edits, work);
      if (!next.ok || next.value.text !== undo.after.text) continue;
      fits = service.delta(next.value.bytes, service.stateVector(base));
      refitted.push({ renameId: note.renameId, undoWork: fits });
    }
    undos.set(note.renameId, { before, work: note.undoWork, fits });
  }
  return refitted;
}
