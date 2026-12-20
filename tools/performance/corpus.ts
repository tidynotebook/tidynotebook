/**
 * The corpus of `samples.ts` in the workspace of an installation.
 *
 * The notes stay between the runs. A run adds the notes that the workspace
 * lacks, and gives the notes that it writes to their planned text again, so
 * the text that an earlier run typed does not change the next result.
 */
import { randomUUID } from 'node:crypto';
import process from 'node:process';
import {
  createFile,
  getFile,
  listFiles,
  updateFile,
} from '@tidynotebook/api-client';
import {
  documentOf,
  emptyDocument,
  saveOf,
  type HeldDocument,
} from './documents.ts';
import { refusal, type Installation } from './installation.ts';
import { corpusPlan, type PlannedNote } from './samples.ts';

const deviceId = 'performance-corpus';

/** One note of the corpus that the server holds. */
export type CorpusNote = PlannedNote & { readonly fileId: string };

/** The corpus of one run. */
export type Corpus = {
  readonly notes: readonly CorpusNote[];
  /** Every live note of the workspace, which is what All notes lists. */
  readonly noteCount: number;
  /** The notes that this run added. The rest were there. */
  readonly added: number;
  readonly note: (path: string) => CorpusNote;
};

/** One note with the document that the next save builds on. */
export type OpenNote = {
  readonly fileId: string;
  readonly head: string;
  readonly text: string;
  readonly document: HeldDocument;
};

/** Every live note of the workspace, by its path. */
async function liveNotes(
  installation: Installation,
): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  let cursor: string | null = null;
  do {
    await installation.turn();
    const page: Awaited<ReturnType<typeof listFiles>> = await listFiles({
      headers: installation.headers,
      path: { workspaceId: installation.workspaceId },
      query: {
        limit: 500,
        sort: 'path',
        ...(cursor === null ? {} : { cursor }),
      },
    });
    if (page.data === undefined)
      throw new Error(`The list of notes was refused: ${refusal(page)}.`);
    for (const file of page.data.files)
      if (file.kind === 'note') found.set(file.path, file.fileId);
    cursor = page.data.nextCursor;
  } while (cursor !== null);
  return found;
}

/** Reads the head of one note with its document. */
export async function openNote(
  installation: Installation,
  fileId: string,
): Promise<OpenNote> {
  await installation.turn();
  const read = await getFile({
    headers: installation.headers,
    path: { workspaceId: installation.workspaceId, fileId },
    query: { content: 'full' },
  });
  const head = read.data?.head;
  if (head?.document == null || head.epoch === null || head.text === null)
    throw new Error(`A note was refused: ${refusal(read)}.`);
  return {
    fileId,
    head: head.revisionId,
    text: head.text,
    document: documentOf(head.document, head.epoch),
  };
}

/**
 * Saves one text to an open note, and answers the note after the save. The
 * caller takes the turn, so a caller that times the save leaves it out.
 */
export async function saveNote(
  installation: Installation,
  note: OpenNote,
  text: string,
): Promise<OpenNote> {
  const next = saveOf(note.document, text);
  const saved = await updateFile({
    headers: { ...installation.headers, 'if-match': `"${note.head}"` },
    path: { workspaceId: installation.workspaceId, fileId: note.fileId },
    body: {
      revisionId: randomUUID(),
      mutationId: randomUUID(),
      deviceId,
      document: next.save,
    },
  });
  if (saved.data === undefined)
    throw new Error(`A save was refused: ${refusal(saved)}.`);
  return {
    fileId: note.fileId,
    head: saved.data.revision.revisionId,
    text,
    document: next.document,
  };
}

async function addNote(
  installation: Installation,
  note: PlannedNote,
): Promise<string> {
  await installation.turn();
  const fileId = randomUUID();
  const made = await createFile({
    headers: installation.headers,
    path: { workspaceId: installation.workspaceId },
    body: {
      fileId,
      path: note.path,
      document: saveOf(emptyDocument(), note.text).save,
      revisionId: randomUUID(),
      mutationId: randomUUID(),
      deviceId,
    },
  });
  if (made.data === undefined)
    throw new Error(`The note ${note.path} was refused: ${refusal(made)}.`);
  return fileId;
}

/**
 * Completes the corpus of the workspace. `written` names the notes that the
 * run writes to or reads at a stated size.
 */
export async function prepareCorpus(
  installation: Installation,
  written: readonly string[] = [],
  plan: readonly PlannedNote[] = corpusPlan(),
): Promise<Corpus> {
  const live = await liveNotes(installation);
  const missing = plan.filter((note) => !live.has(note.path));
  if (missing.length > 0)
    process.stderr.write(`Adding ${String(missing.length)} notes.\n`);
  const queue = missing.values();
  const worker = async (): Promise<void> => {
    for (const note of queue)
      live.set(note.path, await addNote(installation, note));
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  const notes = plan.map((note) => {
    const fileId = live.get(note.path);
    if (fileId === undefined) throw new Error(`${note.path} is missing.`);
    return { ...note, fileId };
  });
  const byPath = new Map(notes.map((note) => [note.path, note]));
  const noteAt = (path: string): CorpusNote => {
    const note = byPath.get(path);
    if (note === undefined) throw new Error(`The corpus lacks ${path}.`);
    return note;
  };
  for (const path of written) {
    const note = noteAt(path);
    const open = await openNote(installation, note.fileId);
    if (open.text === note.text) continue;
    await installation.turn();
    await saveNote(installation, open, note.text);
  }
  return { notes, noteCount: live.size, added: missing.length, note: noteAt };
}
