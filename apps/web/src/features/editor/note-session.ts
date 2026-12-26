/**
 * One open note, from its first read to its last write, with no React.
 *
 * A key changes only the editor: it renders nothing and writes nothing to the
 * store at once. The session keeps a reader of the text, counts the change and
 * moves the timers. The modules that it joins each own one part: the name
 * (`note-name-state.ts`), the document and its work (`note-document.ts`), the
 * drafts and versions (`note-versions.ts`), what the store tells
 * (`note-store-reads.ts`) and the save facts (`note-save-facts.ts`).
 *
 * The screen builds one session for each mounted editor and `latest` gives the
 * values of its newest render, so a render never replaces the session.
 */
import type { NoteDocument, QueueEntry } from '@tidynotebook/sync';
import { flushUnchangedDraft } from '../../lib/draft-flush.ts';
import type { HeadingStepInput } from '../../lib/note-auto-name.ts';
import { noteCloses } from './closing-notes.ts';
import { createDocumentWorkQueue } from './document-work.ts';
import { openedGeneration, remoteChangeWritesDraft } from './head-replaced.ts';
import { createNoteDocument, type SessionDocument } from './note-document.ts';
import { createHeadingName } from './heading-name.ts';
import { trackLeftWork } from './left-work.ts';
import {
  createNoteNameState,
  type NamedNote,
  type NoteNameState,
} from './note-name-state.ts';
import {
  createNoteSaveFacts,
  type NoteSaveFacts,
  type NoteSaveFactsPorts,
} from './note-save-facts.ts';
import { createNoteStoreReads } from './note-store-reads.ts';
import {
  createNoteVersions,
  type NoteTimers,
  type NoteVersions,
} from './note-versions.ts';
import { createNoteTrash } from './note-trash.ts';
import type { NoteWork } from './note-work.ts';
import type { NoteSource, OpenNote } from './open-note.ts';
import type { ScreenNote } from './screen-note.ts';
import type { TypedNames } from '../../lib/typed-names.ts';

/**
 * Delay before work that reads the complete document: the word count, the
 * outline and the attachment scan. It is not on the path of a save.
 */
const documentWorkDelayMs = 200;

/** What the newest render of the screen gives the session. */
export type NoteSessionInput = NoteSource & {
  readonly readOnly: boolean;
  /** Every note of the workspace, whose names this note must not take. */
  readonly notesInUse: () => readonly NamedNote[];
  readonly dailyLayout: HeadingStepInput['dailyLayout'];
  readonly onQueued: (entry: QueueEntry | null) => void;
  /** Reloads the note for a new generation of its document. */
  readonly onReplaced: () => void;
  /** Reads the pictures that the text names. */
  readonly scanAttachments: (text: string) => void;
  /** Tells the panels around the text that it changed. */
  readonly announceText: () => void;
};

export type NoteSessionOptions<Token> = {
  readonly latest: () => NoteSessionInput;
  readonly opened: {
    readonly text: string;
    readonly path: string;
    readonly document: NoteDocument | null;
    readonly baseRevisionId: string | null;
  };
  readonly screen: ScreenNote<SessionDocument>;
  readonly accepted: { readonly set: (accepted: boolean) => void };
  readonly show: Omit<NoteSaveFactsPorts, 'note' | 'source'>;
  readonly timers: NoteTimers<Token>;
  /** Runs `run` on the next frame and answers how to cancel it. */
  readonly frame: (run: () => void) => () => void;
  readonly typedNames: TypedNames;
};

export type NoteSession = ReturnType<typeof createNoteSession>;

/**
 * Writes everything that waits, and settles after the last write. A note that
 * gets no version has only its draft, and no timer repeats a refused draft.
 */
async function saveNow(
  flush: () => void,
  versions: NoteVersions,
  facts: NoteSaveFacts,
): Promise<void> {
  flush();
  await versions.ended();
  if (facts.unwritten()) await versions.saveDraft();
}

/**
 * Whether the screen shows words that the document on this device lacks. A
 * draft alone goes to the server only after the note opens again, so its words
 * count too. Words that a version holds do not.
 */
function hasUnwrittenWords(
  { sequence }: OpenNote,
  { openedSequence }: NoteSource,
  work: NoteWork,
  facts: NoteSaveFacts,
): boolean {
  const held = work.versionedSequence() ?? openedSequence;
  return facts.unwritten() || (work.lost() && sequence.current > held);
}

