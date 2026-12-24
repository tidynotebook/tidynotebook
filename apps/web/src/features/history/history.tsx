import { useDocumentTitle } from '../../shell/document-title.ts';
import {
  PreviewBlock,
  Stack,
  Inset,
  Inline,
  Badge,
  Button,
  ChevronDownIcon,
  ChevronRightIcon,
  EmptyState,
  HistoryIcon,
  ListRow,
  LoadingState,
  Notice,
  PresenceAvatar,
  Page,
  pageGroupLabelClassName,
  PageHeader,
  pageListClassName,
  rowClassName,
  tabClassName,
  usePhonePicker,
} from '@tidynotebook/ui';
/**
 * The history of one note: a timeline of versions, with one way back.
 *
 * The versions group by day, and every row says when the version was saved
 * and how many lines it added and removed. A row shows the seconds when another
 * row of its day falls in the same minute, so two rows never read the same.
 * Restore is available for older versions. On a phone, open the row to reach
 * it. Opening a row shows two views of the version: the lines that changed
 * between it and the current text, and a preview of the version as the note
 * surface draws it.
 *
 * Opening the history never changes the text on this device. Restore writes
 * one new version on top of the newest one and records where it came from;
 * it never rewinds the history and never touches a draft or a queued save.
 * Restore brings back the text of the version and keeps the current name.
 *
 * An image file has no line comparison, so a row of an image shows the
 * picture of that version instead.
 *
 * Every server action uses a generated operation. There is no handwritten
 * request, URL, or response shape here.
 */
import {
  Fragment,
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { useParams } from 'react-router';
import {
  getFile,
  getRevision,
  listHistory,
  restoreRevision,
  type HistoryRevisionItem,
} from '@tidynotebook/api-client';
import { generateUUID, workspacePresenceColor } from '@tidynotebook/core';
import type { DiffHunk, LineChangeCount } from '@tidynotebook/editor';
import type { LocalStore } from '@tidynotebook/sync';

import { problemMessage } from '../../app/problem-message.ts';
import { useLocalStore } from '../../app/store.ts';
import { useRequestSync } from '../../app/sync.ts';
import { useSession } from '../../app/session.ts';
import { useWorkspaceRole } from '../../app/workspace.ts';
import {
  loadAttachmentBinary,
  type LoadedAttachment,
} from '../../lib/attachment-content.ts';
import { connectedAppName } from '../../lib/connected-apps.ts';
import { initialOf } from '../../lib/initial.ts';
import { displayNoteName } from '../../lib/note-name.ts';
import {
  requestDiff,
  requestDiffSeries,
  type DiffPair,
} from './diff-worker.ts';
import {
  controlsWhenShown,
  currentVersionText,
  rowChangeOf,
  rowReading,
} from '../../lib/history-rows.ts';
import { countDiffRows, diffBlocks } from '../../lib/diff-rows.ts';
import { headAfterChangeset } from '../../lib/history-head.ts';
import { historyDays, savedAtLabel } from '../../lib/history-times.ts';
import { InlineDiff } from './inline-diff.tsx';
import {
  attachmentPreviewFailedMessage,
  attachmentPreviewView,
  idleAttachmentPreview,
  type AttachmentPreview,
} from './attachment-preview.ts';
import { useOnline } from '../editor/use-online.ts';
import { useNow } from '../../shell/now.ts';

/** How many history entries one page requests. */
const historyPageSize = 50;

/**
 * The preview of a version, which loads the editor only when a person opens
 * it, so the history screen itself never waits for the editor code.
 */
const VersionPreview = lazy(() => import('./version-preview.tsx'));

/** The two views of one opened version. */
type RevisionView = 'changes' | 'preview';

/** The words of each view, as its tab reads. */
const revisionViewLabels: Readonly<Record<RevisionView, string>> = {
  changes: 'Changes',
  preview: 'Preview',
};

/** The loaded file head behind the history. */
type FileHead =
  | { readonly status: 'loading' }
  | { readonly status: 'error'; readonly message: string }
  | { readonly status: 'purged' }
  | { readonly status: 'unknown' }
  | {
      readonly status: 'ready';
      readonly path: string;
      readonly kind: 'note' | 'attachment';
      readonly headRevisionId: string | null;
      readonly headText: string;
    };

/** The state of the selected revision detail. */
type RevisionDetail =
  | { readonly status: 'loading' }
  | { readonly status: 'error'; readonly message: string }
  | {
      readonly status: 'ready';
      readonly item: HistoryRevisionItem;
      readonly text: string;
    };

/** The state of the inline comparison. */
type DiffState =
  | { readonly status: 'idle' }
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly hunks: readonly DiffHunk[] }
  | { readonly status: 'limit' }
  | { readonly status: 'error'; readonly message: string };

