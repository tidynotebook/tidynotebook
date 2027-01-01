import type { LocalCachedNote, NoteDocument } from '@tidynotebook/sync';

/** The saved version against which an older draft needs a choice. */
export type NoteRecovery = {
  readonly workingCopyId: string;
  readonly draftText: string;
  readonly acceptedText: string;
  readonly acceptedRevisionId: string;
};

/** Keeps recovery choices bound to a readable saved version and local draft. */
export function noteRecoveryFor(
  note: LocalCachedNote | null,
): NoteRecovery | null {
  if (
    note === null ||
    !note.stale ||
    note.deleted ||
    note.workingCopyId === undefined ||
    note.acceptedText === null ||
    note.acceptedRevisionId === null
  )
    return null;
  return {
    workingCopyId: note.workingCopyId,
    draftText: note.draftText ?? note.text,
    acceptedText: note.acceptedText,
    acceptedRevisionId: note.acceptedRevisionId,
  };
}

/** The identity of the note that one loader result describes. */
export type NoteLoadIdentity = {
  readonly accountId: string;
  readonly workspaceId: string;
  readonly fileId: string;
};

/** The loading states of one note before its editor mounts. */
export type NoteLoadStatus =
  | { readonly kind: 'loading' }
  | { readonly kind: 'unknown' }
  | { readonly kind: 'purged' }
  | { readonly kind: 'deleted'; readonly path: string }
  | { readonly kind: 'unavailable'; readonly message: string }
  | {
      readonly kind: 'ready';
      readonly path: string;
      readonly text: string;
      readonly headRevisionId: string | null;
      readonly acceptedRevisionId: string | null;
      /** Whether a restore of this device did not reach the server yet. */
      readonly awaitsRestore?: boolean | undefined;
      readonly workingCopyId?: string | undefined;
      readonly sequence: number;
      /** An older local draft needs a choice before an editor can save it. */
      readonly recovery?: NoteRecovery | undefined;
      /**
       * The document of the note on this device with its generation, or
       * `null` when this device holds none yet. The editor binds to it, and
       * each of its writes names the generation.
       */
      readonly document?: NoteDocument | null | undefined;
      /**
       * Whether the document holds work that no version holds. Absent when
       * the document did not come from this device.
       */
      readonly unversioned?: boolean | undefined;
      /**
       * Whether the server answered before the store of this device opened. A
       * draft on this device is then unknown, so an editor waits for the read
       * of the store.
       */
      readonly isPreview?: boolean | undefined;
    };

type ReadyStatus = Extract<NoteLoadStatus, { kind: 'ready' }>;

/** The status that shows an editor, or `null` for every other screen. */
export const editorStatus = (status: NoteLoadStatus): ReadyStatus | null =>
  status.kind === 'ready' && status.recovery === undefined ? status : null;

/**
 * What the screen shows when the store cannot give the note: the open editor
 * stays, and the answer that came before the store opened gets one.
 */
export const statusWithoutStore = (
  shown: ReadyStatus | null,
  read: 'missing' | 'failed',
): ReadyStatus | null =>
  shown !== null && (read === 'failed' || shown.isPreview === true)
    ? { ...shown, isPreview: false }
    : null;

/** How long the text of the server shows alone before the page says why. */
export const editorWaitMs = 5000;

/**
 * What the page says while it shows the text of the server alone.
 *
 * The store and the note open in a moment on most devices, so nothing shows at
 * first. A read that takes long gets no editor from the server text, because
 * this device can hold a draft with words or a name that only the read shows.
 */
export function savedTextNotice(facts: {
  readonly isStoreOpen: boolean;
  readonly isStoreFailed: boolean;
  /** Whether the text shows alone for longer than `editorWaitMs`. */
  readonly isLate: boolean;
}): 'opening' | 'unavailable' | null {
  if (facts.isStoreOpen) return facts.isLate ? 'opening' : null;
  return facts.isStoreFailed || facts.isLate ? 'unavailable' : null;
}

/** A loader result and the note that owns it. */
export type NoteLoadState = {
  readonly identity: NoteLoadIdentity;
  readonly status: NoteLoadStatus;
};

/** Whether two loader identities name the same note in the same scope. */
export function isSameNote(
  first: NoteLoadIdentity,
  second: NoteLoadIdentity,
): boolean {
  return (
    first.accountId === second.accountId &&
    first.workspaceId === second.workspaceId &&
    first.fileId === second.fileId
  );
}

/**
 * What the open read of this device answered for a note.
 *
 * A status is a note that the device can show. `server` is a note that only
 * the server read can open, and `slow` is a read that outlasted the hold.
 */
export type DeviceOpen = NoteLoadStatus | 'server' | 'slow';

/**
 * How long a navigation holds the screen a person left while the next note
 * is read from this device.
 *
 * A read of the device ends well inside it, so the next note replaces the
 * last one with no placeholder between them. A read that lasts longer shows
 * the placeholder, so a click never waits without an answer. The value is
 * the common bound below which a wait needs no indicator.
 */
export const noteHoldMs = 300;

/**
 * Gives a loader result only to the note that owns it.
 *
 * The first render of a note has no loader result yet. It shows what the open
 * read of this device answered, so a note that this device holds opens with
 * its content and never as loading. A note that only the server can open, or
 * a read that outlasted the hold, shows the loading state.
 */
export function noteLoadStatusFor(
  state: NoteLoadState,
  identity: NoteLoadIdentity,
  opened: DeviceOpen | null,
): NoteLoadStatus {
  if (isSameNote(state.identity, identity)) return state.status;
  if (opened === null || opened === 'server' || opened === 'slow')
    return { kind: 'loading' };
  return opened;
}

/**
 * Whether a note that this device holds can open from the device alone.
 *
 * The editor binds to the document of the note. A note that the server holds
 * and whose document this device lacks opens from the server read instead,
 * which brings the document, because an editor bound to a document of its own
 * would start that note from Markdown on this device. A note with no accepted
 * head is one that only this device holds, even when it has a local version,
 * and it starts its own document.
 */
export function opensFromDevice(
  document: Uint8Array | null,
  acceptedHeadRevisionId: string | null,
): boolean {
  return document !== null || acceptedHeadRevisionId === null;
}