/** Saves, and answers whether a version holds the words up to this call. */
async function saveVersionNow(
  { sequence }: OpenNote,
  { openedSequence, openedUnversioned }: NoteSource,
  work: NoteWork,
  save: () => Promise<void>,
): Promise<boolean> {
  const asked = sequence.current;
  await save();
  const opened = openedUnversioned ? -1 : openedSequence;
  return (work.versionedSequence() ?? opened) >= asked;
}

/** Writes the draft now, or throws when the device did not take it. */
async function keepDraftNow(
  work: NoteWork,
  versions: NoteVersions,
): Promise<void> {
  versions.cancel();
  await work.flush();
  if (!(await versions.saveDraft()))
    throw new Error(
      'The open draft could not be stored. Keep this tab open and try again.',
    );
}

/**
 * Writes the draft of a page that can close, and then a version. When the page
 * stays, a draft alone does not go to the server.
 */
async function keepWorkNow(
  work: NoteWork,
  versions: NoteVersions,
): Promise<void> {
  await keepDraftNow(work, versions);
  await versions.checkpoint();
  await versions.ended();
}

/** As above, but the page waits only for the draft of an unchanged note. */
async function handOffNow(
  work: NoteWork,
  versions: NoteVersions,
  identity: () => string | null,
): Promise<void> {
  await flushUnchangedDraft(identity, () => keepDraftNow(work, versions));
  void versions.checkpoint();
}

/** Writes the last words and lets the next open of the note wait for them. */
function handOverNow(
  source: NoteSource,
  work: NoteWork,
  versions: NoteVersions,
): void {
  noteCloses(source.store, source, {
    ended: versions.saveForAccess(),
    giveUp: work.giveUp,
  });
}

/** Writes the work, and copies a name that no write took yet. */
function leavePageNow(
  { store, accountId, workspaceId, fileId }: NoteSource,
  name: NoteNameState,
  work: NoteWork,
  ends: boolean,
): void {
  if (!work.frozen())
    name.keep((kept) =>
      store.keepNoteName({ accountId, workspaceId, fileId, ...kept }),
    );
  work.leavePage(ends);
}

/**
 * The commit of the name field, and what the page does with the name as it
 * leaves. The end of the page is a move out of the field. A page that is only
 * hidden keeps the typed words apart, because a change of the tab must not
 * name the note.
 */
function createNotePage(
  {
    latest,
    name,
    work,
    typedNames,
    changed,
    flush,
  }: Pick<NoteSessionOptions<never>, 'latest' | 'typedNames'> & {
    readonly name: NoteNameState;
    readonly work: NoteWork;
    readonly changed: () => void;
    readonly flush: () => void;
  },
  openDocument: () => () => void,
) {
  const canName = (): boolean => !latest().readOnly && !work.frozen();
  const isTyping = (): boolean => name.typing() && canName();
  /**
   * Keeps the typed name. Answers whether the note has the name that the
   * field shows. A new name saves as a change of the text does: a rename
   * that wrote a draft alone would stop at this device.
   */
  const commitName = (): boolean => {
    const outcome = name.commit(latest().notesInUse(), latest().fileId);
    if (outcome === 'renamed') changed();
    return outcome !== 'refused';
  };
  /**
   * Writes everything that waits, for a page that is hidden or `ends`. The
   * person can still stay on a page that asks before it ends.
   */
  const leavePage = (ends: boolean): void => {
    leavePageNow(latest(), name, work, ends);
    flush();
  };
  return {
    commitName,
    leavePage,
    hidePage: (): void => {
      if (isTyping())
        typedNames.keep(latest(), name.view.get().name, name.path.current);
      leavePage(false);
    },
    showPage: (): void => typedNames.drop(latest()),
    endPage: (): void => {
      typedNames.drop(latest());
      // A page that ends hides after this, and must not keep refused words.
      if (isTyping() && !commitName()) name.revert();
      leavePage(true);
    },
    /**
     * Opens the note for writes, and keeps the name of a hidden page that this
     * tab lost. The answer leaves the note: it writes the work, the draft and a
     * version while the document is still open, because each one reads it.
     */
    open: (): (() => void) => {
      const leave = openDocument();
      const words = typedNames.take(latest(), name.path.current);
      if (words !== null && canName()) {
        name.type(words);
        if (!commitName()) name.revert();
      }
      return leave;
    },
  };
}

/** Drops the work that waits for a quiet time. */
function stopWaitingWork(
  documentWork: { readonly cancel: () => void },
  left: { readonly stop: () => void },
): void {
  documentWork.cancel();
  left.stop();
}

