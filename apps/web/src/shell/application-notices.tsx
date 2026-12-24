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
import { planActionPath } from '../lib/hosted-plan.ts';
import { syncStateIsQuiet } from '../lib/sync-state.ts';
import { sharePath } from '../pwa/app-entries.ts';
import { UpdateNotice } from './pwa-notices.tsx';
import { useSharedItemWaits } from './use-shared-item-waits.ts';
import { usePersistentStorage } from './use-persistent-storage.ts';
import type { ShellFrameModel } from './use-shell-frame.ts';

const TrialNotice = lazy(async () => ({
  default: (await import('../features/accounts/trial-notice.tsx')).TrialNotice,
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

/** What the browser does with the notes that only this device holds. */
function StorageNotice({
  frame,
  sync,
}: {
  readonly frame: ShellFrameModel;
  readonly sync: ReturnType<typeof useWorkspaceSync>;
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
  if (notice.kind === 'quiet')
    return (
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
  const noteOpen = useNoteActions() !== null;
  const trial = session.account?.controls.trialState ?? 'none';
  const sharedItemWaits = useSharedItemWaits(frame.page);
  return (
    <FrameNotices note={frame.page === 'note' && noteOpen}>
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
      {sharedItemWaits && (
        <Notice message="A shared item waits on this device.">
          <Button
            variant="secondary"
            size="compact"
            onClick={() => frame.go(`/w/${frame.workspaceId}${sharePath}`)}
          >
            Open
          </Button>
        </Notice>
      )}
      {session.error !== null && <Notice tone="info" message={session.error} />}
      {theme.syncError !== null && (
        <Notice tone="info" message={theme.syncError} />
      )}
      {palette.failed && (
        <FailureNotice
          message="Search did not load. Try again."
          action="Try again"
          run={palette.request}
        />
      )}
      {shortcuts.failed && (
        <FailureNotice
          message="The list of keyboard shortcuts did not load. Check the connection, then try again."
          action="Close"
          run={shortcuts.dismissFailure}
        />
      )}
      <StorageNotice frame={frame} sync={sync} />
    </FrameNotices>
  );
}
