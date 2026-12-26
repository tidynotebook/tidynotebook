/** The kept words of tasks that no editor and no list shows again. */
import type { Workspace } from '@tidynotebook/api-client';
import type {
  AccessRecoveryCopy,
  LocalStore,
  TaskQueueEntry,
} from '@tidynotebook/sync';
import {
  dropFreeWords,
  findClosedTabs,
  freeWords,
} from '../../lib/task-words.ts';
import type {
  TypedWords,
  WorkspaceRecoveryNotice,
} from '../../lib/workspace-recovery.ts';
import { readNew } from './kept-row-draft.ts';
import { readTypedSteps } from './kept-steps.ts';
import { linesSlot, readTasks } from './kept-tasks.ts';
import { dropStrandedTasks, strandedTasks } from './unsaved-tasks.ts';

export type TaskView = Pick<
  Awaited<ReturnType<LocalStore['tasks']['readView']>>,
  'tasks' | 'source'
> & {
  readonly queue: readonly Pick<TaskQueueEntry, 'command'>[];
};
/** The parts of the store that the words need. */
export type TaskWordsStore = {
  readonly tasks: {
    readonly readView: (
      accountId: string,
      workspaceId: string,
    ) => Promise<TaskView>;
  };
  readonly listHeldPaths: LocalStore['listHeldPaths'];
};
type Typed = {
  /** The name of the task, as far as the record has it. */
  readonly name?: string | undefined;
  readonly title?: string;
  readonly description?: string;
};

/** What the person typed, for each task of a record that this version reads. */
function typedWords(kind: string, value: unknown): readonly Typed[] | null {
  if (kind === linesSlot)
    return (
      readTasks(value)?.map(({ line, description }) => ({
        name: line,
        description,
      })) ?? null
    );
  if (kind === 'steps') {
    const typed = readTypedSteps(value);
    if (!typed) return null;
    const words = [
      ...typed.steps.map((step) => step.words),
      ...typed.added.map(({ text }) => text),
    ];
    return [{ description: words.join('\n') }];
  }
  const draft = readNew(value);
  if (!draft) return null;
  const { original, line, description } = draft;
  if (!original) return [{ name: line, description }];
  return [
    {
      name: original.title,
      ...(line !== original.title && { title: line }),
      ...(description !== original.description && { description }),
    },
  ];
}

/** The words that no open tab has. A record of a newer version stays. */
const readableWords = (accountId: string, workspaceId: string) =>
  freeWords(accountId, workspaceId).flatMap(({ value, ...record }) => {
    const typed = typedWords(record.kind, value);
    return typed ? [{ ...record, typed }] : [];
  });
type KeptWords = ReturnType<typeof readableWords>[number];

/** The words as copies for a note. */
async function copiesOf(
  kept: readonly KeptWords[],
  nameOf: (taskId: string) => string | undefined = () => undefined,
): Promise<readonly AccessRecoveryCopy[]> {
  const { taskWordsText } = await import('../attention/task-change-words.ts');
  return kept.flatMap((record) =>
    record.typed.flatMap(({ name, title, description }, index) => {
      const path = (nameOf(record.taskId) ?? name)?.trim() || 'Task change';
      const words = {
        ...(title && { title }),
        ...(description?.trim() && { description }),
      };
      const isNew = record.kind === 'new' || record.kind === linesSlot;
      return Object.keys(words).length || (isNew && name?.trim())
        ? [
            {
              identity: `${record.key}:${String(index)}`,
              path,
              text: taskWordsText(path, words),
            },
          ]
        : [];
    }),
  );
}

/**
 * The words of a workspace that the person lost. `drop` removes them from this
 * device, when they are in another place. A viewer still sees the lines of the
 * workspace in a message.
 */
export const wordsOfLostWorkspace: TypedWords = async (
  accountId,
  workspaceId,
  removed,
) => {
  await findClosedTabs();
  const kept = readableWords(accountId, workspaceId).filter(
    ({ kind }) => removed || kind !== linesSlot,
  );
  if (!kept.length) return { copies: [], drop: () => {} };
  return {
    copies: await copiesOf(kept),
    drop() {
      if (removed)
        dropStrandedTasks(
          strandedTasks().filter((task) => task.workspaceId === workspaceId),
        );
      kept.forEach(dropFreeWords);
    },
  };
};

/**
 * Moves the words of deleted tasks, and the changes of completed ones, to notes, as the app does with the text of
 * a workspace that the person lost. Answers the message, or nothing.
 */
export async function keepDeletedWords(
  {
    store,
    accountId,
    workspace,
    workspaces,
  }: {
    readonly store: TaskWordsStore;
    readonly accountId: string;
    readonly workspace: Workspace;
    readonly workspaces: readonly Workspace[];
  },
  load = () => import('../../lib/workspace-recovery.ts'),
): Promise<WorkspaceRecoveryNotice | null> {
  const { workspaceId } = workspace;
  await findClosedTabs();
  const kept = readableWords(accountId, workspaceId).filter(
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
  const deleted = kept.filter(({ kind, taskId }) => {
    const task = tasks.get(taskId);
    const hasEditor =
      task && !task.trashedAt && (kind === 'steps' || task.state === 'open');
    return !hasEditor && !waiting.has(taskId);
  });
  if (!deleted.length) return null;
  const copies = await copiesOf(deleted, (id) => tasks.get(id)?.title);
  try {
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
  } catch {
    return {
      message:
        'Your unsent text is safe on this device. The app tries again when you open a task list.',
    };
  }
}
