/**
 * Saves the open notes of every tab at once, for a sign-out that cannot wait
 * for the pause after the last key, and for a read of the server copy.
 */

const channelName = 'notesapp-save-open-notes';

/** The save of one open editor. */
export type OpenNote = {
  readonly fileId: () => string;
  readonly save: () => Promise<void>;
  /** Saves, and answers whether a version holds the words up to this call. */
  readonly saveVersion: () => Promise<boolean>;
  /** Whether the editor shows words that this device does not hold. */
  readonly unwritten: () => boolean;
};

const openNotes = new Set<OpenNote>();
let channel: BroadcastChannel | null = null;

async function saveHere(): Promise<void> {
  await Promise.allSettled([...openNotes].map((note) => note.save()));
}

/** Registers one open editor. The answer removes it. */
export function registerOpenNote(note: OpenNote): () => void {
  openNotes.add(note);
  if (channel === null && typeof BroadcastChannel !== 'undefined') {
    channel = new BroadcastChannel(channelName);
    channel.onmessage = () => {
      void saveHere();
    };
  }
  return () => {
    openNotes.delete(note);
    if (openNotes.size > 0) return;
    channel?.close();
    channel = null;
  };
}

function askOtherTabs(): void {
  if (typeof BroadcastChannel === 'undefined') return;
  const sender = channel ?? new BroadcastChannel(channelName);
  sender.postMessage(null);
  if (sender !== channel) sender.close();
}

/** Settles after the open notes of this tab wrote what waits. */
export function saveOpenNotes(): Promise<void> {
  askOtherTabs();
  return saveHere();
}

/** The open notes of this tab after a save. */
export type SavedNotes = {
  readonly fileIds: ReadonlySet<string>;
  /** Whether one of them could not make a version of its words. */
  readonly isRefused: boolean;
};

/** Makes a version of the open notes of `fileIds`, or of each open note. */
export async function versionOpenNotes(
  fileIds?: readonly string[],
): Promise<SavedNotes> {
  askOtherTabs();
  const notes = [...openNotes].filter(
    (note) => fileIds?.includes(note.fileId()) ?? true,
  );
  const saved = await Promise.all(
    notes.map((note) => note.saveVersion().catch(() => false)),
  );
  return {
    fileIds: new Set(notes.map((note) => note.fileId())),
    isRefused: saved.includes(false),
  };
}

/** Whether a note of this tab shows words that this device does not hold. */
export function hasUnwrittenWords(): boolean {
  return [...openNotes].some((note) => note.unwritten());
}
