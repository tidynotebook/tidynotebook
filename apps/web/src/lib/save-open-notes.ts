/**
 * Saves the open notes of every tab at once, for a sign-out that cannot wait
 * for the pause after the last key.
 */

const channelName = 'notesapp-save-open-notes';

/** The save of one open editor. */
export type OpenNote = {
  readonly save: () => Promise<void>;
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

/** Settles after the open notes of this tab wrote what waits. */
export function saveOpenNotes(): Promise<void> {
  if (typeof BroadcastChannel !== 'undefined') {
    const sender = channel ?? new BroadcastChannel(channelName);
    sender.postMessage(null);
    if (sender !== channel) sender.close();
  }
  return saveHere();
}

/** Whether a note of this tab shows words that this device does not hold. */
export function hasUnwrittenWords(): boolean {
  return [...openNotes].some((note) => note.unwritten());
}
