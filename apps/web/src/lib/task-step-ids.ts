/**
 * The steps of an open task, each with an ID that stays while the task is open.
 * A change of this person is an operation on an ID, so it knows its line and
 * compares no words. Only a description that no operation here wrote is matched
 * with the one before it. The IDs stay in the memory of this page.
 *
 * An ID belongs to the words of this person. When another device changed a step
 * that this person types in, the typed words get their own line and keep the
 * ID, and the step of the other person gets a new one.
 */
import {
  addSteps,
  checkStep,
  stepBeside,
  stepWords,
  taskSteps,
  wordsOfStep,
  type LineChange,
  type StepChange,
} from './task-steps.ts';
import { matchSteps } from './task-step-match.ts';

/** The ID of the step on each line. */
type Ids = readonly (number | undefined)[];
export type KnownDescription = {
  readonly description: string;
  readonly ids: Ids;
};
/** The words and the check mark that the person sees. */
export type SeenStep = { readonly text: string; readonly done: boolean };
type Operation = (before: KnownDescription) => KnownDescription & StepChange;

const changedStep = (words: string | null) =>
  `${words ? `The step "${words}"` : 'A step with no words'} changed or is gone`;

/** How many steps have the words of the first step in `text`. */
export function countSteps(description: string, text: string): number {
  const [first] = taskSteps(addSteps('', text).description);
  return taskSteps(description).filter((step) => step.text === first?.text)
    .length;
}

export const stepOf = ({ description, ids }: KnownDescription, id: number) => {
  const line = ids.indexOf(id);
  return line < 0
    ? undefined
    : taskSteps(description).find((step) => step.line === line);
};

export function createStepIds() {
  let nextId = 0;
  const known = new Map<string, Ids>();
  let newest: KnownDescription = { description: '', ids: [] };
  /** All IDs in their order, also of the steps that went away. */
  let order: readonly number[] = [];

  function idsOf(description: string): Ids {
    const found = known.get(description);
    if (found) return found;
    const before = taskSteps(newest.description);
    const places = matchSteps(newest.description, description);
    const kept = new Map(
      [...places].map(([from, to]) => [
        to,
        newest.ids[before[from]?.line ?? -1],
      ]),
    );
    const ids: (number | undefined)[] = [];
    for (const [index, { line }] of taskSteps(description).entries())
      ids[line] = kept.get(index) ?? nextId++;
    known.set(description, ids);
    return ids;
  }

  /** Puts the change of some lines in the description and in the IDs. */
  function splice(
    { ids }: KnownDescription,
    { description, at, removed, added }: LineChange,
    id = () => nextId++,
  ): KnownDescription {
    const lines = [...ids];
    lines.length = Math.max(lines.length, at + removed);
    const steps = new Set(taskSteps(description).map(({ line }) => line));
    const placed = Array.from({ length: added }, (_, index) =>
      steps.has(at + index) ? id() : undefined,
    );
    return { description, ids: lines.toSpliced(at, removed, ...placed) };
  }

  /** The nearest step before this ID that is still there. */
  function stepBefore(before: KnownDescription, id: number) {
    for (let at = order.indexOf(id) - 1; at >= 0; at -= 1) {
      const step = stepOf(before, order[at] ?? -1);
      if (step) return step;
    }
    return undefined;
  }

  return {
    /** Whether the IDs of this description are known. */
    has: (description: string) => known.has(description),
    of: (description: string): KnownDescription => ({
      description,
      ids: idsOf(description),
    }),
    newest: () => newest,
    /** Takes a description as the newest one, and keeps the place of old IDs. */
    take(description: string) {
      newest = { description, ids: idsOf(description) };
      const now = newest.ids.filter((id) => id !== undefined);
      const present = new Set(now);
      for (const [index, id] of order.entries())
        if (!present.has(id))
          now.splice(now.indexOf(order[index - 1] ?? -1) + 1, 0, id);
      order = now;
    },
    /** The change of one description. The result keeps its IDs. */
    apply(operation: Operation, description: string): StepChange {
      const changed = operation({ description, ids: idsOf(description) });
      known.set(changed.description, changed.ids);
      return { description: changed.description, message: changed.message };
    },
    /** Gives a step the typed words. A step with no words goes away. */
    words:
      (
        id: number,
        typed: string,
        /** The step at the start. No words: this person removed it. */
        {
          text: seen,
          done,
        }: { readonly text: string | null; readonly done: boolean },
      ): Operation =>
      (before) => {
        const { description } = before;
        const text = stepWords(typed);
        const step = stepOf(before, id);
        if (step && step.text === seen)
          return splice(before, wordsOfStep(description, step, text), () => id);
        if (step?.text === text) return before;
        const changed = changedStep(seen);
        if (!text)
          return {
            ...before,
            message: step && `${changed}, so it was not removed.`,
          };
        const near = step ?? stepBefore(before, id);
        const other = {
          description,
          ids: before.ids.map((known) => (known === id ? nextId++ : known)),
        };
        return {
          ...splice(other, stepBeside(description, near, text, done), () => id),
          message:
            seen === null
              ? undefined
              : `${changed}. Your words are now a new step: "${text}"`,
        };
      },
    /** Checks a step off, or takes the check back. */
    done:
      (id: number, { text, done }: SeenStep): Operation =>
      (before) => {
        const step = stepOf(before, id);
        return step?.text === text
          ? {
              ...before,
              description: checkStep(before.description, step, done),
            }
          : {
              ...before,
              message: `${changedStep(text)}, so nothing was saved.`,
            };
      },
    /**
     * Adds a step for each line. An add that a page did not see the end of
     * gives `known`: how many steps had the words of the first line before it.
     * With more of them now, the add is already in the description.
     */
    add:
      (text: string, known?: number): Operation =>
      (before) =>
        known !== undefined && countSteps(before.description, text) > known
          ? before
          : splice(before, addSteps(before.description, text)),
  };
}
