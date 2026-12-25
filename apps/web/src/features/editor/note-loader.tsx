import {
  PreviewBlock,
  Inline,
  LoadingState,
  Button,
  Notice,
  PageHeader,
  PageRegion,
} from '@tidynotebook/ui';
/**
 * The read that puts one note on the screen, and the states that are not one.
 *
 * Unknown, purged, deleted and unavailable each read as themselves, so an
 * empty note is never the answer to a failed read. The local store answers
 * first, and the generated `getFile` operation answers for a note this device
 * has not received yet.
 *
 * A note that this device holds opens in the commit that leaves the last one.
 * The router makes each navigation a transition, and the loader suspends on
 * the open read of the device (`device-note.ts`), so React keeps the screen a
 * person left until the next note is ready. The header, the tree and the note
 * then change together, and no placeholder shows between two notes.
 *
 * The screen follows the store. A restore brings a deleted note back, and a
 * version of another device replaces the note an idle editor holds. Both make
 * the loader read the note again and mount the editor on what the store now
 * holds. An editor with a working copy of its own is never remounted, so no
 * text of this device can be lost to a read.
 */
import {
  use,
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useLocation, useNavigate } from 'react-router';
import {
  getFile,
  listDeletedFiles,
  type FileRevision,
  type WorkspaceFile,
} from '@tidynotebook/api-client';
import type {
  LocalCachedNote,
  LocalFileSummary,
  LocalStore,
} from '@tidynotebook/sync';
import type { LinkTarget } from '@tidynotebook/editor';
import {
  classifyUrl,
  wikiLinkResolver,
  wikiNotePath,
} from '@tidynotebook/markdown';

import { problemMessage } from '../../app/problem-message.ts';
import { useWorkspace } from '../../app/workspace.ts';
import {
  blockedLinkNotice,
  missingNoteNotice,
  resolveLinkAction,
} from '../../lib/note-link.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { AllNotesAction } from '../../shell/all-notes-action.tsx';
import { displayNoteName } from '../../lib/note-name.ts';
import {
  openExternalLink,
  protocolSaveFailureNotice,
} from '../../lib/open-external-link.ts';
import { useFlushNoteDraftForHandoff } from './note-save-hooks.ts';
import {
  isSameNote,
  noteHoldMs,
  noteLoadStatusFor,
  noteRecoveryFor,
  type NoteLoadIdentity,
  type NoteLoadState,
  type NoteLoadStatus,
} from '../../lib/note-load-state.ts';
import {
  createDeviceOpens,
  keepsEditor,
  readDeviceNote,
  watchDeviceNote,
} from './device-note.ts';
import { NoteEditor } from './note-editor.tsx';
import { DeletedNotePage, PurgedNotePage } from './note-state-pages.tsx';
import { StaleDraftRecovery } from './stale-draft-recovery.tsx';
import { recordTiming } from './timing.ts';
import { useCreateNote } from '../notes/new-note.tsx';

// Each mounted loader owns its Suspense preview across route transitions.
const createNoteOpens = () =>
  createDeviceOpens<LocalStore>(
    async (store, identity) => {
      const startedAt = performance.now();
      const status = await readDeviceNote(store, identity);
      if (typeof status !== 'string')
        recordTiming('notesapp.cached-note-open', startedAt);
      return status;
    },
    () =>
      new Promise<void>((resolve) => {
        window.setTimeout(resolve, noteHoldMs);
      }),
  );

/** The bytes of one base64 value that the contract states. */
function bytesOfBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1)
    bytes[index] = binary.charCodeAt(index);
  return bytes;
}

/**
 * The document that a server read opens. A document of this device wins, and
 * its generation goes with it, so the editor names the one that it opened from
 * in each write.
 */
function openedDocument(
  kept: LocalCachedNote | null,
  head: Pick<FileRevision, 'document' | 'epoch'> | null,
): Pick<
  Extract<NoteLoadStatus, { kind: 'ready' }>,
  'document' | 'unversioned'