export function createNoteSession<Token>({
  latest,
  opened,
  screen,
  accepted,
  show,
  timers,
  frame,
  typedNames,
}: NoteSessionOptions<Token>) {
  const note: OpenNote = {
    epoch: openedGeneration(opened.document),
    sequence: { current: latest().openedSequence },
    base: opened.baseRevisionId,
    deleted: false,
    reopening: false,
  };
  // A key hands over a new reader and copies no text; the text is copied once
  // a write or a panel asks for it.
  let readText = (): string => opened.text;
  const name = createNoteNameState(opened.path);
  const heading = createHeadingName(opened.text);
  const facts = createNoteSaveFacts({ note, source: latest, ...show });
  const document = createNoteDocument({
    note,
    source: latest,
    screen,
    text: () => readText(),
    name,
    draftOwed: () => {
      void versions.saveDraft();
    },
    frame,
  });
  const { work } = document;
  const versions = createNoteVersions({
    note,
    source: latest,
    work,
    name,
    facts,
    timers,
    readOnly: () => latest().readOnly,
    notesInUse: () => latest().notesInUse(),
    headingPath: (owed) => {
      const source = latest();
      const held = work.versionedSequence();
      return heading.next({
        path: name.path.current,
        text: readText(),
        notes: source.notesInUse(),
        fileId: source.fileId,
        dailyLayout: source.dailyLayout,
        typing: name.typing(),
        edited:
          owed ||
          (held === null && source.openedUnversioned) ||
          note.sequence.current !== (held ?? source.openedSequence),
      });
    },
    queued: (entry) => latest().onQueued(entry),
    readStore: (join) => reads.ask(join),
  });

  const reads = createNoteStoreReads({
    note,
    source: latest,
    work,
    name,
    facts,
    documentNow: () => screen.noteRef.current,
    checkpoint: versions.checkpoint,
    accepted: () => accepted.set(true),
    moved: () => {
      heading.adopt(readText());
      // A name that another note had stops the versions until a new path.
      versions.resume();
      // A relative picture names its file from the folder of the note.
      latest().scanAttachments(readText());
    },
    reopen: () => latest().onReplaced(),
    handOver: () => handOverNow(latest(), work, versions),
  });

  const trash = createNoteTrash({
    note,
    source: latest,
    cancelWrites: versions.cancel,
    writeFailed: facts.writeFailed,
    readStore: reads.ask,
  });

  // The panels around the text read it after a quiet time, so a key does not
  // render the note screen.
  const documentWork = createDocumentWorkQueue<Token, () => string>({
    delayMs: documentWorkDelayMs,
    defer: timers.defer,
    cancel: timers.cancel,
    run: (read) => {
      latest().announceText();
      latest().scanAttachments(read());
    },
  });

  /** Counts one change of the person and moves the timers of its writes. */
  const changed = (): void => {
    const first = !facts.unwritten();
    note.sequence.current += 1;
    if (first) facts.show();
    versions.touch();
  };

  const left = trackLeftWork({ note, latest, work, timers, changed, versions });

  /** Writes everything that waits, for a screen that can stop at any time. */
  const flush = (): void => {
    void work.flush();
    versions.flushDraft();
    versions.flush();
  };
  const save = () => saveNow(flush, versions, facts);

  const page = createNotePage(
    { latest, typedNames, name, work, changed, flush },
    () => document.open(versions.resume, flush, versions.ended),
  );

  return {
    name,
    facts,
    work,
    versions,
    reads,
    trash,
    text: () => readText(),
    /** Takes a change of the person in the text. */
    typed: (read: () => string): void => {
      readText = read;
      documentWork.schedule(read);
      changed();
    },
    /**
     * Takes work of another device, which schedules no save of its own. A draft
     * is recovery data of local work, so remote work writes only a draft that
     * this editor has already.
     */
    received: (read: () => string): void => {
      readText = read;
      documentWork.schedule(read);
      left.heard();
      if (remoteChangeWritesDraft(note.sequence.current))
        versions.saveReceived();
    },
    ...page,
    fileId: () => latest().fileId,
    save,
    saveVersion: () => saveVersionNow(note, latest(), work, save),
    unwritten: () => hasUnwrittenWords(note, latest(), work, facts),
    stopWaiting: () => stopWaitingWork(documentWork, left),
    keepWork: () => keepWorkNow(work, versions),
    /** Keeps the draft, and refuses when the note changes while it waits. */
    keepDraftForHandoff: () =>
      handOffNow(work, versions, () =>
        document.released()
          ? null
          : `${latest().workingCopyId}:${String(note.sequence.current)}`,
      ),
  };
}
