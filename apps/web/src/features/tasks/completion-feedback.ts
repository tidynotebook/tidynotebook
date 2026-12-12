import type { Task } from '@tidynotebook/core';

export const completionPauseMs = 500;
const rowExitMs = 200;

type Completion = {
  task: Task;
  completionId: string;
  mutationId: string;
  save: () => Promise<boolean>;
  reopen: (mutationId: string) => Promise<boolean>;
  onExit: () => void;
};

type Attempt = Completion & {
  phase: 'checked' | 'leaving' | 'hidden' | 'restoring';
  saved: Promise<boolean>;
  ready: boolean;
  undoId?: string;
  undoFailed?: boolean;
  animateReturn?: boolean;
  timer?: ReturnType<typeof setTimeout> | undefined;
};

export function taskKey(task: Task) {
  return task.workspaceId + task.id;
}

export function createCompletionFeedback(
  refresh: () => void,
  reducedMotion: () => boolean,
) {
  const attempts = new Map<string, Attempt>();
  let latest: Attempt | undefined;

  function dismiss(attempt: Attempt) {
    if (latest !== attempt) return;
    latest = undefined;
    refresh();
  }

  function remove(attempt: Attempt) {
    clearTimeout(attempt.timer);
    if (attempts.get(taskKey(attempt.task)) !== attempt) return;
    attempts.delete(taskKey(attempt.task));
    refresh();
  }

  function start(completion: Completion) {
    const key = taskKey(completion.task);
    if (attempts.has(key)) return Promise.resolve(false);
    const attempt: Attempt = {
      ...completion,
      phase: 'checked',
      ready: false,
      saved: completion.save(),
    };
    attempts.set(key, attempt);
    latest = attempt;
    attempt.timer = setTimeout(() => {
      attempt.onExit();
      attempt.phase = reducedMotion() ? 'hidden' : 'leaving';
      refresh();
      if (attempt.phase === 'leaving') {
        attempt.timer = setTimeout(() => {
          attempt.phase = 'hidden';
          refresh();
        }, rowExitMs);
      }
    }, completionPauseMs);
    refresh();
    void attempt.saved.then((saved) => {
      if (attempts.get(key) !== attempt && latest !== attempt) return;
      if (saved) {
        attempt.ready = true;
        refresh();
      } else {
        remove(attempt);
        dismiss(attempt);
      }
    });
    return attempt.saved;
  }

  async function undo(attempt: Attempt, mutationId: string) {
    if (attempt.phase === 'restoring') return false;
    const key = taskKey(attempt.task);
    const current = attempts.get(key);
    if (current && current !== attempt) return false;
    clearTimeout(attempt.timer);
    attempt.timer = undefined;
    attempt.animateReturn = attempt.phase === 'hidden' && !reducedMotion();
    attempt.phase = 'restoring';
    attempt.undoFailed = false;
    attempts.set(key, attempt);
    if (attempt.animateReturn) {
      attempt.timer = setTimeout(() => {
        attempt.timer = undefined;
        refresh();
      }, rowExitMs);
    }
    refresh();
    if (!(await attempt.saved)) return false;
    const saved = await attempt.reopen(mutationId);
    if (attempts.get(key) !== attempt) return saved;
    if (saved) {
      attempt.undoId = mutationId;
      dismiss(attempt);
      refresh();
      return true;
    }
    attempt.phase = 'hidden';
    attempt.undoFailed = true;
    refresh();
    return false;
  }

  function observe(
    tasks: ReadonlyMap<string, Task>,
    unapplied: (task: Task) => ReadonlySet<string> | undefined,
  ) {
    if (
      latest &&
      (unapplied(latest.task)?.has(latest.mutationId) ||
        tasks.get(taskKey(latest.task))?.trashedAt)
    )
      dismiss(latest);
    for (const [key, attempt] of attempts) {
      const task = tasks.get(key);
      const failed = unapplied(attempt.task);
      if (
        failed?.has(attempt.mutationId) ||
        (attempt.undoId && failed?.has(attempt.undoId)) ||
        task?.trashedAt
      ) {
        remove(attempt);
        dismiss(attempt);
      } else if (task) {
        const sameOccurrence = isOccurrence(task, attempt.task);
        const reopened = task.revision >= attempt.task.revision + 2;
        if (attempt.phase === 'hidden' && (!sameOccurrence || reopened)) {
          remove(attempt);
          if (sameOccurrence) dismiss(attempt);
        } else if (attempt.undoId && !attempt.timer && reopened) {
          remove(attempt);
        }
      }
    }
  }

  return {
    attempts,
    get notice() {
      return latest?.ready ? latest : undefined;
    },
    start,
    undo,
    dismiss,
    observe,
    clear() {
      for (const attempt of attempts.values()) clearTimeout(attempt.timer);
      attempts.clear();
      latest = undefined;
    },
  };
}

function isOccurrence(task: Task, original: Task) {
  return task.state === 'open' && task.occurrenceId === original.occurrenceId;
}

export type CompletionFeedback = ReturnType<typeof createCompletionFeedback>;

export function tasksDuringCompletion(
  tasks: ReadonlyMap<string, Task>,
  attempts: CompletionFeedback['attempts'],
) {
  const visible: Task[] = [];
  for (const [key, task] of tasks) {
    const attempt = attempts.get(key);
    if (!attempt || task.trashedAt) visible.push(task);
    else if (attempt.phase !== 'hidden') {
      visible.push(isOccurrence(task, attempt.task) ? task : attempt.task);
    } else if (!isOccurrence(task, attempt.task)) visible.push(task);
  }
  return visible;
}
