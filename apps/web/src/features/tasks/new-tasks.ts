/**
 * The saves of new tasks, one after the other. A save goes on when the person
 * types the next task, closes the line or opens another list.
 */
import type { RefObject } from 'react';
import type { Role } from '@tidynotebook/core';
import type { CreateTaskInput } from '@tidynotebook/api-client';
import { newTaskDestination } from './input.ts';
import { lineTask } from './line-task.ts';
import {
  holdTask,
  settleTask,
  strandTask,
  type UnsavedTask,
} from './unsaved-tasks.ts';
import type { WaitingLine } from './use-early-lines.ts';
import type { TaskListModel } from './use-task-list.ts';

/** The parts of the list that a save needs. */
export type SavingPage = Pick<TaskListModel, 'accountId' | 'workspaceId'> & {
  readonly list: Pick<TaskListModel['list'], 'id'>;
  readonly scope: Pick<TaskListModel['scope'], 'all'>;
  readonly view: Pick<
    TaskListModel['view'],
    'zone' | 'zoneOf' | 'lastRead' | 'role'
  >;
  readonly selection: Pick<TaskListModel['selection'], 'show'>;
  readonly add: Pick<TaskListModel['add'], 'open' | 'caret' | 'send'>;
  readonly commands: Pick<TaskListModel['commands'], 'create'>;
};

/** The list as it is now, or `null` when the person left it. */
export type LivePage = RefObject<SavingPage | null>;

/** The person, the device and the zone, or `null` while no store is open. */
export function editorBase({
  accountId,
  view,
}: Pick<TaskListModel, 'accountId'> & {
  readonly view: Pick<TaskListModel['view'], 'account' | 'zone'> & {
    readonly store: { readonly deviceId: string } | null | undefined;
  };
}) {
  return (
    view.store && {
      accountId,
      deviceId: view.store.deviceId,
      self: {
        accountId,
        name: view.account?.name || view.account?.email || 'Me',
        timeZone: view.zone,
      },
      zone: view.zone,
    }
  );
}

let last: Promise<void> = Promise.resolve();

/** Shows the newest task in the list, or says where it went. */
async function showTask(
  live: LivePage,
  target: string,
  body: CreateTaskInput,
  role: Role,
): Promise<void> {
  // The list must hold the new task before the address names it, because the
  // server cannot answer for a task that still waits.
  await live.current?.view.lastRead.current;
  if (!live.current) return;
  const { accountId, add, list, scope, selection, view, workspaceId } =
    live.current;
  // A docked panel shows the new task at once.
  selection.show(target, body.id);
  add.send({
    type: 'saved',
    addedTo: newTaskDestination(
      body,
      accountId,
      target,
      role,
      list.id,
      scope.all ? null : workspaceId,
      view.zone,
      view.zoneOf,
    ),
  });
}

/** Saves a task. The add line shows its words after a failure. */
export function saveTask(
  page: Pick<SavingPage, 'commands'>,
  live: LivePage,
  target: string,
  body: CreateTaskInput,
  words: UnsavedTask,
  saved: (() => void) | undefined,
): void {
  const task = {
    ...words,
    id: body.id,
    ...(target !== words.workspaceId && { target }),
  };
  settleTask(words);
  holdTask(task);
  const turn: Promise<void> = last.then(async () => {
    let role: Role;
    try {
      role = await page.commands.create(target, body);
    } catch {
      const failed = {
        ...task,
        again: () => {
          settleTask(failed);
          saveTask(page, live, target, body, task, saved);
        },
      };
      settleTask(task);
      holdTask(failed);
      // Only the full editor has the message beside the field.
      const { add, view } = live.current ?? {};
      if (add?.open && add.caret && view?.role !== 'viewer')
        add.send({ type: 'failed', task: failed });
      else strandTask(failed);
      return;
    }
    settleTask(task);
    saved?.();
    // The next save does not wait for the list.
    if (last === turn) void showTask(live, target, body, role);
  });
  last = turn;
}

/** Saves the lines that ended before the full editor was there. */
export function saveLines(
  page: SavingPage &
    Pick<TaskListModel, 'directory'> &
    Parameters<typeof editorBase>[0],
  live: LivePage,
  lines: readonly WaitingLine[],
): void {
  const { directory, workspaceId } = page;
  const base = editorBase(page);
  if (!base) return;
  for (const task of lines) {
    const { line, description, ended, target = workspaceId } = task;
    const people = directory.get(target);
    saveTask(
      page,
      live,
      target,
      lineTask(
        { line, description, instant: ended.instant, day: ended.day },
        {
          accountId: base.accountId,
          deviceId: base.deviceId,
          timeZone: base.zone,
          members: people?.length ? people : [base.self],
        },
      ),
      task,
      ended.saved,
    );
  }
}
