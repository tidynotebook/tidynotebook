/**
 * What one connected app changed in the notes of the person, with Undo.
 *
 * The page covers each workspace of the account, because the access of an app
 * does. An undo writes a new version and removes none, so version history has
 * the way back from an undo too. Tasks have no versions, so they are not here.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useParams } from 'react-router';
import {
  Button,
  Dialog,
  DialogBody,
  DialogFooter,
  EmptyState,
  focusOutline,
  HistoryIcon,
  Inline,
  LoadingState,
  Notice,
  Page,
  PageHeader,
  pageGroupLabelClassName,
  pageListClassName,
  Stack,
} from '@tidynotebook/ui';
import { useWorkspace } from '../../app/workspace.ts';
import { appRuns, runState, type AppRun } from '../../lib/app-changes.ts';
import { appChangesTitle } from '../../lib/connected-apps.ts';
import {
  clockOf,
  historyDays,
  type HistoryDay,
} from '../../lib/history-times.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { useNow } from '../../shell/now.ts';
import { useOnline } from '../editor/use-online.ts';
import { RunRow } from './run-row.tsx';
import { useAppChanges, type AppList } from './use-app-changes.ts';

const headingId = (day: HistoryDay): string => `app-changes-${day.key}`;

export function AppChangesView(): ReactNode {
  useDocumentTitle(appChangesTitle);
  const { grantId = '' } = useParams();
  const changes = useAppChanges(grantId);
  const { list, gone, failure, reading } = changes;
  if (list !== null && !gone)
    return <AppChangeList {...changes} list={list} key={grantId} />;
  return (
    <Page>
      <PageHeader title={appChangesTitle} />
      {gone ? (
        <EmptyState
          icon={<HistoryIcon size={20} />}
          title="This app has no access"
          description="The list of its changes went away with its access. Each note keeps its version history."
        />
      ) : failure === '' ? (
        <LoadingState shape="list" rows={5} label="Loading changes" />
      ) : (
        <Notice tone="problem" message={failure}>
          <Button
            variant="secondary"
            size="compact"
            disabled={reading}
            onClick={changes.readFirst}
          >
            Try again
          </Button>
        </Notice>
      )}
    </Page>
  );
}

function AppChangeList({
  list,
  failure,
  notice,
  reading,
  busy,
  undo,
  readMore,
}: Omit<ReturnType<typeof useAppChanges>, 'list'> & {
  readonly list: AppList;
}): ReactNode {
  const [openId, setOpenId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<readonly AppRun[] | null>(null);
  const now = useNow();
  const online = useOnline();
  const { state } = useWorkspace();
  const workspaces = state.status === 'ready' ? state.workspaces : [];
  const runs = appRuns(list.changes);
  const runById = new Map(runs.map((run) => [run.newest.revisionId, run]));
  const days = historyDays(
    runs.map(({ newest }) => ({ id: newest.revisionId, instant: newest.at })),
    now,
  );
  const workspaceOf = (run: AppRun) =>
    workspaces.find((held) => held.workspaceId === run.newest.workspaceId);
  const undoable = (run: AppRun): boolean =>
    runState(run, list.carried) === 'ready' &&
    workspaceOf(run)?.role !== 'viewer';
  const disabled = busy || !online;
  const messages = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (failure !== '') messages.current?.scrollIntoView({ block: 'nearest' });
  }, [failure]);

  return (
    <Page
      emptyState={
        runs.length === 0 && list.nextCursor === null ? (
          <EmptyState
            icon={<HistoryIcon size={20} />}
            title="No changes yet"
            description="When this app changes a note for you, the change shows here. You can then see it and undo it."
          />
        ) : null
      }
      sections={days.map((day) => ({ id: headingId(day), title: day.label }))}
    >
      <PageHeader
        title={appChangesTitle}
        description={`What the app that calls itself “${list.name}” changed in your notes. Undo puts a note back as it was before.`}
      />
      <Stack gap={4} as="div">
        <div
          ref={messages}
          tabIndex={-1}
          aria-label="Result"
          className={focusOutline}
        >
          {notice === '' ? null : <Notice tone="success" message={notice} />}
          {failure === '' ? null : <Notice tone="problem" message={failure} />}
          {online ? null : (
            <Notice tone="info" message="Connect to undo a change." />
          )}
        </div>
        {days.map((day) => {
          const rows = day.rows.flatMap(({ id }) => runById.get(id) ?? []);
          const ready = rows.filter(undoable);
          return (
            <section key={day.key} aria-labelledby={headingId(day)}>
              <Inline gap={2} align="center" justify="between">
                <h2 className={pageGroupLabelClassName()} id={headingId(day)}>
                  {day.label}
                </h2>
                {ready.length < 2 ? null : (
                  <Button
                    variant="ghost"
                    size="compact"
                    disabled={disabled}
                    label={`Undo all changes, ${day.label}`}
                    onClick={() => setConfirming(ready)}
                  >
                    Undo all
                  </Button>
                )}
              </Inline>
              <ol className={pageListClassName()}>
                {rows.map((run) => {
                  const id = run.newest.revisionId;
                  return (
                    <RunRow
                      key={id}
                      run={run}
                      time={clockOf(Date.parse(run.newest.at), false)}
                      workspaceName={
                        workspaces.length > 1
                          ? (workspaceOf(run)?.name ?? null)
                          : null
                      }
                      state={runState(run, list.carried)}
                      undoable={undoable(run)}
                      disabled={disabled}
                      open={id === openId}
                      onToggle={() => setOpenId(id === openId ? null : id)}
                      onUndo={() => {
                        void undo([run]);
                      }}
                    />
                  );
                })}
              </ol>
            </section>
          );
        })}
        {list.nextCursor === null ? null : (
          <div>
            <Button
              variant="secondary"
              size="compact"
              disabled={reading || busy}
              onClick={readMore}
            >
              {reading ? 'Loading older changes' : 'Show older changes'}
            </Button>
          </div>
        )}
      </Stack>
      <UndoAllDialog
        count={confirming?.length ?? null}
        onClose={() => setConfirming(null)}
        onConfirm={() => {
          setConfirming(null);
          if (confirming !== null)
            void undo(confirming).then(() => messages.current?.focus());
        }}
      />
    </Page>
  );
}

function UndoAllDialog({
  count,
  onClose,
  onConfirm,
}: {
  /** The number of rows, or null while the dialog is closed. */
  readonly count: number | null;
  readonly onClose: () => void;
  readonly onConfirm: () => void;
}): ReactNode {
  return (
    <Dialog
      open={count !== null}
      onClose={onClose}
      title="Undo all changes?"
      titleId="undo-app-changes-title"
      width="small"
    >
      <DialogBody>
        <p className="m-0 text-body text-strong">
          {`This undoes ${String(count ?? 0)} changes of this day. A note that the app created goes to Trash. Version history keeps each version.`}
        </p>
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button variant="primary" onClick={onConfirm}>
          Undo all
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
