/**
 * The saves of new tasks, one after the other. A save goes on when the person
 * types the next task, closes the line or opens another list.
 */
import type { RefObject } from 'react';
import { floatingTimeAt, type Role } from '@tidynotebook/core';
import type { CreateTaskInput } from '@tidynotebook/api-client';
import { giveBackTasks } from './coming-task.ts';
import { newTaskDestination } from './input.ts';
import { lineTask } from './line-task.ts';
import { untouchedDraft, type RowDraft } from './row-draft.ts';
import type { WaitingLine } from './use-early-lines.ts';
import type { TaskListModel } from './use-task-list.ts';

/** The list as it is now, or `null` when the person left it. */
export type LivePage = RefObject<TaskListModel | null>;

/** The person, the device and the zone, or `null` while no store is open. */
export function editorBase({ accountId, view }: TaskListModel) {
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

/** The key of the failure of a save, which the next try removes. */
export const failedSaveKey = 'new-task';

/** The day of a new task in this list, or nothing. */
export const dayOfList = (
  { add, list, view }: TaskListModel,
  instant: number,
): string =>
  add.date ||
  (list.id === 'today' ? floatingTimeAt(instant, view.zone).date : '');

let last: Promise<void> = Promise.resolve();

/** Saves a task. A failure gives its `draft` back to the add line. */
export function saveTask(
  page: TaskListModel,
  live: LivePage,
  target: string,
  body: CreateTaskInput,
  draft: RowDraft,
  saved = page.add.saved,
): void {
  const turn: Promise<void> = last.then(async () => {
    let role: Role;
    try {
      role = await page.commands.create(target, body);
    } catch {
      if (!live.current) {
        giveBackTasks([draft]);
        return;
      }
      live.current.add.send({ type: 'returned', draft });
      live.current.fail(
        `"${body.title}" could not be saved on this device. The field shows it again when it is empty.`,
        failedSaveKey,
      );
      return;
    }
    saved?.();
    if (last !== turn) return;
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
  });
  last = turn;
}

/** Saves the lines that ended before the full editor was there. */
export function saveLines(
  page: TaskListModel,
  live: LivePage,
  lines: readonly WaitingLine[],
): void {
  const { directory, workspaceId } = page;
  const base = editorBase(page);
  if (!base) return;
  const people = directory.get(workspaceId);
  for (const { line, description, instant, saved } of lines)
    saveTask(
      page,
      live,
      workspaceId,
      lineTask(
        { line, description, instant, day: dayOfList(page, instant) },
        {
          accountId: base.accountId,
          deviceId: base.deviceId,
          timeZone: base.zone,
          members: people?.length ? people : [base.self],
        },
      ),
      { ...untouchedDraft({ workspaceId, description }), line },
      saved,
    );
}
