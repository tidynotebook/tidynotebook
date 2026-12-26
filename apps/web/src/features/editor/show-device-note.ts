/**
 * Shows one note from this device while the store can change.
 *
 * The server can answer before the store opens, and its answer then shows as
 * text only. The editor starts from the read of the device, because a draft on
 * this device can hold a name or words that only an editor that opened it
 * sends.
 */
import {
  statusWithoutStore,
  type editorStatus,
  type NoteLoadIdentity,
  type NoteLoadStatus,
} from '../../lib/note-load-state.ts';
import {
  keepsEditor,
  readDeviceNote,
  readForOpen,
  type DeviceNoteStore,
  type DeviceOpens,
  type WatchedStore,
} from './device-note.ts';

/** What the read of the device needs of the loader that shows it. */
export type DeviceNoteScreen<Store extends WatchedStore> = {
  readonly opens: DeviceOpens<Store>;
  readonly hasLeft: () => boolean;
  readonly hold: (release: () => void) => void;
  readonly shown: () => ReturnType<typeof editorStatus>;
  /** Whether the loader finished this same read before. */
  readonly isSameLoad: boolean;
  readonly show: (status: NoteLoadStatus) => void;
  /** Shows a status of the note that the screen holds already. */
  readonly keep: (status: NoteLoadStatus) => void;
};

/** Shows the note of this device, or answers `false` to ask the server. */
export async function showDeviceNote<
  Store extends WatchedStore & DeviceNoteStore,
>(
  store: Store,
  opening: NoteLoadIdentity,
  screen: DeviceNoteScreen<Store>,
): Promise<boolean> {
  const answer = await readForOpen(screen.opens, store, opening, screen);
  if (answer === null) return true;
  const { device, isCurrent } = answer;
  const shown = screen.shown();
  if (typeof device === 'string') {
    const kept = statusWithoutStore(shown, device);
    if (kept !== null) screen.keep(kept);
    return kept !== null && device === 'failed';
  }
  if (!screen.isSameLoad || !keepsEditor(shown, device)) screen.show(device);
  if (isCurrent) return true;
  // A deletion or a restore can land in the last read, before this screen
  // follows the note.
  const now = await readDeviceNote(store, opening);
  if (!screen.hasLeft() && typeof now !== 'string' && now.kind !== device.kind)
    screen.show(now);
  return true;
}
