import { useChannelAttention } from '../../pwa/channel-attention.ts';
import { generateUUID } from '@tidynotebook/core';
import type {
  LocalStore,
  QueuedTaskCommand,
  TaskQueueEntry,
} from '@tidynotebook/sync';
import {
  PreviewBlock,
  Inline,
  Stack,
  Button,
  CheckIcon,
  CopyIcon,
  EmptyState,
  ListRow,
  LoadingState,
  Notice,
  Page,
  pageGroupLabelClassName,
  PageHeader,
  pageListClassName,
  StatusRegion,
} from '@tidynotebook/ui';
/**
 * The Needs attention screen: every save the server refused for good.
 *
 * A refused save is parked. It is never sent again, so without this screen
 * the text lives only in a browser row that nothing reads. Here the person
 * sees the note name, one sentence for the cause, and how long ago it
 * happened, and takes one of four actions.
 *
 * Retry sends the work again on top of the current accepted head, so a save
 * that a stale head or a taken name refused can now succeed. It saves the
 * document of the note when that holds the work, and the kept text when it
 * does not (`parked-actions.ts`). A note that is deleted for good takes no
 * save, so its text has no Retry. Save as new note keeps the text in a separate
 * note. Copy text puts it on the clipboard. Discard needs a second click,
 * because it removes the kept text. The note keeps its text.
 *
 * Recovery actions run through the local store (`parked-actions.ts`), and the sync engine sends the requeued save.
 */
import { useState, type ReactNode } from 'react';
import { useParams } from 'react-router';

import { actionIcon } from '../../shell/action-icons.tsx';
import { deleteGlyph } from '../../lib/delete-label.ts';
import { attentionTitle } from '../../lib/save-status-words.ts';
import { useParkedSaves } from './use-parked-saves.ts';
import { useLocalStore } from '../../app/store.ts';
import { useSession } from '../../app/session.ts';
import { useWorkspaceRole } from '../../app/workspace.ts';
import { HostedPlanActionButton } from '../accounts/hosted-plan-action.tsx';
import { useHostedPlan } from '../accounts/use-hosted-plan.ts';
import { copyText } from '../../platform.ts';
import { save as saveDownload } from '../export/export.ts';
import { parkedSaveLines, type ParkedSave } from '../../lib/parked-saves.ts';
import {
  discardParked,
  keepParkedAsNote,
  noteStays,
  retryParked,
  type ParkedPlace,
} from './parked-actions.ts';
import { taskChangeWords } from './task-change-words.ts';
import { useNow } from '../../shell/now.ts';

type DiscardProps = {
  readonly save: ParkedSave;
  /** Whether the note stays live when its save is discarded. */
  readonly stays: (save: ParkedSave) => Promise<boolean>;
  readonly onDiscard: (save: ParkedSave) => void;
};

/** Discard, which asks before it removes the kept text. */
function DiscardAction({ save, stays, onDiscard }: DiscardProps): ReactNode {
  const [confirming, setConfirming] = useState(false);
  const [keepsText, setKeepsText] = useState(false);
  if (!confirming)
    return (
      <Button
        variant="ghost"
        size="compact"
        tone="danger"
        icon={actionIcon(deleteGlyph)}
        label={`Discard the kept text of ${save.name}`}
        onClick={() => {
          void stays(save)
            .catch(() => false)
            .then((keeps) => {
              setKeepsText(keeps);
              setConfirming(true);
            });
        }}
      >
        Discard
      </Button>
    );
  return (
    <>
      <Inline gap={2} wrap align="center" as="div">
        {keepsText ? (
          <span className="text-secondary text-muted">
            The note keeps its text.
          </span>
        ) : null}
        <Button
          variant="danger"
          size="compact"
          icon={actionIcon(deleteGlyph)}
          label={`Confirm discard of the kept text of ${save.name}`}
          onClick={() => {
            setConfirming(false);
            onDiscard(save);
          }}
        >
          Confirm discard
        </Button>
      </Inline>
      <Button
        variant="ghost"
        size="compact"
        label={`Keep the text of ${save.name}`}
        onClick={() => {
          setConfirming(false);
        }}
      >
        Keep
      </Button>
    </>
  );
}

