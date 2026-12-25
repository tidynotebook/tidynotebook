/** The kept words of tasks that are deleted, which no editor shows again. */
import type { Workspace } from '@tidynotebook/api-client';
import type { LocalStore } from '@tidynotebook/sync';
import {
  dropFreeWords,
  findClosedTabs,
  freeWords,
} from '../../lib/task-words.ts';
import type { WorkspaceRecoveryNotice } from '../../lib/workspace-recovery.ts';
import { readNew } from './kept-row-draft.ts';
import { readTypedSteps } from './kept-steps.ts';

type Typed = { readonly title?: string; readonly description?: string };

/** What the person typed in the editor of a task or in its steps. */
function typedWords(kind: string, value: unknown): Typed | null {
  if (kind === 'steps') {
    const typed = readTypedSteps(value);
    return (
      typed && {
        description: [
          ...typed.steps.map(({ words }) => words),
          ...typed.added.map(({ text }) => text),
        ].join('\n'),
      }
    );
  }
  const draft = kind === 'edit' ? readNew(value) : null;
  return (
    draft && {
      ...(draft.line !== draft.original?.title && { title: draft.line }),
      ...(draft.description !== draft.original?.description && {
        description: draft.description,
      }),
    }
  );
}

/**
 * Moves the words of deleted tasks to notes, as the app does with the text of
 * a workspace that the person lost. Answers the message, or nothing.
 */
export async function keepDeletedWords(
  {
    store,
    accountId,
    workspace,
    workspaces,
  }: {
    readonly store: {
      readonly tasks: Pick<LocalStore['tasks'], 'readView'>;
      readonly listHeldPaths: LocalStore['listHeldPaths'];
    };
    readonly accountId: string;
    readonly workspace: Workspace;
    readonly workspaces: readonly Workspace[];
  },
  load = () => import('../../lib/workspace-recovery.ts'),
): Promise<WorkspaceRecoveryNotice | null> {
  const { workspaceId } = workspace;
  await findClosedTabs();
  const kept = freeWords(accountId, workspaceId).filter(
    ({ kind }) => kind === 'edit' || kind === 'steps',
  );
  if (!kept.length) return null;
  const view = await store.tasks.readView(accountId, workspaceId);
  // Before the first sync, a task that is not here can be on the server.
  if (view.source !== 'synced') return null;
  const tasks = new Map(view.tasks.map((task) => [task.id, task]));
  const waiting = new Set(
    view.queue.map(({ command }) =>
      command.operation === 'createTask'
        ? command.body.id
        : 'taskId' in command
          ? command.taskId
          : '',
    ),
  );
  const deleted = kept.filter(({ taskId }) => {
    const task = tasks.get(taskId);
    return (!task || task.trashedAt) && !waiting.has(taskId);
  });
  if (!deleted.length) return null;
  const { taskWordsText } = await import('../attention/task-change-words.ts');
  const copies = deleted.flatMap(({ key, kind, taskId, value }) => {
    const typed = typedWords(kind, value);
    const path =
      tasks.get(taskId)?.title ??
      (kind === 'edit' ? readNew(value)?.original?.title : undefined) ??
      'Task change';
    return typed?.title || typed?.description?.trim()
      ? [{ identity: key, path, text: taskWordsText(path, typed) }]
      : [];
  });
  const { homeFor, keepAsNotes } = await load();
  const notice = copies.length
    ? await keepAsNotes(
        store,
        accountId,
        workspace,
        await homeFor(accountId, workspaces),
        copies,
      )
    : null;
  deleted.forEach(dropFreeWords);
  return notice;
}