/**
 * The history of one file.
 *
 * Route params name the workspace and the file. Session and store come from
 * the application providers, so this screen remounts cleanly when the account
 * changes.
 */
export function HistoryView(): ReactNode {
  useDocumentTitle('Version history');
  const params = useParams();
  const workspaceId =
    typeof params.workspaceId === 'string' ? params.workspaceId : null;
  const fileId = typeof params.fileId === 'string' ? params.fileId : null;
  const session = useSession();
  const store = useLocalStore();

  if (workspaceId === null || fileId === null)
    return (
      <HistoryNotice
        title="This address names no history"
        description="Open a note and choose History in its menu."
      />
    );
  const accountId = session.account?.accountId ?? null;
  if (accountId === null)
    return (
      <Page>
        <PageHeader title="Version history" />
        <LoadingState shape="list" rows={5} label="Loading history" />
      </Page>
    );
  return (
    <HistoryDetail
      store={store.store}
      accountId={accountId}
      workspaceId={workspaceId}
      fileId={fileId}
    />
  );
}

/** One message screen of the history. Its header holds the way back. */
function HistoryNotice({
  title,
  description,
}: {
  readonly title: string;
  readonly description: string;
}): ReactNode {
  return (
    <Page>
      <PageHeader title="Version history" />
      <EmptyState
        icon={<HistoryIcon size={20} />}
        title={title}
        description={description}
      />
    </Page>
  );
}