/** One row of the list with its four actions. */
export function ParkedSaveRow({
  save,
  now,
  onRetry,
  onSaveAsNew,
  onDiscard,
  stays,
  localDownload,
  upgrade,
}: {
  readonly now: Date;
  readonly onRetry: (save: ParkedSave) => void;
  readonly onSaveAsNew: (save: ParkedSave) => void;
  readonly localDownload: boolean;
  readonly upgrade: boolean;
} & DiscardProps): ReactNode {
  const [copied, setCopied] = useState(false);
  const lines = parkedSaveLines(save, now);

  return (
    <ListRow contentEdge className="flex-col items-stretch">
      <div className="min-w-0">
        <p className="m-0 truncate text-body text-strong">{save.name}</p>
        <p className="m-0 text-secondary text-muted">{lines.cause}</p>
        <p className="m-0 text-secondary text-muted">{lines.kept}</p>
      </div>
      <Stack gap={2} as="details">
        <summary className="cursor-pointer text-secondary text-muted">
          Kept text
        </summary>
        <PreviewBlock
          className="max-h-96"
          aria-label={`Kept text of ${save.name}`}
        >
          {save.text}
        </PreviewBlock>
      </Stack>
      <Inline gap={2} wrap align="center" as="div">
        {upgrade ? (
          <HostedPlanActionButton
            action="upgrade"
            label="Upgrade"
            variant="secondary"
          />
        ) : null}
        {save.noteIsGone ? null : (
          <Button
            variant="primary"
            size="compact"
            label={`Retry the save of ${save.name}`}
            onClick={() => {
              onRetry(save);
            }}
          >
            Retry
          </Button>
        )}
        <Button
          variant={save.noteIsGone ? 'primary' : 'secondary'}
          size="compact"
          label={`Save as new note from ${save.name}`}
          onClick={() => {
            onSaveAsNew(save);
          }}
        >
          Save as new note
        </Button>
        <Button
          variant="secondary"
          size="compact"
          icon={<CopyIcon />}
          label={
            copied
              ? `Copied the text of ${save.name}`
              : `Copy text of ${save.name}`
          }
          onClick={() => {
            void copyText(save.text).then((ok) => {
              setCopied(ok);
            });
          }}
        >
          {copied ? 'Copied' : 'Copy text'}
        </Button>
        {localDownload ? (
          <Button
            variant="secondary"
            size="compact"
            label={`Download kept text of ${save.name}`}
            onClick={() =>
              saveDownload(
                new Blob([save.text], { type: 'text/markdown' }),
                `${save.name}.md`,
              )
            }
          >
            Download text
          </Button>
        ) : null}
        <DiscardAction save={save} stays={stays} onDiscard={onDiscard} />
      </Inline>
    </ListRow>
  );
}

/** The routed Needs attention screen of one workspace. */
/**
 * The command that "Apply again" sends. A command that the server failed to
 * process keeps its identity, because the server can hold it already.
 */
async function commandAgain(
  store: LocalStore,
  accountId: string,
  workspaceId: string,
  entry: TaskQueueEntry,
): Promise<QueuedTaskCommand> {
  const copy = structuredClone(entry.command);
  if (entry.failed !== undefined) return copy;
  copy.body.mutationId = generateUUID();
  if ('taskId' in copy) {
    const mirror = await store.tasks.read(accountId, workspaceId);
    const current = mirror.tasks.find((task) => task.id === copy.taskId);
    if (current) copy.body.seenRevision = current.revision;
  }
  return copy;
}

