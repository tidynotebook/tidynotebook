import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import {
  Button,
  CloseIcon,
  FrameNotices,
  IconButton,
  Notice,
} from '@tidynotebook/ui';
import { useSyncSession } from '../app/sync.ts';
import type { useWorkspaceSync } from '../app/workspace-sync.ts';
import { useNoteActions } from '../features/editor/note-actions-context.ts';
import {
  useFlushNoteDraft,
  useNoteSaveFact,
} from '../features/editor/note-save-context.ts';
import { useOnline } from '../features/editor/use-online.ts';
import { taskWordsWait } from '../features/tasks/coming-task.ts';
import { planActionPath } from '../lib/hosted-plan.ts';
import { syncStateIsQuiet } from '../lib/sync-state.ts';
import { pageInput } from '../pwa/input-hold.ts';
import { describeStorageFailure } from '../pwa/lifecycle.ts';
import { storeAndHold, UpdateFailedError } from '../pwa/store-text.ts';
import { usePersistentStorage } from './use-persistent-storage.ts';
import { UpdateNotice } from './update-notice.tsx';
import type { ShellFrameModel } from './use-shell-frame.ts';

const TrialNotice = lazy(async () => ({
  default: (await import('../features/accounts/trial-notice.tsx')).TrialNotice,
}));

const SharedItemNotice = lazy(async () => ({
  default: (await import('./shared-item-notice.tsx')).SharedItemNotice,
}));

const ImageNotice = lazy(async () => ({
  default: (await import('./image-notice.tsx')).ImageNotice,
}));

/** Whether this session already created one version of any note. */
function useSavedOnce(): boolean {
  const saved = useNoteSaveFact((report) => report?.lastSavedAt != null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (saved) setSeen(true);
  }, [saved]);
  return seen;
}

/** A failure, with the one action that answers it. */
function FailureNotice({
  message,
  action,
  run,
}: {
  readonly message: string;
  readonly action: string;
  readonly run: () => void;
}) {
  return (
    <Notice tone="problem" message={message}>
      <Button variant="secondary" size="compact" onClick={run}>
        {action}
      </Button>
    </Notice>
  );
}

/** Offers the reload that starts the sync, after each typed word is stored. */
function SyncNotLoadedNotice({
  onFlushDrafts,
}: {
  readonly onFlushDrafts: () => Promise<void>;
}) {
  const [problem, setProblem] = useState<string | null>(null);
  const reload = async (): Promise<void> => {
    try {
      await storeAndHold({
        input: pageInput(taskWordsWait),
        flushDrafts: onFlushDrafts,
      });
      window.location.reload();
    } catch (failure) {
      setProblem(
        failure instanceof UpdateFailedError
          ? failure.message
          : describeStorageFailure(failure),
      );
    }
  };
  return (
    <FailureNotice
      message={
        problem ??
        'Sync did not load. Your work is on this device. Reload to send it.'
      }
      action="Reload"
      run={() => void reload()}
    />
  );
}

/** What the browser does with the notes that only this device holds. */
function StorageNotice({
  frame,
  sync,
  noteOpen,
}: {
  readonly frame: ShellFrameModel;
  readonly sync: ReturnType<typeof useWorkspaceSync>;
  readonly noteOpen: boolean;
}) {
  const online = useOnline();
  // Work that the server does not have yet: a note made on this device, or a
  // save the server has not accepted. It can go up while the device is
  // online and sync runs, so only then is it not at risk.
  const { notice, close } = usePersistentStorage({
    afterFirstSave: useSavedOnce(),
    unsentWork: frame.files.notes.some((note) => note.localOnly || note.unsent),
    sending: online && syncStateIsQuiet(sync.state),
  });
  // The browser answers after the first save of a note. The notice would then
  // move the text of that note, so it waits for the next page.
  if (notice.kind === 'quiet')
    return noteOpen ? null : (
      <Notice tone="info" message={notice.message} compact>
        <IconButton
          glyph={<CloseIcon />}
          label="Dismiss offline storage notice"
          onClick={close}
        />
      </Notice>
    );
  return notice.kind === 'at-risk' ? (
    <Notice tone="problem" message={notice.message} />
  ) : null;
}

/** The notices of the application, above the page. */
export function ApplicationNotices({
  frame,
  sync,
}: {
  readonly frame: ShellFrameModel;
  readonly sync: ReturnType<typeof useWorkspaceSync>;
}): ReactNode {
  const { session, theme, portal, palette, shortcuts } = frame;
  const syncSession = useSyncSession();
  const flushNoteDraft = useFlushNoteDraft();
  const noteOpen = useNoteActions() !== null && frame.page === 'note';
  const trial = session.account?.controls.trialState ?? 'none';
  return (
    <FrameNotices note={noteOpen}>
      {trial !== 'none' && (
        <Suspense fallback={null}>
          <TrialNotice />
        </Suspense>
      )}
      {portal.error !== '' && (
        <FailureNotice
          message={portal.error}
          action="Try again"
          run={() => void portal.open(planActionPath('upgrade'), true)}
        />
      )}
      <UpdateNotice
        store={frame.store}
        ownerId={syncSession.ownerId}
        required={sync.state.kind === 'update-required'}
        onFlushDrafts={flushNoteDraft}
        onStopQueue={syncSession.stop}
      />
      {sync.state.kind === 'not-loaded' && (
        <SyncNotLoadedNotice onFlushDrafts={flushNoteDraft} />
      )}
      <Suspense fallback={null}>
        <SharedItemNotice frame={frame} />
      </Suspense>
      {frame.store !== null && frame.accountId !== null && (
        <Suspense fallback={null}>
          <ImageNotice
            store={frame.store}
            accountId={frame.accountId}
            notes={frame.files.notes}
          />
        </Suspense>
      )}
      {session.error !== null && <Notice tone="info" message={session.error} />}
      {theme.syncError !== null && (
        <Notice tone="info" message={theme.syncError} />
      )}
      {palette.failed && (
        <FailureNotice
          message="Search did not load. The words that you type are kept for it. Try again, or press Escape to stop."
          action="Try again"
          run={palette.request}
        />
      )}
      {shortcuts.failed && (
        <FailureNotice
          message="The list of keyboard shortcuts did not load. Close this message or press Escape to go on with your work."
          action="Close"
          run={shortcuts.dismissFailure}
        />
      )}
      <StorageNotice frame={frame} sync={sync} noteOpen={noteOpen} />
    </FrameNotices>
  );
}