> {
  if (kept !== null)
    return { document: kept.document, unversioned: kept.unversioned };
  const served = head?.document ?? null;
  return {
    document:
      served === null
        ? null
        : { bytes: bytesOfBase64(served), epoch: head?.epoch ?? 1 },
  };
}

/** The fields that the navigation gave to the note, or none. */
function routeFieldsOf(state: unknown): Readonly<Record<string, unknown>> {
  return state !== null && typeof state === 'object'
    ? Object.fromEntries(Object.entries(state))
    : {};
}

/** When this device made the note, from the navigation that opened it. */
function noteMadeAt(routeFields: Readonly<Record<string, unknown>>) {
  const at = routeFields['noteMadeAt'];
  return typeof at === 'number' ? at : null;
}

/** What one read of the loader starts from, besides the note. */
type LoadSource = {
  readonly store: LocalStore | null;
  readonly reloadToken: number;
};

/** Writes the note that the server answered to this device. */
async function keepServerNote(
  store: LocalStore,
  { accountId, workspaceId, fileId }: NoteLoadIdentity,
  { head, path, kind }: WorkspaceFile,
): Promise<void> {
  if (head === null || head === undefined) return;
  try {
    await store.cacheServerNote(accountId, workspaceId, {
      fileId,
      path,
      kind: kind === 'attachment' ? 'attachment' : 'note',
      revisionId: head.revisionId,
      digest: head.digest,
      text: head.text ?? '',
      document:
        head.document === null || head.document === undefined
          ? null
          : bytesOfBase64(head.document),
      epoch: head.epoch ?? 1,
    });
  } catch {
    // The note still opens from the answer. A device that could not keep the
    // read reports its failure on the next write.
  }
}

/** The status that shows an editor, or `null` for every other screen. */
function editorStatus(status: NoteLoadStatus) {
  return status.kind === 'ready' && status.recovery === undefined
    ? status
    : null;
}

/** An address that holds no identifier of a note answers 400. */
function refusedRead(code: number, error: unknown): NoteLoadStatus {
  if (code === 410) return { kind: 'purged' };
  if (code === 400) return { kind: 'unknown' };
  return { kind: 'unavailable', message: problemMessage(error) };
}

/**
 * Loads one note and mounts its editor.
 *
 * Unknown, purged, and unavailable notes stay distinct and never render as
 * an empty note. The accepted head text comes from the generated `getFile`
 * operation; local drafts and checkpoints take over once the editor mounts.
 */
