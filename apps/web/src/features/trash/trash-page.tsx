import { useDocumentTitle } from '../../shell/document-title.ts';
import {
  Stack,
  Inline,
  Button,
  Dialog,
  DialogBody,
  DialogFooter,
  Menu,
  MoreIcon,
  EmptyState,
  ListRow,
  LoadingState,
  Notice,
  Page,
  pageGroupLabelClassName,
  PageHeader,
} from '@tidynotebook/ui';
/**
 * The trash: the deleted notes of one workspace, with Restore and Delete.
 *
 * Deleting a note writes a tombstone revision, so the note leaves the file
 * tree but keeps its identifier, its content and its history. This screen is
 * the way back. Restore writes one revision on top of that tombstone, on this
 * device when it holds the text, so it needs no connection then. Delete calls the purge operation for that one note, after which nothing can
 * bring it back.
 *
 * A deletion that this device has not sent yet is listed as well. The local
 * store holds it as a tombstone of its own, and merging the two lists means a
 * person sees one trash whether or not the connection is up.
 *
 * Every server action uses a generated operation. There is no handwritten
 * request, URL, or response shape here.
 */
import {
  lazy,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import {
  listDeletedFiles,
  purgeFiles,
  type WorkspaceDeletedFileSummary,
} from '@tidynotebook/api-client';
import { canHoldNotes } from '@tidynotebook/storage-browser';
import type { LocalStore } from '@tidynotebook/sync';
import { useTasks } from '../tasks/use-tasks.ts';
import { generateUUID, type Task } from '@tidynotebook/core';

import { emptyStateIcon } from '../../shell/action-icons.tsx';
import {
  deleteForGood,
  localProblemMessage,
} from '../../lib/delete-for-good.ts';
import { deleteTrashLabel, trashPageGlyph } from '../../lib/delete-label.ts';
import { problemMessage } from '../../app/problem-message.ts';
import { useLocalStore } from '../../app/store.ts';
import { useRequestSync } from '../../app/sync.ts';
import { useSession } from '../../app/session.ts';
import { useWorkspaceRole } from '../../app/workspace.ts';
import { useLocalQuery } from '../../local-query.ts';
import { displayNoteName } from '../../lib/note-name.ts';
import { openToWrite } from '../../lib/open-to-write.ts';
import { folderOf, relativeTime } from '../../lib/relative-time.ts';
import {
  mergeTrash,
  trashListClassName,
  type TrashItem,
} from '../../lib/trash-view.ts';
import { useNow } from '../../shell/now.ts';
import { restoreNote } from './restore-note.ts';
const TaskRefusalNotice = lazy(
  () => import('../tasks/task-refusal-notice.tsx'),
);

/** The permanent deletion that waits for confirmation. */
type TrashConfirmation =
  | { readonly kind: 'one'; readonly fileId: string }
  | {
      readonly kind: 'all';
      readonly entries: { taskId: string; trashToken: string }[];
    }
  | { readonly kind: 'task'; readonly task: Task }
  | null;

/** Reads every page of the deleted notes of one workspace. */
async function loadDeletedFiles(
  workspaceId: string,
): Promise<readonly WorkspaceDeletedFileSummary[]> {
  const files: WorkspaceDeletedFileSummary[] = [];
  let cursor: string | null = null;
  for (;;) {
    const query: { readonly cursor?: string; readonly limit: number } =
      cursor === null ? { limit: 100 } : { cursor, limit: 100 };
    const page = await listDeletedFiles({
      path: { workspaceId },
      query: { ...query },
    });
    if (page.error !== undefined || page.data === undefined)
      throw new Error(problemMessage(page.error));
    files.push(...page.data.files);
    const next: string | null = page.data.nextCursor;
    if (next === null) break;
    cursor = next;
  }
  return files;
}

/** The trash of one workspace. */
export function TrashView(): ReactNode {
  useDocumentTitle('Trash');
  const params = useParams();
  const workspaceId =
    typeof params.workspaceId === 'string' ? params.workspaceId : null;

  const session = useSession();
  const store = useLocalStore();
  const accountId = session.account?.accountId ?? null;

  if (workspaceId === null)
    return (
      <Page>
        <PageHeader title="Trash" />
        <EmptyState
          icon={emptyStateIcon(trashPageGlyph)}
          title="This address names no trash"
          description="Open your notes and choose Trash in the sidebar."
        />
      </Page>
    );
  if (accountId === null)
    return (
      <Page>
        <PageHeader title="Trash" />
        <LoadingState shape="list" rows={4} label="Loading trash" />
      </Page>
    );

  return (
    <TrashList
      store={store.store}
      accountId={accountId}
      workspaceId={workspaceId}
    />
  );
}

/** The listing and the two actions of the trash. */
function TrashList({
  store,
  accountId,
  workspaceId,
}: {
  readonly store: LocalStore | null;
  readonly accountId: string;
  readonly workspaceId: string;
}): ReactNode {
  const role = useWorkspaceRole(workspaceId);
  const taskView = useTasks(workspaceId);
  const deletedTasks = taskView.tasks.filter((task) => task.trashedAt !== null);
  const canPurge = role === 'owner' || role === 'admin';
  const canRestore = role !== 'viewer';

  const navigate = useNavigate();
  const requestSync = useRequestSync();
  const [remote, setRemote] = useState<readonly WorkspaceDeletedFileSummary[]>(
    [],
  );
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<string | null>(null);
  const [outcome, setOutcome] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<TrashConfirmation>(null);
  const [busy, setBusy] = useState(false);
  const [removedFileIds, setRemovedFileIds] = useState<ReadonlySet<string>>(
    new Set(),
  );
  const [generation, setGeneration] = useState(0);
  const loadedWorkspace = useRef<string | null>(null);
  const emptyLocalFiles = useMemo(() => [], []);
  const localFiles = useLocalQuery(
    store,
    accountId,
    workspaceId,
    (activeStore, activeAccount, activeWorkspace) =>
      activeStore.listLocalFiles(activeAccount, activeWorkspace),
    emptyLocalFiles,
    (change) =>
      change.kind === 'draft' ||
      change.kind === 'queue' ||
      change.kind === 'file' ||
      change.kind === 'purge' ||
      change.kind === 'reset',
  );

  // A remote delete, restore, or purge changes which accepted rows belong in
  // Trash. Refresh that server list after the matching local transition. A
  // focus or reconnect also repairs a missed invalidation.
  useEffect(() => {
    if (store === null) return;
    const unsubscribe = store.subscribe((change) => {
      if (
        change.accountId === accountId &&
        change.workspaceId === workspaceId &&
        (change.kind === 'file' || change.kind === 'purge')
      )
        setGeneration((value) => value + 1);
    });
    /** Read Trash again when the window gets focus or the connection returns. */
    const refresh = (): void => setGeneration((value) => value + 1);
    window.addEventListener('focus', refresh);
    window.addEventListener('online', refresh);
    return () => {
      unsubscribe();
      window.removeEventListener('focus', refresh);
      window.removeEventListener('online', refresh);
    };
  }, [store, accountId, workspaceId]);

  useEffect(() => {
    let cancelled = false;
    const firstRead = loadedWorkspace.current !== workspaceId;
    if (firstRead) {
      setLoading(true);
      setRemote([]);
      setRemovedFileIds(new Set());
      setConfirming(null);
    }
    void loadDeletedFiles(workspaceId)
      .then((files) => {
        if (cancelled) return;
        setRemote(files);
        loadedWorkspace.current = workspaceId;
        setFailure(null);
      })
      .catch((reason: unknown) => {
        if (cancelled) return;
        setFailure(
          reason instanceof Error
            ? reason.message
            : 'The trash could not be read.',
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceId, generation]);

  const items = useMemo(
    () => mergeTrash(remote, localFiles.value, removedFileIds),
    [remote, localFiles.value, removedFileIds],
  );
  const now = useNow();
  const [withUnsentText, setWithUnsentText] = useState<ReadonlySet<string>>(
    new Set(),
  );
  useEffect(() => {
    if (store === null) return;
    let cancelled = false;
    const fileIds = items.map((item) => item.fileId);
    void store
      .waitingWords(accountId, workspaceId, fileIds)
      .then((notes) => {
        if (!cancelled)
          setWithUnsentText(new Set(notes.map((note) => note.fileId)));
      })
      // The list stays correct without this detail.
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [store, accountId, workspaceId, items]);

  /** Restore one note and report the result. */
  const restore = (item: TrashItem): void => {
    if (busy) return;
    setBusy(true);
    setFailure(null);
    setOutcome(null);
    void (async (): Promise<void> => {
      const done = await restoreNote(
        { store, accountId, workspaceId },
        item.fileId,
      );
      setBusy(false);
      if (!done.ok) {
        setFailure(done.message);
        return;
      }
      requestSync();
      void navigate(`/w/${workspaceId}/notes/${item.fileId}`, {
        state: openToWrite,
      });
    })();
  };

  /** Delete the confirmed notes permanently and report the result. */
  const deleteForever = (targets: readonly TrashItem[]): void => {
    if (busy) return;
    setConfirming(null);
    setBusy(true);
    setFailure(null);
    setOutcome(null);
    const targetIds = targets.map((item) => item.fileId);
    setRemovedFileIds((current) => new Set([...current, ...targetIds]));
    void (async (): Promise<void> => {
      const result = await deleteForGood(
        { store, holdsNotes: canHoldNotes, accountId, workspaceId },
        targetIds,
        (body) => purgeFiles({ path: { workspaceId }, body }),
      );
      const { deletedIds: purgedSet, refusal } = result;
      const localFailure = localProblemMessage(result);
      const purgeFailure =
        refusal === null ? null : problemMessage(refusal.error);
      setRemote((current) =>
        current.filter((file) => !purgedSet.has(file.fileId)),
      );
      // A target that the server did not purge returns to the list. A purged
      // target stays hidden for this mount, even if an older read finishes
      // after this operation and still contains it.
      setRemovedFileIds((current) => {
        const next = new Set(current);
        for (const fileId of targetIds)
          if (!purgedSet.has(fileId)) next.delete(fileId);
        return next;
      });
      if (localFailure !== null) setFailure(localFailure);
      else if (purgeFailure !== null) setFailure(purgeFailure);
      else if (purgedSet.size !== targetIds.length)
        setFailure(
          'Some notes are not ready to delete. Wait for sync and try again.',
        );
      else
        setOutcome(
          targets.length === 1
            ? `${displayNoteName(targets[0]?.path ?? '')} is deleted.`
            : `${String(targets.length)} notes are deleted.`,
        );
      requestSync();
      setBusy(false);
    })();
  };

  return (
    <Page
      emptyState={
        !loading && deletedTasks.length === 0 && items.length === 0 ? (
          <EmptyState
            icon={emptyStateIcon(trashPageGlyph)}
            title="The trash is empty"
            description="Notes and tasks stay here until you restore them or delete them for good."
          />
        ) : null
      }
    >
      <PageHeader
        title="Trash"
        actionLayout="inline"
        actions={
          (items.length === 0 && deletedTasks.length === 0) ||
          !canPurge ? undefined : (
            <Menu
              label="Trash actions"
              icon={<MoreIcon />}
              items={[
                {
                  id: 'empty',
                  label: 'Empty Trash',
                  danger: true,
                  disabled: busy || items.some((item) => item.pending),
                  onSelect: () =>
                    setConfirming({
                      kind: 'all',
                      entries: deletedTasks.flatMap((task) =>
                        task.trashToken
                          ? [{ taskId: task.id, trashToken: task.trashToken }]
                          : [],
                      ),
                    }),
                },
              ]}
            />
          )
        }
      />
      <Dialog
        open={confirming !== null}
        onClose={() => setConfirming(null)}
        title={
          confirming?.kind === 'all' ? 'Empty Trash?' : `${deleteTrashLabel}?`
        }
        titleId="trash-confirm-title"
        width="small"
        align="center"
      >
        <DialogBody>
          <p className="m-0 text-body text-strong">
            {confirming?.kind === 'all'
              ? `This deletes ${items.length} notes with their versions and ${confirming.entries.length} tasks. You cannot undo this.`
              : confirming?.kind === 'task'
                ? `This deletes ${confirming.task.title}. You cannot undo this.`
                : `"${displayNoteName(items.find((item) => item.fileId === (confirming?.kind === 'one' ? confirming.fileId : ''))?.path ?? '')}" and its versions go for good. You cannot undo this.`}
          </p>
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={() => setConfirming(null)}>
            Cancel
          </Button>
          <Button
            variant="danger"
            disabled={busy}
            onClick={() => {
              if (!confirming) return;
              const target = confirming;
              if (target.kind === 'one') {
                deleteForever(
                  items.filter((item) => item.fileId === target.fileId),
                );
                return;
              }
              const submit = async () => {
                if (target.kind === 'all' && target.entries.length === 0) {
                  deleteForever(items);
                  return;
                }
                if (!store) throw new Error('The local store is unavailable.');
                const ids = {
                  deviceId: store.deviceId,
                  mutationId: generateUUID(),
                };
                if (target.kind === 'task')
                  await store.tasks.enqueue(accountId, workspaceId, {
                    operation: 'purgeTask',
                    taskId: target.task.id,
                    body: { ...ids, seenRevision: target.task.revision },
                  });
                else
                  await store.tasks.enqueue(accountId, workspaceId, {
                    operation: 'emptyTaskTrash',
                    body: { ...ids, entries: target.entries },
                  });
                setConfirming(null);
                if (target.kind === 'all' && items.length) deleteForever(items);
              };
              void submit().catch(() =>
                setFailure('Trash could not be emptied. Try again.'),
              );
            }}
          >
            {confirming?.kind === 'all' ? 'Empty Trash' : deleteTrashLabel}
          </Button>
        </DialogFooter>
      </Dialog>
      <Stack
        gap={4}
        as="div"
        hidden={
          !loading &&
          deletedTasks.length === 0 &&
          items.length === 0 &&
          failure === null &&
          taskView.refused === 0 &&
          outcome === null
        }
      >
        {outcome === null ? null : (
          <p className="sr-only" role="status" aria-live="polite">
            {outcome}
          </p>
        )}
        {failure === null ? null : <Notice tone="problem" message={failure} />}
        {taskView.refused > 0 && (
          <Suspense fallback={null}>
            <TaskRefusalNotice
              workspaceId={workspaceId}
              count={taskView.refused}
            />
          </Suspense>
        )}
        {loading ? (
          <LoadingState shape="list" rows={4} label="Loading trash" />
        ) : items.length === 0 ? null : (
          <section aria-labelledby="trash-heading">
            <h2 className={pageGroupLabelClassName()} id="trash-heading">
              Deleted notes
            </h2>
            <ul className={trashListClassName}>
              {items.map((item) => {
                const name = displayNoteName(item.path);
                const folder = folderOf(item.path);
                const when =
                  item.deletedAt === null
                    ? ''
                    : relativeTime(item.deletedAt, now);
                const where = folder === null ? 'All notes' : folder;
                const parts = [where];
                if (when !== '') parts.push(`deleted ${when}`);
                if (item.pending) parts.push('waiting to go up');
                const hasUnsentText = withUnsentText.has(item.fileId);
                if (hasUnsentText)
                  parts.push('this device has text that was not sent');
                const title =
                  folder === null ? name : name.slice(folder.length + 1);
                return (
                  <ListRow contentEdge key={item.fileId} className="">
                    <div className="min-w-0 flex-1">
                      <p className="m-0 line-clamp-2 break-words text-body text-strong lg:line-clamp-1">
                        {hasUnsentText ? (
                          <Link to={`/w/${workspaceId}/notes/${item.fileId}`}>
                            {title}
                          </Link>
                        ) : (
                          title
                        )}
                      </p>
                      <p className="m-0 break-words text-secondary text-muted">
                        {parts.join(' \u00b7 ')}
                      </p>
                    </div>
                    <Inline
                      gap={2}
                      align="center"
                      as="div"
                      className="shrink-0"
                    >
                      {canRestore ? (
                        <Button
                          variant="secondary"
                          size="compact"
                          compact
                          disabled={busy}
                          label={`Restore ${name}`}
                          onClick={() => restore(item)}
                        >
                          Restore
                        </Button>
                      ) : null}
                      {canPurge ? (
                        <Menu
                          label={`Actions for ${name}`}
                          icon={<MoreIcon />}
                          items={[
                            {
                              id: 'restore',
                              label: 'Restore',
                              disabled: busy,
                              onSelect: () => restore(item),
                            },
                            {
                              id: 'delete',
                              label: deleteTrashLabel,
                              danger: true,
                              disabled: busy || item.pending,
                              onSelect: () =>
                                setConfirming({
                                  kind: 'one',
                                  fileId: item.fileId,
                                }),
                            },
                          ]}
                        />
                      ) : null}
                    </Inline>
                  </ListRow>
                );
              })}
            </ul>
          </section>
        )}
        {deletedTasks.length > 0 && (
          <section aria-label="Deleted tasks">
            <h2 className={pageGroupLabelClassName()}>Deleted tasks</h2>
            <ul className={trashListClassName}>
              {deletedTasks.map((task) => (
                <ListRow contentEdge key={task.id}>
                  <span className="min-w-0 flex-1 truncate">{task.title}</span>
                  {canRestore && (
                    <Button
                      variant="ghost"
                      size="compact"
                      onClick={() => {
                        if (store)
                          void store.tasks
                            .enqueue(accountId, workspaceId, {
                              operation: 'restoreTask',
                              taskId: task.id,
                              body: {
                                deviceId: store.deviceId,
                                mutationId: generateUUID(),
                                seenRevision: task.revision,
                              },
                            })
                            .catch(() =>
                              setFailure('The task could not be restored.'),
                            );
                      }}
                    >
                      Restore
                    </Button>
                  )}
                  {canPurge && (
                    <Button
                      variant="ghost"
                      tone="danger"
                      size="compact"
                      onClick={() => setConfirming({ kind: 'task', task })}
                    >
                      {deleteTrashLabel}
                    </Button>
                  )}
                </ListRow>
              ))}
            </ul>
          </section>
        )}
      </Stack>
    </Page>
  );
}
