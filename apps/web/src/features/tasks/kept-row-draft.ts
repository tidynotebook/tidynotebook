/** The drafts of the task editors, which stay on this device until a save. */
import type { RefObject } from 'react';
import type { Task } from '@tidynotebook/core';
import { keptAccountId } from '../../app/kept-account.ts';
import { createTaskWords } from '../../lib/task-words.ts';
import {
  untouchedDraft,
  type DraftDescription,
  type KeptRowDraft,
  type RowDraft,
} from './row-draft.ts';
import type { UnsavedTask } from './unsaved-tasks.ts';

type Words = { readonly title: string; readonly description: string };

/** A draft of a new task, with the words that another page gave to it. */
type NewDraft = RowDraft & { readonly from?: string };

const isObject = (value: unknown): value is Readonly<Record<string, unknown>> =>
  value !== null && typeof value === 'object';

const isChoice = (value: unknown): boolean =>
  value === null || typeof value === 'string';

/** Whether a record of this device is a draft that this version wrote. */
function isDraft(value: unknown): value is NewDraft {
  return (
    isObject(value) &&
    typeof value.line === 'string' &&
    typeof value.description === 'string' &&
    typeof value.workspaceId === 'string' &&
    [value.date, value.time, value.assignee].every(isChoice) &&
    (value.priority === null || typeof value.priority === 'number') &&
    isObject(value.ranges) &&
    Array.isArray(value.ranges.plain) &&
    Array.isArray(value.ranges.assigneeChoices)
  );
}

/** The draft of a record of this device, or nothing. */
export const readNew = (value: unknown): NewDraft | null =>
  isDraft(value) ? value : null;

/** Whether the person set something with the options below the words. */
const hasChoices = (draft: RowDraft): boolean =>
  draft.repeat !== undefined ||
  [draft.date, draft.time, draft.assignee, draft.priority].some(
    (choice) => choice !== null,
  );

/** Whether the person changed something in the editor of a task. */
const isChanged = (draft: RowDraft): boolean =>
  draft.line !== draft.original?.title ||
  draft.description !== draft.original.description ||
  hasChoices(draft);

const isTaken = (choice: string | null, saved: string | undefined): boolean =>
  choice === null || choice === (saved ?? '');

/**
 * Whether the task has all of a kept draft. A page can end after a save and
 * before it removes the draft. The server would refuse the next edit from that
 * draft, because its start is older than the save.
 */
const isSaved = (draft: RowDraft, task: Task): boolean =>
  task.revision > (draft.original?.revision ?? task.revision) &&
  draft.line.trim() === task.title &&
  draft.description === task.description &&
  isTaken(draft.date, task.due?.date) &&
  isTaken(draft.time, task.due?.time) &&
  isTaken(draft.assignee, task.assigneeId ?? undefined) &&
  (draft.priority === null || draft.priority === task.priority) &&
  draft.repeat === undefined;

/**
 * A draft in the memory of the page, which `keep` writes to this device. A
 * sync change that moves the row can mount a new editor, which reads it again.
 */
function openDraft(
  untouched: RowDraft,
  kept: RowDraft | undefined,
  keep: (draft: RowDraft) => void,
  words: { readonly end: () => void; readonly release: () => void },
): KeptRowDraft {
  let latest = kept ?? untouched;
  let isKept = kept !== undefined;
  let hasEnded = false;
  function write(draft: RowDraft) {
    // React can run the last effect of an editor after it closes.
    if (hasEnded) return;
    latest = draft;
    keep(draft);
  }
  const type = (line: string, description: string): void => {
    if (line !== latest.line || description !== latest.description)
      write({ ...latest, line, description });
  };
  const restart = (): void => {
    words.release();
    isKept = false;
    latest = { ...untouched, line: '', description: '' };
  };
  return {
    isKept: () => isKept,
    hasOptions: () =>
      hasChoices(latest) || latest.workspaceId !== untouched.workspaceId,
    read: () => latest,
    write,
    type,
    restart,
    join(line, description) {
      if (line !== untouched.line || description !== untouched.description) {
        if (isKept) {
          words.release();
          isKept = false;
          latest = untouched;
        }
        type(line, description);
      }
      return latest;
    },
    end: () => {
      hasEnded = true;
      words.end();
    },
  };
}

/**
 * The draft of a new task. It starts with the words that this device kept, or
 * with the `offered` ones.
 */
export function openNewTask({
  workspaceId,
  workspaceIds,
  offered,
  day,
  isFirst,
}: {
  workspaceId: string;
  /** The workspaces that the new task can go to. */
  workspaceIds: readonly string[];
  offered: Words;
  /** The day that the person chose in the list, or nothing. */
  day: string;
  /** Whether the line opens now. The next task after a save starts empty. */
  isFirst: boolean;
}): KeptRowDraft {
  const words = createTaskWords(keptAccountId() ?? '', 'new', readNew);
  const from =
    offered.title || offered.description
      ? JSON.stringify([offered.title, offered.description])
      : undefined;
  const found = isFirst
    ? words.find(
        workspaceIds,
        (draft) => from === undefined || draft.from === from,
      )
    : null;
  return openDraft(
    untouchedDraft({ workspaceId, ...offered }),
    found ? { ...found.value, date: day ? null : found.value.date } : undefined,
    (now) => {
      if (now.line.trim() || now.description.trim())
        words.write(now.workspaceId, {
          ...now,
          date: now.date ?? (day || null),
          ...(from === undefined ? {} : { from }),
        });
      else words.clear();
    },
    words,
  );
}

/**
 * The draft of the editor of a task. It goes on with the words of an edit that
 * `ended` with no save. Their start stays, so a save finds a newer change.
 */
export function openRowDraft(
  task: Task,
  description: RefObject<DraftDescription | null>,
  ended?: Pick<UnsavedTask, 'line' | 'description' | 'start'>,
): KeptRowDraft {
  const words = createTaskWords(
    keptAccountId() ?? '',
    `edit:${task.id}`,
    (value) => {
      const draft = readNew(value);
      const original = draft?.original;
      return draft && isObject(original) && original.id === task.id
        ? draft
        : null;
    },
  );
  const keep = (now: RowDraft): void => {
    if (isChanged(now)) words.write(task.workspaceId, now);
    else words.clear();
  };
  const kept = words.find([task.workspaceId])?.value;
  if (!ended) {
    const isLeft = kept !== undefined && isSaved(kept, task);
    if (isLeft) words.clear();
    return {
      ...openDraft(
        untouchedDraft(task, task),
        isLeft ? undefined : kept,
        keep,
        words,
      ),
      description,
    };
  }
  const isSame =
    kept?.line === ended.line && kept.description === ended.description;
  if (!isSame) words.release();
  const { start = task } = ended;
  const base = isSame
    ? kept
    : {
        ...untouchedDraft(start, start),
        line: ended.line,
        description: ended.description,
      };
  keep(base);
  return { ...openDraft(base, undefined, keep, words), description };
}