export function NoteEditorLoader({
  store,
  accountId,
  workspaceId,
  fileId,
  currentPath = null,
  onMoveToFolder,
  onPublish,
}: {
  readonly store: LocalStore | null;
  readonly accountId: string;
  readonly workspaceId: string;
  readonly fileId: string;
  /** Current list path is presentation only; it never restarts a load. */
  readonly currentPath?: string | null;
  readonly onMoveToFolder?: (() => void) | undefined;
  readonly onPublish?: (() => void) | undefined;
}): ReactNode {
  const { state: workspaceState } = useWorkspace();
  const role =
    workspaceState.status === 'ready'
      ? workspaceState.workspaces.find(
          (item) => item.workspaceId === workspaceId,
        )?.role
      : undefined;

  const navigate = useNavigate();
  const flushDraft = useFlushNoteDraftForHandoff();
  const location = useLocation();
  const identity: NoteLoadIdentity = { accountId, workspaceId, fileId };
  const [deviceOpens] = useState(createNoteOpens);
  const [loadState, setLoadState] = useState<NoteLoadState>(() => ({
    identity,
    status: { kind: 'loading' },
  }));
  // A render of a note that the loader does not hold yet waits for the device.
  // A note that this device holds then renders with its content, and the
  // router keeps the last note on the screen until it does.
  const opened =
    store === null || isSameNote(loadState.identity, identity)
      ? null
      : use(deviceOpens.open(store, identity).held);
  const status = noteLoadStatusFor(loadState, identity, opened);
  useDocumentTitle(
    status.kind === 'ready'
      ? displayNoteName(currentPath ?? status.path)
      : status.kind === 'deleted'
        ? `${displayNoteName(status.path)} is in Trash`
        : status.kind === 'unknown'
          ? 'Note not found'
          : status.kind === 'purged'
            ? 'This note was deleted'
            : status.kind === 'unavailable'
              ? "Can't open this note"
              : 'Loading note',
  );
  const accessReload = useRef(false);
  const setStatus = useCallback(
    (next: NoteLoadStatus): void => {
      if (accessReload.current) {
        accessReload.current = false;
        setGeneration((count) => count + 1);
      }
      setLoadState({
        identity: { accountId, workspaceId, fileId },
        status: next,
      });
    },
    [accountId, workspaceId, fileId],
  );
  // A restore brings a deleted note back, and a new generation of a document
  // cannot join the open editor. The loader then reads the note once more,
  // so the screen follows the store without a page reload. A version of
  // another device joins the open editor instead.
  const [reloadToken, setReloadToken] = useState(0);
  // A refresh keeps a ready editor on screen. Recovery from deletion shows
  // loading while its content is read, so an old deletion notice cannot
  // describe a restore that is already in progress.
  const quietReload = useRef(false);
  const readAgain = useCallback((): void => {
    quietReload.current = true;
    setReloadToken((token) => token + 1);
  }, []);
  // A new generation of the document of the open note cannot join its
  // editor, so the screen reads the note again and mounts one new editor
  // for it. Every other move of the head joins the one editor.
  const [generation, setGeneration] = useState(0);
  const reopen = useCallback((): void => {
    setGeneration((count) => count + 1);
    readAgain();
  }, [readAgain]);
  const statusKind = useRef<NoteLoadStatus['kind']>(status.kind);
  statusKind.current = status.kind;
  const [linkNotice, setLinkNotice] = useState('');
  const reportLinkedNote = useCallback(
    (message: string | null) => setLinkNotice(message ?? ''),
    [],
  );
  const { openOrCreate } = useCreateNote(
    store,
    accountId,
    workspaceId,
    reportLinkedNote,
  );
  const routeFields = routeFieldsOf(location.state);
  const focusText = routeFields['focusNoteText'] === true;
  const selectNameOnFirstFocus =
    focusText && routeFields['selectNoteName'] !== false;

  const canUseLoad = useEffectEvent(
    (source: LocalStore | null, opening: NoteLoadIdentity): boolean =>
      source === store && isSameNote(identity, opening),
  );
  // A recovery screen is not an editor. It must read again after a choice. An
  // editor that a reset froze takes no input, so it cannot stay.
  const revealedEditor = useEffectEvent(() =>
    accessReload.current ? null : editorStatus(status),
  );
  const cancelLoad = useRef<() => void>(() => {});
  // The last read that this loader finished. The same read starts again when
  // the application comes back after a rest, with its editor still here.
  const finished = useRef<(NoteLoadIdentity & LoadSource) | null>(null);
  // A purge also blocks a reload queued before React commits its state.
  const purgedIdentity = useRef<NoteLoadIdentity | null>(null);
  const serverDeletedIdentity = useRef<NoteLoadIdentity | null>(null);
  useEffect(() => {
    const request = new AbortController();
    const opening = { accountId, workspaceId, fileId };
    const stale = (): boolean =>
      request.signal.aborted || !canUseLoad(store, opening);
    let releaseRead: (() => void) | undefined;
    const release = (): void => {
      releaseRead?.();
      releaseRead = undefined;
    };
    cancelLoad.current = () => {
      request.abort();
      release();
    };
    /** Open the note from the device first, then the server, and check Trash for a deleted note. */
    async function load(): Promise<void> {
      const quiet = quietReload.current && statusKind.current === 'ready';
      quietReload.current = false;
      if (
        purgedIdentity.current !== null &&
        isSameNote(purgedIdentity.current, opening)
      ) {
        setStatus({ kind: 'purged' });
        return;
      }
      // Cleanup abandons only this request. Render and effect replay share
      // the read until it is committed or a store change invalidates it.
      if (!quiet && statusKind.current !== 'ready')
        setStatus({ kind: 'loading' });
      if (store !== null) {
        let lease = deviceOpens.acquire(store, opening);
        releaseRead = lease.release;
        let device = await lease.opened.read;
        while (!stale() && deviceOpens.peek(store, opening) !== lease.opened) {
          release();
          lease = deviceOpens.acquire(store, opening);
          releaseRead = lease.release;
          device = await lease.opened.read;
        }
        if (stale()) return;
        const revealed = revealedEditor();
        if (typeof device !== 'string') {
          const again =
            finished.current?.store === store &&
            finished.current.reloadToken === reloadToken &&
            isSameNote(finished.current, opening);
          if (!again || !keepsEditor(revealed, device)) setStatus(device);
          return;
        }
        if (device === 'failed') {
          if (revealed !== null) {
            setLoadState({ identity: opening, status: revealed });
            return;
          }
        }
      }
      // The editor starts from the document of the server, so it reads the
      // text and the document together.
      const result = await getFile({
        path: { workspaceId, fileId },
        query: { content: 'full' },
      });
      if (stale()) return;
      if (result.error !== undefined || result.data === undefined) {
        const code = result.response?.status ?? 0;
        if (code === 404) {
          // A cold snapshot need not hold deleted files. The regular file
          // read also excludes them, so ask the same authorized list as
          // Trash before treating a link as unknown. Keep this read local
          // to the open screen; it must not manufacture a cached document.
          let cursor: string | undefined;
          do {
            const trash = await listDeletedFiles({
              path: { workspaceId },
              query: cursor === undefined ? {} : { cursor },
            });
            if (stale()) return;
            // A restore can reach the device during any page or failed read.
            const current =
              store === null ? null : await readDeviceNote(store, opening);
            if (stale()) return;
            if (current !== null && typeof current !== 'string') {
              serverDeletedIdentity.current = null;
              setStatus(current);
              return;
            }
            if (trash.error !== undefined || trash.data === undefined) {
              setStatus({
                kind: 'unavailable',
                message: problemMessage(trash.error),
              });
              return;
            }
            const deleted = trash.data.files.find(
              (file) => file.fileId === fileId && file.kind === 'note',
            );
            if (deleted !== undefined) {
              serverDeletedIdentity.current = opening;
              setStatus({ kind: 'deleted', path: deleted.path });
              return;
            }
            cursor = trash.data.nextCursor ?? undefined;
          } while (cursor !== undefined);
          serverDeletedIdentity.current = null;
          setStatus({ kind: 'unknown' });
        } else setStatus(refusedRead(code, result.error));
        return;
      }
      // The screen reached this note before the ordered feed reached the
      // store, so this device holds no row for it, or no document for it.
      // Keep the read, so a later save, move, or deletion starts from a local
      // row and the document of the server instead of naming a create
      // precondition for a file the server already has.
      const head = result.data.head;
      if (store !== null) await keepServerNote(store, opening, result.data);
      // The document of the note comes from this device when it holds one,
      // and from the read otherwise. A device that started a document of its
      // own here would hold characters that the server never saw, and joining
      // the two would show the note twice. The kept read gives the text and the
      // document from one moment, as the cached open does, so work that the
      // feed wrote after the server answer never becomes a difference that the
      // open writes back.
      const kept =
        store === null
          ? null
          : await store
              .readCachedNote(accountId, workspaceId, fileId)
              .catch(() => null);
      if (stale()) return;
      const paired =
        kept !== null && !kept.deleted && kept.document !== null ? kept : null;
      const recovery = noteRecoveryFor(kept);
      setStatus({
        kind: 'ready',
        path: result.data.path,
        text: kept?.stale
          ? kept.text
          : (paired?.text ?? result.data.head?.text ?? ''),
        headRevisionId: result.data.headRevisionId,
        acceptedRevisionId: result.data.headRevisionId,
        sequence: kept?.sequence ?? 0,
        ...(recovery === null ? {} : { recovery }),
        ...openedDocument(paired, head ?? null),
      });
    }
    void load()
      .then(() => {
        if (!stale()) finished.current = { ...opening, store, reloadToken };
      })
      .finally(release);
    return () => {
      request.abort();
      release();
    };
  }, [
    store,
    accountId,
    workspaceId,
    fileId,
    reloadToken,
    setStatus,
    deviceOpens,
  ]);

  // Release the read after its result belongs to the committed loader.
  useEffect(() => {
    if (
      store !== null &&
      loadState.status.kind !== 'loading' &&
      isSameNote(loadState.identity, { accountId, workspaceId, fileId })
    )
      deviceOpens.clearPreview(store, loadState.identity);
  }, [store, loadState, accountId, workspaceId, fileId, deviceOpens]);

  // A restore can reach this device while the note screen shows it as deleted.
  // The loader then reads the note again. The open editor keeps its instance,
  // its document, its undo history, and its selection.
  useEffect(() => {
    if (store === null) return;
    const stopReset = store.subscribe((change) => {
      deviceOpens.invalidatePreview(store, change);
      // The deletion ended the live link of the open editor, and the restore
      // can arrive before this screen shows the deletion.
      if (
        change.restored === true &&
        change.accountId === accountId &&
        change.workspaceId === workspaceId &&
        change.fileId === fileId &&
        statusKind.current === 'ready'
      ) {
        reopen();
        return;
      }
      const left = change.kind === 'reset' && change.accessReset !== 'removed';
      const here = change.workspaceId === workspaceId;
      if (!left || !here || change.accountId !== accountId) return;
      accessReload.current = true;
      deviceOpens.forget(store);
      readAgain();
    });
    const stopWatching = watchDeviceNote(
      store,
      { accountId, workspaceId, fileId },
      (cached, fromChange) => {
        if (cached === null) {
          // A restored head can be live while its cached Markdown is absent.
          // The loader can read it from the server; the watcher cannot.
          if (
            statusKind.current === 'deleted' &&
            (fromChange ||
              serverDeletedIdentity.current === null ||
              !isSameNote(serverDeletedIdentity.current, {
                accountId,
                workspaceId,
                fileId,
              }))
          )
            readAgain();
          return;
        }
        if (cached.deleted && statusKind.current === 'ready') {
          setStatus({ kind: 'deleted', path: cached.path });
          return;
        }
        if (!cached.deleted && statusKind.current === 'deleted') readAgain();
      },
      () => {
        purgedIdentity.current = { accountId, workspaceId, fileId };
        cancelLoad.current();
        setStatus({ kind: 'purged' });
      },
    );
    return () => {
      stopReset();
      stopWatching();
    };
  }, [
    deviceOpens,
    store,
    accountId,
    workspaceId,
    fileId,
    setStatus,
    readAgain,
    reopen,
    status.kind,
  ]);

  if (status.kind === 'loading')
    return (
      <PageRegion>
        <LoadingState shape="note" label="Loading note" />
      </PageRegion>
    );
  if (status.kind === 'unknown')
    return (
      <PageRegion>
        <PageHeader
          title="Note not found"
          description="Check the link, or find the note in All notes."
        />
        <Inline as="div">
          <AllNotesAction workspaceId={workspaceId} />
        </Inline>
      </PageRegion>
    );
  if (status.kind === 'purged')
    return (
      <PurgedNotePage
        key={`${accountId}:${workspaceId}:${fileId}`}
        store={store}
        accountId={accountId}
        workspaceId={workspaceId}
        fileId={fileId}
      />
    );
  if (status.kind === 'deleted')
    return (
      <DeletedNotePage
        key={`${accountId}:${workspaceId}:${fileId}`}
        store={store}
        workspaceId={workspaceId}
        fileId={fileId}
        path={status.path}
        onRestored={readAgain}
      />
    );
  if (status.kind === 'unavailable')
    return (
      <PageRegion>
        <PageHeader title="Can't open this note" description={status.message} />
        <Inline gap={2} wrap as="div">
          <Button onClick={readAgain}>Try again</Button>
          <AllNotesAction workspaceId={workspaceId} />
        </Inline>
      </PageRegion>
    );
  if (store === null)
    return (
      <PageRegion>
        <PageHeader title={displayNoteName(status.path)} />
        <p className="text-secondary text-danger" role="alert">
          Editing is unavailable on this device. You can read the saved text.
        </p>
        <PreviewBlock className="max-h-96">{status.text}</PreviewBlock>
      </PageRegion>
    );

  if (status.recovery !== undefined)
    return (
      <StaleDraftRecovery
        key={`${accountId}:${workspaceId}:${fileId}:${status.recovery.workingCopyId}:${status.recovery.acceptedRevisionId}:${status.sequence}`}
        store={store}
        accountId={accountId}
        workspaceId={workspaceId}
        workingCopyId={status.recovery.workingCopyId}
        sequence={status.sequence}
        draftText={status.recovery.draftText}
        localText={status.text}
        acceptedText={status.recovery.acceptedText}
        onResolved={readAgain}
      />
    );

  const activeStore = store;
  return (
    <NoteEditor
      // The revision decides the instance, and not the count of the reads.
      // A read that answers with the revision the editor already holds
      // therefore mounts nothing, so an ask that arrives before the read
      // returns cannot start a round of mounts.
      key={`${fileId}:${status.headRevisionId ?? 'new'}:${String(generation)}`}
      store={store}
      linkNotice={
        linkNotice === '' ? null : (
          <Notice
            tone="info"
            message={linkNotice}
            onDismiss={() => setLinkNotice('')}
          />
        )
      }
      accountId={accountId}
      workspaceId={workspaceId}
      fileId={fileId}
      baseRevisionId={status.headRevisionId}
      initiallyAccepted={status.acceptedRevisionId !== null}
      initialText={status.text}
      readOnly={role === 'viewer'}
      initialDocument={status.document ?? null}
      initiallyUnversioned={status.unversioned}
      initialPath={status.path}
      initialWorkingCopyId={status.workingCopyId}
      initialSequence={status.sequence}
      madeAt={noteMadeAt(routeFields)}
      focusText={focusText}
      selectNameOnFirstFocus={selectNameOnFirstFocus}
      onMoveToFolder={onMoveToFolder}
      onPublish={role === 'owner' || role === 'admin' ? onPublish : undefined}
      onHeadReplaced={reopen}
      onOpenLink={(target: LinkTarget): void => {
        const action =
          target.kind === 'wiki'
            ? target
            : resolveLinkAction(target.target, status.path);
        if (action.kind === 'note-id') {
          setLinkNotice('');
          void navigate(`/w/${workspaceId}/notes/${action.fileId}`);
          return;
        }
        if (action.kind === 'external') {
          setLinkNotice('');
          void openExternalLink(action.url, flushDraft).then((opened) => {
            if (opened === 'save-failed')
              setLinkNotice(protocolSaveFailureNotice);
          });
          return;
        }
        if (action.kind === 'wiki' || action.kind === 'note-path') {
          void (async (): Promise<void> => {
            let files: readonly LocalFileSummary[];
            try {
              files = await activeStore.listLocalFiles(accountId, workspaceId);
            } catch {
              // The link stays where it is and the note stays open. When
              // local storage stopped, the write of the note fails too, and
              // the note states that cause once (`lib/local-write.ts`).
              return;
            }
            const notes = files.filter(
              (file) => file.kind === 'note' && !file.deleted,
            );
            const path =
              action.kind === 'wiki'
                ? wikiLinkResolver(notes.map((note) => note.path))(
                    action.target,
                    status.path,
                  )
                : action.path;
            const found = notes.find((note) => note.path === path);
            if (found === undefined) {
              if (
                action.kind === 'wiki' &&
                role !== undefined &&
                role !== 'viewer'
              ) {
                const missingPath = wikiNotePath(action.target, status.path);
                if (missingPath !== null) {
                  setLinkNotice('');
                  openOrCreate(missingPath);
                  return;
                }
              }
              setLinkNotice(missingNoteNotice);
              return;
            }
            setLinkNotice('');
            void navigate(`/w/${workspaceId}/notes/${found.fileId}`);
          })();
          return;
        }
        if (classifyUrl(target.target, status.path).kind === 'blocked')
          setLinkNotice(blockedLinkNotice);
      }}
    />
  );
}