/** Loads the file head and the server version pages of one file. */
function HistoryDetail({
  store,
  accountId,
  workspaceId,
  fileId,
}: {
  readonly store: LocalStore | null;
  readonly accountId: string;
  readonly workspaceId: string;
  readonly fileId: string;
}): ReactNode {
  const readOnly = useWorkspaceRole(workspaceId) === 'viewer';
  const phone = usePhonePicker();
  // Every row of the list states how long ago its version was written, so the
  // screen takes the instant as a value that moves and not as one reading of
  // the clock. The early returns below stand between this line and the rows.
  const now = useNow();
  const online = useOnline();
  const requestSync = useRequestSync();
  const [head, setHead] = useState<FileHead>({ status: 'loading' });
  const [items, setItems] = useState<readonly HistoryRevisionItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<RevisionDetail | null>(null);
  const [diff, setDiff] = useState<DiffState>({ status: 'idle' });
  const [counts, setCounts] = useState<ReadonlyMap<string, LineChangeCount>>(
    new Map(),
  );
  const [actionMessage, setActionMessage] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<AttachmentPreview>(
    idleAttachmentPreview,
  );
  // The loaded object lives beside the state, because only it can revoke its
  // own address and the state is a plain value that a test can hold.
  const loadedRef = useRef<LoadedAttachment | null>(null);
  const generationRef = useRef(0);

  /** Reads the head of the file as the server holds it now. */
  const readHead = useCallback(async (): Promise<FileHead> => {
    // History shows the text of the head and no document.
    const result = await getFile({
      path: { workspaceId, fileId },
      query: { content: 'text' },
    });
    if (result.error !== undefined || result.data === undefined) {
      const code = result.response?.status ?? 0;
      if (code === 410) return { status: 'purged' };
      if (code === 404) return { status: 'unknown' };
      return { status: 'error', message: problemMessage(result.error) };
    }
    const file = result.data;
    return {
      status: 'ready',
      path: file.path,
      kind: file.kind,
      headRevisionId: file.headRevisionId,
      headText: file.head?.text ?? '',
    };
  }, [workspaceId, fileId]);

  /** Loads the file head once per file. */
  useEffect(() => {
    let cancelled = false;
    setHead({ status: 'loading' });
    void readHead().then((read) => {
      if (!cancelled) setHead(read);
    });
    return () => {
      cancelled = true;
    };
  }, [readHead]);

  /** Loads the first history page once per file. */
  useEffect(() => {
    let cancelled = false;
    async function load(): Promise<void> {
      setItems([]);
      setNextCursor(null);
      setHistoryError(null);
      const result = await listHistory({
        path: { workspaceId, fileId },
        query: { limit: historyPageSize },
      });
      if (cancelled) return;
      if (result.error !== undefined || result.data === undefined) {
        setHistoryError(problemMessage(result.error));
        return;
      }
      setItems(result.data.revisions);
      setNextCursor(result.data.nextCursor);
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, [workspaceId, fileId]);

  /**
   * Measures what every listed version changed.
   *
   * A row says how many lines the version added and removed, which is one
   * comparison of each version with the one before it. The whole series
   * shares a single worker, so the timeline never blocks typing and never
   * pays for a worker per row.
   */
  useEffect(() => {
    if (head.status !== 'ready' || head.kind !== 'note') {
      setCounts(new Map());
      return;
    }
    let cancelled = false;
    const positions: number[] = [];
    const pairs: DiffPair[] = [];
    for (let index = 0; index + 1 < items.length; index += 1) {
      const newer = items[index];
      const older = items[index + 1];
      if (newer === undefined || older === undefined) continue;
      if (newer.text === null || older.text === null) continue;
      positions.push(index);
      pairs.push({ before: older.text, after: newer.text });
    }
    void requestDiffSeries(pairs).then((results) => {
      if (cancelled) return;
      const measured = new Map<string, LineChangeCount>();
      results.forEach((result, position) => {
        const index = positions[position];
        const item = index === undefined ? undefined : items[index];
        if (item === undefined || result.kind !== 'complete') return;
        measured.set(item.revisionId, countDiffRows(diffBlocks(result.hunks)));
      });
      setCounts(measured);
    });
    return () => {
      cancelled = true;
    };
  }, [items, head]);

  /** Revokes the attachment preview when the screen closes. */
  useEffect(
    () => () => {
      loadedRef.current?.dispose();
      loadedRef.current = null;
    },
    [],
  );

  /** Drops the loaded picture and its address, before another one loads. */
  function releasePreview(): void {
    loadedRef.current?.dispose();
    loadedRef.current = null;
  }

  /** Reloads the history pages from the start. */
  async function reloadHistory(): Promise<void> {
    const result = await listHistory({
      path: { workspaceId, fileId },
      query: { limit: historyPageSize },
    });
    if (result.error !== undefined || result.data === undefined) {
      setHistoryError(problemMessage(result.error));
      return;
    }
    setItems(result.data.revisions);
    setNextCursor(result.data.nextCursor);
    setHistoryError(null);
  }

  /** Loads the next history page, if the server offers one. */
  async function loadMore(): Promise<void> {
    if (nextCursor === null || loadingMore) return;
    setLoadingMore(true);
    const result = await listHistory({
      path: { workspaceId, fileId },
      query: { cursor: nextCursor, limit: historyPageSize },
    });
    setLoadingMore(false);
    if (result.error !== undefined || result.data === undefined) {
      setHistoryError(problemMessage(result.error));
      return;
    }
    setItems((current) => [...current, ...result.data.revisions]);
    setNextCursor(result.data.nextCursor);
  }

  /** Opens one revision: detail text, attachment preview, and inline diff. */
  async function openRevision(item: HistoryRevisionItem): Promise<void> {
    const generation = generationRef.current + 1;
    generationRef.current = generation;
    setSelectedId(item.revisionId);
    setDetail({ status: 'loading' });
    setDiff({ status: 'loading' });
    setActionError(null);
    releasePreview();
    setPreview(
      head.status === 'ready' && head.kind === 'attachment'
        ? { status: 'loading', revisionId: item.revisionId }
        : idleAttachmentPreview,
    );

    let text = item.text ?? '';
    if (item.text === null && !item.deleted && item.objectId === null) {
      const fetched = await getRevision({
        path: { workspaceId, revisionId: item.revisionId },
      });
      if (generation !== generationRef.current) return;
      if (fetched.error !== undefined || fetched.data === undefined) {
        setDetail({ status: 'error', message: problemMessage(fetched.error) });
        setDiff({ status: 'idle' });
        return;
      }
      text = fetched.data.text ?? '';
    }
    if (generation !== generationRef.current) return;
    setDetail({ status: 'ready', item, text });

    if (head.status === 'ready' && head.kind === 'note') {
      try {
        const compared = await requestDiff(text, head.headText);
        if (generation !== generationRef.current) return;
        if (compared.kind === 'complete')
          setDiff({ status: 'ready', hunks: compared.hunks });
        else setDiff({ status: 'limit' });
      } catch {
        if (generation === generationRef.current)
          setDiff({
            status: 'error',
            message: 'The comparison did not finish.',
          });
      }
    } else {
      setDiff({ status: 'idle' });
    }

    if (head.status === 'ready' && head.kind === 'attachment') {
      try {
        const loaded = await loadAttachmentBinary(
          workspaceId,
          item.revisionId,
          new AbortController().signal,
        );
        if (generation !== generationRef.current) {
          loaded.dispose();
          return;
        }
        loadedRef.current = loaded;
        setPreview({
          status: 'ready',
          revisionId: item.revisionId,
          url: loaded.url,
        });
      } catch {
        // A read that failed is not a version without a picture. The two must
        // not read the same.
        if (generation === generationRef.current)
          setPreview({ status: 'failed', revisionId: item.revisionId });
      }
    }
  }

  /** Restores one revision as a new child of the current head. */
  async function restore(
    targetRevisionId: string,
    savedAt: string,
  ): Promise<void> {
    if (head.status !== 'ready' || head.headRevisionId === null || busy) return;
    setBusy(true);
    setActionError(null);
    setActionMessage('');
    const result = await restoreRevision({
      path: { workspaceId, fileId },
      body: {
        mutationId: generateUUID(),
        deviceId: store?.deviceId ?? 'web-device',
        clientTime: new Date().toISOString(),
        targetRevisionId,
        expectedHead: head.headRevisionId,
        // Restore brings the text back and keeps the current name. The
        // server keeps the name of the version only when no path is sent.
        path: head.path,
        revisionId: generateUUID(),
        message: null,
      },
    });
    if (result.error !== undefined || result.data === undefined) {
      setBusy(false);
      setActionError(problemMessage(result.error));
      return;
    }
    // The restore made the head that the next restore builds on. The screen
    // names it at once and reads the text of the head again, so a second
    // restore of this visit never names the head from before the first one.
    const restoredHead = headAfterChangeset(result.data.revisions, fileId);
    if (restoredHead !== null)
      setHead((current) =>
        current.status === 'ready'
          ? { ...current, headRevisionId: restoredHead }
          : current,
      );
    const reread = await readHead();
    if (reread.status === 'ready') setHead(reread);
    setBusy(false);
    setSelectedId(null);
    // The restore is a version of the server, so it reaches this device
    // through the ordered feed. The pass is asked for here, because without it
    // the note keeps the replaced text until the safety interval comes round.
    requestSync();
    setActionMessage(
      `Restored “${displayNoteName(head.path)}” to the version ${savedAt}. The previous version stays in history.`,
    );
    await reloadHistory();
  }

  if (head.status === 'loading')
    return (
      <Page>
        <PageHeader title="Version history" />
        <LoadingState
          shape="list"
          rows={5}
          label="Loading history of this note"
        />
      </Page>
    );
  if (head.status === 'error')
    return (
      <HistoryNotice
        title="The history is not available"
        description={head.message}
      />
    );
  if (head.status === 'unknown')
    return (
      <HistoryNotice
        title="This note has no history here"
        description="The note is not in this workspace. It may have been deleted permanently."
      />
    );
  if (head.status === 'purged')
    return (
      <HistoryNotice
        title="This note is deleted permanently"
        description="Its versions on the server are gone. Work that never left this device is still in Needs attention."
      />
    );

  const name = displayNoteName(head.path);
  const restorable = head.headRevisionId !== null && !readOnly;
  const days = historyDays(
    items.map((item) => ({ id: item.revisionId, instant: item.serverTime })),
    now,
  );
  const indexOf = new Map(
    items.map((item, index) => [item.revisionId, index] as const),
  );
  return (
    <Page
      emptyState={
        items.length === 0 && historyError === null ? (
          <EmptyState
            icon={<HistoryIcon size={20} />}
            title="No version yet"
            description="Save this note once and its first version appears here."
          />
        ) : null
      }
      sections={days.map((day) => ({
        id: dayHeadingId(day.key),
        title: day.label,
      }))}
    >
      <PageHeader
        title="Version history"
        description={
          readOnly
            ? `${name}. View only.`
            : head.status === 'ready' && head.kind === 'attachment'
              ? `${name}. Open a version to preview the image. Restore makes it the newest version.`
              : `${name}. Restore makes a version the newest. Nothing is lost.`
        }
      />
      <Stack
        gap={4}
        as="div"
        hidden={
          items.length === 0 &&
          historyError === null &&
          actionError === null &&
          actionMessage === ''
        }
      >
        {actionMessage === '' ? null : (
          <Notice tone="success" message={actionMessage} />
        )}
        {actionError === null ? null : (
          <Notice tone="problem" message={actionError} />
        )}
        {online || !restorable || items.length < 2 ? null : (
          <Notice tone="info" message="Connect to restore a version." />
        )}
        {historyError === null ? null : (
          <Notice tone="problem" message={historyError} />
        )}
        {items.length === 0 && historyError === null ? null : (
          <Stack gap={6} as="div">
            {days.map((day) => (
              <section key={day.key} aria-labelledby={dayHeadingId(day.key)}>
                <h2
                  className={pageGroupLabelClassName()}
                  id={dayHeadingId(day.key)}
                >
                  {day.label}
                </h2>
                <ol className={pageListClassName()}>
                  {day.rows.map((row) => {
                    const index = indexOf.get(row.id);
                    const item = index === undefined ? undefined : items[index];
                    if (item === undefined) return null;
                    const change = rowChangeOf({
                      deleted: item.deleted,
                      restored: item.restoredFrom !== null,
                      first: item.parents.length === 0,
                      count: counts.get(item.revisionId) ?? null,
                    });
                    const selected = item.revisionId === selectedId;
                    const current = index === 0;
                    const panelId = `history-panel-${String(index)}`;
                    const label = savedAtLabel(row);
                    const restoreAction =
                      current || readOnly || (phone && !selected) ? null : (
                        <Button
                          variant="secondary"
                          size="compact"
                          disabled={!online || busy || !restorable}
                          label={`Restore the version ${label.toLowerCase()}, ${day.label}`}
                          onClick={() => {
                            void restore(
                              item.revisionId,
                              `${label.toLowerCase()} (${day.label})`,
                            );
                          }}
                        >
                          Restore
                        </Button>
                      );
                    return (
                      <Fragment key={item.revisionId}>
                        <ListRow
                          density="menu"
                          selected={selected}
                          contentEdge
                          className="flex-wrap"
                        >
                          <button
                            type="button"
                            className={rowClassName({
                              selected,
                              contentEdge: true,
                              inset: false,
                              className: 'min-w-0 flex-1',
                            })}
                            aria-expanded={selected}
                            aria-controls={controlsWhenShown(panelId, selected)}
                            onClick={() => {
                              if (selected) {
                                setSelectedId(null);
                                return;
                              }
                              void openRevision(item);
                            }}
                          >
                            <span
                              className="inline-flex shrink-0 items-center text-muted"
                              aria-hidden="true"
                            >
                              {selected ? (
                                <ChevronDownIcon />
                              ) : (
                                <ChevronRightIcon />
                              )}
                            </span>
                            <span className="flex min-w-0 flex-1 flex-col text-left">
                              <span className="truncate text-body text-strong">
                                {label}
                              </span>
                              <Inline
                                as="span"
                                gap={1}
                                wrap={selected}
                                className="min-w-0 overflow-hidden text-secondary text-muted"
                              >
                                <span className="truncate">
                                  {rowReading(change, item.merged)}
                                </span>
                                {item.contributors?.length ? (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <RevisionContributors
                                      contributors={item.contributors}
                                      expanded={selected}
                                    />
                                  </>
                                ) : null}
                                {item.app === undefined ? null : (
                                  <RevisionApp name={item.app.name} />
                                )}
                              </Inline>
                            </span>
                          </button>
                          {current || (!phone && restoreAction) ? (
                            <Inset padX={2} as="span" className="shrink-0">
                              {current ? (
                                <Badge>Current version</Badge>
                              ) : (
                                restoreAction
                              )}
                            </Inset>
                          ) : null}
                        </ListRow>
                        {selected ? (
                          <Inset padX={2} padY={1} as="li" id={panelId}>
                            <RevisionPanel
                              key={item.revisionId}
                              detail={detail}
                              diff={diff}
                              kind={head.kind}
                              preview={preview}
                              name={name}
                              current={current}
                              panelId={panelId}
                              restoreAction={phone ? restoreAction : null}
                              note={
                                store === null
                                  ? null
                                  : {
                                      store,
                                      accountId,
                                      workspaceId,
                                      path: head.path,
                                    }
                              }
                            />
                          </Inset>
                        ) : null}
                      </Fragment>
                    );
                  })}
                </ol>
              </section>
            ))}
            {nextCursor === null ? null : (
              <div>
                <Button
                  variant="secondary"
                  size="compact"
                  disabled={loadingMore}
                  onClick={() => {
                    void loadMore();
                  }}
                >
                  {loadingMore
                    ? 'Loading older versions'
                    : 'Show older versions'}
                </Button>
              </div>
            )}
          </Stack>
        )}
      </Stack>
    </Page>
  );
}

/** The identifier of the heading of one day of the history. */
function RevisionContributors({
  contributors,
  expanded = false,
}: {
  readonly contributors: NonNullable<HistoryRevisionItem['contributors']>;
  readonly expanded?: boolean;
}): ReactNode {
  return (
    <Inline
      as="span"
      gap={2}
      wrap={expanded}
      className={
        expanded ? 'text-secondary text-muted' : 'min-w-0 overflow-hidden'
      }
    >
      {contributors.map((person, index) => {
        const name = person.formerMember
          ? 'Former member'
          : (person.displayName ?? 'Member');
        const slot = person.colorSlot ?? 0;
        return (
          <Inline
            as="span"
            gap={1}
            key={person.accountId ?? index}
            className="min-w-0"
          >
            <PresenceAvatar
              pending={person.formerMember ?? false}
              slot={slot}
              color={workspacePresenceColor(slot)}
            >
              {person.formerMember ? '?' : initialOf(name)}
            </PresenceAvatar>
            <span className="truncate" data-tooltip={name}>
              {name}
            </span>
          </Inline>
        );
      })}
    </Inline>
  );
}

/** The connected app that wrote a version for the person beside it. */
function RevisionApp({ name }: { readonly name: string | null }): ReactNode {
  const app = connectedAppName({ clientName: name });
  return (
    <>
      <span aria-hidden="true">·</span>
      <span
        className="truncate"
        data-tooltip={`The connected app ${app} made this version`}
      >
        through {app}
      </span>
    </>
  );
}

function dayHeadingId(key: string): string {
  return `history-day-${key}`;
}

/** What the preview of a version needs to read its pictures. */
type PreviewNote = {
  readonly store: LocalStore;
  readonly accountId: string;
  readonly workspaceId: string;
  readonly path: string;
};

/**
 * What one selected version holds, under its row.
 *
 * A note offers two views as tabs: the lines that changed between that
 * version and the current text, and a preview of the version as the note
 * surface draws it. The current version has no change to show, so it shows
 * its preview alone. An image shows the picture of that version.
 */
function RevisionPanel({
  detail,
  diff,
  kind,
  preview,
  name,
  current,
  panelId,
  restoreAction,
  note,
}: {
  readonly detail: RevisionDetail | null;
  readonly diff: DiffState;
  readonly kind: 'note' | 'attachment';
  readonly preview: AttachmentPreview;
  readonly name: string;
  /** True when this version is the current one, so it has no comparison. */
  readonly current: boolean;
  readonly panelId: string;
  readonly restoreAction: ReactNode;
  /** The note the preview reads pictures for, or `null` with no store. */
  readonly note: PreviewNote | null;
}): ReactNode {
  const views: readonly RevisionView[] = current
    ? ['preview']
    : ['changes', 'preview'];
  const [view, setView] = useState<RevisionView>(views[0] ?? 'preview');
  const tabRefs = useRef<Partial<Record<RevisionView, HTMLButtonElement>>>({});
  const standaloneRestore = restoreAction ? (
    <Inline justify="end">{restoreAction}</Inline>
  ) : null;

  if (detail === null || detail.status === 'loading')
    return (
      <Stack gap={3}>
        {standaloneRestore}
        <LoadingState label="Loading version" />
      </Stack>
    );
  if (detail.status === 'error')
    return (
      <Stack gap={3}>
        {standaloneRestore}
        <Notice tone="problem" message={detail.message} />
      </Stack>
    );
  if (kind === 'attachment') {
    const picture = attachmentPreviewView(preview, detail.item.revisionId);
    return (
      <Stack gap={3}>
        {standaloneRestore}
        {picture.kind === 'picture' ? (
          <PreviewBlock as="div">
            <img
              className="max-h-96"
              src={picture.url}
              alt={`${name} as it was in this version`}
            />
          </PreviewBlock>
        ) : picture.kind === 'failed' ? (
          <Notice tone="problem" message={attachmentPreviewFailedMessage} />
        ) : (
          <LoadingState label="Loading picture of this version" />
        )}
      </Stack>
    );
  }

  /** Moves between the tabs with the arrow keys, as a tab list does. */
  const onTabKey = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    const at = views.indexOf(view);
    const step = event.key === 'ArrowRight' ? 1 : -1;
    const next = views[(at + step + views.length) % views.length];
    if (next === undefined) return;
    setView(next);
    tabRefs.current[next]?.focus();
  };

  return (
    <Stack gap={3} as="div">
      {views.length > 1 ? (
        <Inline gap={2} align="center" justify="between">
          <Inline
            gap={1}
            align="center"
            as="div"
            role="tablist"
            aria-label="Views of this version"
          >
            {views.map((entry) => (
              <button
                key={entry}
                ref={(node) => {
                  if (node === null) delete tabRefs.current[entry];
                  else tabRefs.current[entry] = node;
                }}
                type="button"
                role="tab"
                id={`${panelId}-${entry}-tab`}
                aria-selected={entry === view}
                aria-controls={controlsWhenShown(
                  `${panelId}-${entry}`,
                  entry === view,
                )}
                tabIndex={entry === view ? 0 : -1}
                className={tabClassName({ selected: entry === view })}
                onClick={() => setView(entry)}
                onKeyDown={onTabKey}
              >
                {revisionViewLabels[entry]}
              </button>
            ))}
          </Inline>
          {restoreAction}
        </Inline>
      ) : (
        <h3 className="m-0 text-secondary text-muted">{currentVersionText}</h3>
      )}
      <Stack
        gap={2}
        as="div"
        role={views.length > 1 ? 'tabpanel' : undefined}
        id={`${panelId}-${view}`}
        aria-labelledby={
          views.length > 1 ? `${panelId}-${view}-tab` : undefined
        }
      >
        {view === 'changes' ? (
          <>
            <Inset as="p" className="text-secondary text-muted">
              Compared with current
            </Inset>
            <RevisionChanges diff={diff} revisionId={detail.item.revisionId} />
          </>
        ) : note === null ? (
          <PreviewBlock
            className="max-h-96"
            aria-label={`${name} in this version`}
          >
            {detail.text}
          </PreviewBlock>
        ) : (
          <Suspense fallback={<LoadingState label="Loading preview" />}>
            <VersionPreview
              key={detail.item.revisionId}
              store={note.store}
              accountId={note.accountId}
              workspaceId={note.workspaceId}
              path={note.path}
              text={detail.text}
              label={`${name} in this version`}
            />
          </Suspense>
        )}
      </Stack>
    </Stack>
  );
}

/** The lines that changed between one version and the current text. */
function RevisionChanges({
  diff,
  revisionId,
}: {
  readonly diff: DiffState;
  readonly revisionId: string;
}): ReactNode {
  if (diff.status === 'idle')
    return (
      <p className="m-0 text-secondary text-muted">
        No comparison is available for this version. Open Preview to read it.
      </p>
    );
  if (diff.status === 'loading')
    return (
      <LoadingState
        shape="list"
        rows={4}
        label="Loading comparison of the two versions"
      />
    );
  if (diff.status === 'ready')
    return (
      <InlineDiff
        hunks={diff.hunks}
        idPrefix={`history-${revisionId}`}
        oldLabel="This version"
        newLabel="Current version"
        sameText="This version and the current version hold the same text."
      />
    );
  if (diff.status === 'limit')
    return (
      <p className="m-0 text-secondary text-muted">
        The two versions are too far apart to compare line by line. Open Preview
        to read this version, or restore it.
      </p>
    );
  return <Notice tone="problem" message={diff.message} />;
}
