/**
 * Saves the open notes of every tab at once, for a sign-out that cannot wait
 * for the pause after the last key.
 */

const channelName = 'notesapp-save-open-notes';

type Save = () => Promise<void>;

const openNotes = new Set<Save>();
let channel: BroadcastChannel | null = null;

async function saveHere(): Promise<void> {
  await Promise.allSettled([...openNotes].map((save) => save()));
}

/** Registers the save of one open editor. The answer removes it. */
export function registerOpenNote(save: Save): () => void {
  openNotes.add(save);
  if (channel === null && typeof BroadcastChannel !== 'undefined') {
    channel = new BroadcastChannel(channelName);
    channel.onmessage = () => {
      void saveHere();
    };
  }
  return () => {
    openNotes.delete(save);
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