export function AttentionRoute(): ReactNode {
  const params = useParams();
  const workspaceId =
    typeof params.workspaceId === 'string' ? params.workspaceId : null;
  const session = useSession();
  const role = useWorkspaceRole(workspaceId ?? '');
  const { store } = useLocalStore();
  const accountId = session.account?.accountId ?? null;
  const channels = useChannelAttention(accountId);
  const { saves, tasks, error, reload } = useParkedSaves(
    store,
    accountId,
    workspaceId,
  );
  const { view } = useHostedPlan({
    enabled: role === 'owner' && saves.some((save) => save.managedQuota),
  });
  const canUpgrade = view?.plan?.actions.includes('upgrade') === true;
  const [notice, setNotice] = useState('');
  const [failure, setFailure] = useState<string | null>(null);
  const now = new Date(useNow());

  if (workspaceId === null || accountId === null || store === null)
    return (
      <Page>
        <PageHeader title={attentionTitle} />
        <LoadingState
          shape="list"
          rows={3}
          label="Loading saves that need attention"
        />
      </Page>
    );

  const place: ParkedPlace = { store, accountId, workspaceId };

  /** Reports one local write failure without losing the kept text. */
  const reportFailure = (action: string): void => {
    setFailure(`${action} did not work. Try again. The text stays here.`);
  };

  /** Runs one action of a row, then states what it did or why it failed. */
  const act = (run: () => Promise<string>, action: string): void => {
    void (async (): Promise<void> => {
      try {
        const done = await run();
        setFailure(null);
        setNotice(done);
        reload();
      } catch {
        reportFailure(action);
      }
    })();
  };

  const onRetry = (save: ParkedSave): void => {
    act(async () => {
      await retryParked(place, save);
      return `The save of ${save.name} is queued again.`;
    }, 'The retry');
  };

  const onSaveAsNew = (save: ParkedSave): void => {
    act(async () => {
      const name = await keepParkedAsNote(place, save);
      return `The text is kept as the note ${name}.`;
    }, 'The new note');
  };

  const onDiscard = (save: ParkedSave): void => {
    act(() => discardParked(place, save), 'The discard');
  };

  return (
    <Page
      emptyState={
        saves.length === 0 && tasks.length === 0 && channels.length === 0 ? (
          <EmptyState
            icon={<CheckIcon size={20} />}
            title="No save needs attention"
            description="There is no kept text for you to review."
          />
        ) : null
      }
    >
      <PageHeader title={attentionTitle} />
      <Stack
        gap={4}
        as="div"
        hidden={
          saves.length === 0 &&
          tasks.length === 0 &&
          channels.length === 0 &&
          error === null &&
          failure === null &&
          notice === ''
        }
      >
        {channels.map((channel) => (
          <ListRow
            key={channel.id}
            href="?settings=notifications"
            label={channel.name}
            help={
              channel.disabledReason ?? 'Review the channel in Notifications.'
            }
          />
        ))}
        {error === null ? null : <Notice tone="problem" message={error} />}
        {failure === null ? null : <Notice tone="problem" message={failure} />}
        {notice === '' ? null : <StatusRegion message={notice} />}
        {saves.length === 0 ? null : ( // check and not the alert of a screen that reports a problem. // Nothing waits here, which is the good state, so the mark is the
          <section aria-labelledby="attention-heading">
            <h2 className={pageGroupLabelClassName()} id="attention-heading">
              Text to review
            </h2>
            <ul className={pageListClassName()}>
              {saves.map((save) => (
                <ParkedSaveRow
                  key={save.recoveryId}
                  save={save}
                  now={now}
                  onRetry={onRetry}
                  onSaveAsNew={onSaveAsNew}
                  onDiscard={onDiscard}
                  stays={(parked) => noteStays(place, parked)}
                  upgrade={save.managedQuota && canUpgrade}
                  localDownload={
                    save.managedQuota ||
                    session.account?.controls.planLimits !== undefined
                  }
                />
              ))}
            </ul>
          </section>
        )}
        {tasks.length > 0 && (
          <section aria-label="Task changes">
            <h2 className={pageGroupLabelClassName()}>Task changes</h2>
            <ul className={pageListClassName()}>
              {tasks.map((entry) => {
                const words = taskChangeWords(entry);
                const applyAgain = async () => {
                  const copy = await commandAgain(
                    store,
                    accountId,
                    workspaceId,
                    entry,
                  );
                  await store.tasks.resolve(
                    accountId,
                    workspaceId,
                    entry.mutationId,
                    copy,
                  );
                  return 'The task change is ready to send.';
                };
                return (
                  <li key={entry.mutationId}>
                    <Stack gap={2}>
                      <strong>{words.title}</strong>
                      {words.description && (
                        <p className="whitespace-pre-wrap">
                          {words.description}
                        </p>
                      )}
                      <p>{words.cause}</p>
                      <Inline gap={2}>
                        <Button
                          variant="secondary"
                          onClick={() => act(applyAgain, 'Apply again')}
                        >
                          Apply again
                        </Button>
                        <Button
                          variant="ghost"
                          onClick={() =>
                            act(async () => {
                              await store.tasks.resolve(
                                accountId,
                                workspaceId,
                                entry.mutationId,
                                null,
                              );
                              return 'The task change was discarded.';
                            }, 'Discard')
                          }
                        >
                          Discard
                        </Button>
                      </Inline>
                    </Stack>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </Stack>
    </Page>
  );
}
