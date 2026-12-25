/** The task changes of Needs attention, with the words of each one. */
import { useEffect, useState, type ReactNode } from 'react';
import type { Role } from '@tidynotebook/core';
import type { LocalStore, TaskQueueEntry } from '@tidynotebook/sync';
import {
  Button,
  Inline,
  pageGroupLabelClassName,
  pageListClassName,
  Stack,
} from '@tidynotebook/ui';
import { copyText } from '../../platform.ts';
import { currentTasks } from '../tasks/current-tasks.ts';
import { useTaskDirectory } from '../tasks/task-directory.ts';
import { applyTaskAgain } from './apply-task-again.ts';
import { taskChangeWords, waitingChanges } from './task-change-words.ts';

type Around = {
  /** The name of each task on this device, by its ID. */
  readonly names: ReadonlyMap<string, string>;
  readonly queue: readonly TaskQueueEntry[];
};

export function ParkedTaskChanges({
  store,
  accountId,
  workspaceId,
  role,
  tasks,
  act,
}: {
  readonly store: LocalStore;
  readonly accountId: string;
  readonly workspaceId: string;
  readonly role: Role | undefined;
  readonly tasks: readonly TaskQueueEntry[];
  readonly act: (run: () => Promise<string>, action: string) => void;
}): ReactNode {
  const members = useTaskDirectory().get(workspaceId) ?? [];
  const [around, setAround] = useState<Around | null>(null);
  useEffect(() => {
    let isOpen = true;
    void Promise.all([
      currentTasks({
        store,
        accountId,
        workspaceId,
        role: role ?? 'viewer',
        zoneOf: () => 'UTC',
      }),
      store.tasks.list(accountId, workspaceId),
    ]).then(
      ([known, queue]) => {
        if (!isOpen) return;
        setAround({
          names: new Map(known.map(({ id, title }) => [id, title])),
          queue,
        });
      },
      () => {},
    );
    return () => {
      isOpen = false;
    };
  }, [store, accountId, workspaceId, role, tasks]);

  return (
    <section aria-label="Task changes">
      <h2 className={pageGroupLabelClassName()}>Task changes</h2>
      <Stack as="ul" gap={4} className={pageListClassName()}>
        {tasks.map((entry) => {
          const { command, mutationId } = entry;
          const words = taskChangeWords(
            entry,
            'taskId' in command ? around?.names.get(command.taskId) : undefined,
            waitingChanges(entry, around?.queue ?? []),
            members,
          );
          return (
            <li key={mutationId}>
              <Stack gap={2}>
                <strong className="wrap-anywhere">{words.title}</strong>
                {words.lines.map((line, index) => (
                  <p key={index} className="whitespace-pre-wrap wrap-anywhere">
                    {line}
                  </p>
                ))}
                <p>{words.cause}</p>
                <Inline gap={2}>
                  <Button
                    variant="secondary"
                    onClick={() =>
                      act(async () => {
                        const { message } = await applyTaskAgain(
                          store,
                          accountId,
                          workspaceId,
                          role,
                          entry,
                        );
                        return message ?? 'The task change is ready to send.';
                      }, 'Apply again')
                    }
                  >
                    Apply again
                  </Button>
                  {words.typed && (
                    <Button
                      variant="ghost"
                      onClick={() =>
                        act(async () => {
                          if (!(await copyText(words.typed)))
                            throw new Error('The browser did not copy.');
                          return 'The text is copied.';
                        }, 'Copy text')
                      }
                    >
                      Copy text
                    </Button>
                  )}
                  <Button
                    variant="ghost"
                    onClick={() =>
                      act(async () => {
                        await store.tasks.resolve(
                          accountId,
                          workspaceId,
                          mutationId,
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
      </Stack>
    </section>
  );
}
