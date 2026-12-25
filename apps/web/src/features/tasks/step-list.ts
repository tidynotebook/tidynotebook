/**
 * The steps of the open task, each with an ID that stays while the task is
 * open. A change of this person is an operation on an ID, so it knows its line
 * and compares no words. Only a description that no operation here wrote is
 * matched with the one before it. The IDs stay in the memory of this page.
 *
 * An ID belongs to the words of this person. When another device changed a step
 * that this person types in, the typed words get their own line and keep the
 * ID, and the step of the other person gets a new one.
 */
import {
  addSteps,
  checkStep,
  descriptionBlocks,
  stepBeside,
  stepWords,
  taskSteps,
  wordsOfStep,
  type LineChange,
  type StepChange,
} from '../../lib/task-steps.ts';
import { matchSteps } from '../../lib/task-step-match.ts';

/**
 * Saves a change of the description, and states its message, or the message
 * `told` that was there before. Answers null after a failure, which the page
 * states with the typed `words`.
 */
export type ChangeDescription = (
  change: (description: string) => StepChange,
  options?: {
    readonly words?: string | undefined;
    readonly told?: string | undefined;
  },
) => Promise<StepChange | null>;

export type StepRow = {
  readonly id: number;
  readonly text: string;
  readonly done: boolean;
  /** Words that are not saved. */
  readonly typed: string | undefined;
};

export type StepListBlock =
  | { readonly kind: 'text'; readonly key: string; readonly text: string }
  | {
      readonly kind: 'steps';
      readonly key: string;
      readonly steps: readonly StepRow[];
    };

/** The ID of the step on each line. */
type Ids = readonly (number | undefined)[];
type Known = { readonly description: string; readonly ids: Ids };
type Seen = { readonly text: string; readonly done: boolean };
/** The step that the person started from. The later drafts of it share this. */
type Start = {
  /** Null after this person removed the step. */
  text: string | null;
  readonly done: boolean;
  /** How many saves of these drafts did not end. */
  saves: number;
};
/** What the person must know after a save, or null after a failure. */
type Outcome = { readonly message?: string | undefined } | null;
type Draft = {
  readonly words: string;
  readonly start: Start;
  saving?: Promise<Outcome> | undefined;
};

const changedStep = (words: string | null) =>
  `${words ? `The step "${words}"` : 'A step with no words'} changed or is gone`;

export type StepList = ReturnType<typeof createStepList>;

export function createStepList(first: string) {
  let nextId = 0;
  let nextList = 0;
  let save: ChangeDescription | undefined;
  const known = new Map<string, Ids>();
  /** The list on the screen that each step is in, so a list keeps its place. */
  const lists = new Map<number, number>();
  const drafts = new Map<number, Draft>();
  const starts = new Map<number, Start>();
  const presses = new Map<number, { done: boolean; count: number }>();
  /** The steps that this person saved and the page does not show yet. */
  const saved = new Map<number, Seen>();
  let newest: Known = { description: '', ids: [] };
  /** All IDs in their order, also of the steps that went away. */
  let order: readonly number[] = [];
  let shown = newest;
  /** How many descriptions of other devices came. */
  let arrivals = 0;
  /** How many presses of a pointer keep the rows. */
  let holds = 0;
  let next: string | undefined;
  /** The last message, until this person starts another action. */
  let told: string | undefined;
  let last: Promise<unknown> = Promise.resolve();
  let pending = 0;
  let view: readonly StepListBlock[] = [];
  const listeners = new Set<() => void>();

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

  /** Takes a description as the newest one, and keeps the place of old IDs. */
  function take(description: string) {
    newest = { description, ids: idsOf(description) };
    const now = newest.ids.filter((id) => id !== undefined);
    const present = new Set(now);
    for (const [index, id] of order.entries())
      if (!present.has(id))
        now.splice(now.indexOf(order[index - 1] ?? -1) + 1, 0, id);
    order = now;
  }

  function render() {
    const used = new Set<number>();
    view = descriptionBlocks(shown.description).map((block, index) => {
      if (block.kind === 'text')
        return { kind: 'text', key: `text ${index}`, text: block.text };
      const steps = block.steps.map((step) => {
        const id = shown.ids[step.line] ?? -1;
        const { text, done } = saved.get(id) ?? step;
        return { id, text, done, typed: drafts.get(id)?.words };
      });
      const list =
        steps
          .map(({ id }) => lists.get(id))
          .find((known) => known !== undefined && !used.has(known)) ??
        nextList++;
      used.add(list);
      for (const { id } of steps) lists.set(id, list);
      return { kind: 'steps', key: `steps ${list}`, steps };
    });
    for (const listener of listeners) listener();
  }

  function show(description: string) {
    if (holds) {
      next = description;
      return;
    }
    const isNew = !known.has(description);
    if (isNew) arrivals += 1;
    // An older description of this person can come during a later change.
    if (isNew || !pending) take(description);
    shown = { description, ids: idsOf(description) };
    if (isNew || !pending || description === newest.description) saved.clear();
    render();
  }

  const seenNow = (id: number): Seen | undefined => {
    const line = shown.ids.indexOf(id);
    return (
      saved.get(id) ??
      taskSteps(shown.description).find((step) => step.line === line)
    );
  };

  function inTurn<Result>(work: () => Promise<Result>): Promise<Result> {
    pending += 1;
    const result = last.then(work).finally(() => {
      pending -= 1;
    });
    last = result.catch(() => undefined);
    return result;
  }

  /**
   * Runs one operation on the newest description. Answers null after a failure.
   * The page can ask for the change of one description more than one time.
   */
  async function run(
    operation: (before: Known) => Known & { message?: string | undefined },
    words?: string,
    id?: number,
  ): Promise<Outcome> {
    const results = new Map<string, StepChange>();
    let arrived = arrivals;
    const result = await save?.(
      (description) => {
        arrived = arrivals;
        const done = results.get(description);
        if (done) return done;
        const changed = operation({ description, ids: idsOf(description) });
        known.set(changed.description, changed.ids);
        const { message } = changed;
        const change = { description: changed.description, message };
        results.set(description, change);
        return change;
      },
      { words, told },
    );
    if (!result) return null;
    told = result.message ?? told;
    // A description that came during the save already has this change.
    if (arrived !== arrivals) return result;
    take(result.description);
    if (shown.description === result.description) saved.clear();
    else if (id !== undefined)
      saved.set(id, stepOf(newest, id) ?? { text: '', done: false });
    return result;
  }

  /** Puts the change of some lines in the description and in the IDs. */
  function splice(
    { ids }: Known,
    { description, at, removed, added }: LineChange,
    id = () => nextId++,
  ): Known {
    const lines = [...ids];
    lines.length = Math.max(lines.length, at + removed);
    const steps = new Set(taskSteps(description).map(({ line }) => line));
    const placed = Array.from({ length: added }, (_, index) =>
      steps.has(at + index) ? id() : undefined,
    );
    return { description, ids: lines.toSpliced(at, removed, ...placed) };
  }

  const stepOf = ({ description, ids }: Known, id: number) => {
    const line = ids.indexOf(id);
    return line < 0
      ? undefined
      : taskSteps(description).find((step) => step.line === line);
  };

  /** The nearest step before this ID that is still there. */
  function stepBefore(before: Known, id: number) {
    for (let at = order.indexOf(id) - 1; at >= 0; at -= 1) {
      const step = stepOf(before, order[at] ?? -1);
      if (step) return step;
    }
    return undefined;
  }

  const setWords =
    (id: number, { words, start: { text: seen, done } }: Draft) =>
    (before: Known): Known & { message?: string | undefined } => {
      const { description } = before;
      const text = stepWords(words);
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
    };

  const setDone =
    (id: number, { text, done }: Seen) =>
    (before: Known): Known & { message?: string | undefined } => {
      const step = stepOf(before, id);
      return step?.text === text
        ? { ...before, description: checkStep(before.description, step, done) }
        : {
            ...before,
            message: `${changedStep(text)}, so nothing was saved.`,
          };
    };

  const forgetStart = (id: number) => {
    if (!drafts.has(id) && !starts.get(id)?.saves) starts.delete(id);
  };

  /** Saves the typed words of a step. Answers null after a failure. */
  function leave(id: number): Promise<Outcome> {
    const draft = drafts.get(id);
    if (!draft) return Promise.resolve({});
    if (draft.saving) return draft.saving;
    const { words, start } = draft;
    start.saves += 1;
    draft.saving = inTurn(async () => {
      const text = stepWords(words);
      const result =
        text === start.text ? {} : await run(setWords(id, draft), words, id);
      start.saves -= 1;
      draft.saving = undefined;
      if (result) {
        if (text !== start.text && (text || !result.message))
          start.text = text || null;
        if (drafts.get(id) === draft) drafts.delete(id);
      }
      forgetStart(id);
      render();
      return result;
    });
    return draft.saving;
  }

  show(first);
  return {
    view: () => view,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    /** The description and the save as the page has them now. */
    update(description: string, change: ChangeDescription | undefined) {
      save = change;
      if (description !== (next ?? shown.description)) show(description);
    },
    /** Keeps the rows in their places while a pointer is down. */
    hold() {
      holds += 1;
      told = undefined;
    },
    release: () => {
      holds -= 1;
      if (holds) return;
      const description = next;
      next = undefined;
      if (description !== undefined) show(description);
    },
    type(id: number, words: string) {
      const { text = null, done = false } = seenNow(id) ?? {};
      const start = starts.get(id) ?? { text, done, saves: 0 };
      starts.set(id, start);
      drafts.set(id, { words, start });
      told = undefined;
      render();
    },
    /** Takes back the typed words. Answers false when there are none. */
    cancel(id: number) {
      const isTyped = drafts.delete(id);
      forgetStart(id);
      if (isTyped) render();
      return isTyped;
    },
    leave,
    /** Checks a step off, or takes the check back, after its words are saved. */
    press(id: number) {
      const draft = drafts.get(id);
      const seen = seenNow(id);
      const text = draft ? stepWords(draft.words) : (seen?.text ?? '');
      const press = presses.get(id) ?? {
        done: !!(seen ?? draft?.start)?.done,
        count: 0,
      };
      const done = !press.done;
      presses.set(id, { done, count: press.count + 1 });
      const isRemoved = draft && !text && draft.start.text !== '';
      const words = leave(id);
      return inTurn(async () => {
        const saved = await words;
        if (saved && !isRemoved)
          await run(setDone(id, { text, done }), undefined, id);
        const { count = 1, done: last = done } = presses.get(id) ?? {};
        if (count > 1) presses.set(id, { done: last, count: count - 1 });
        else presses.delete(id);
        render();
      });
    },
    /** Adds a step for each line. Answers false after a failure. */
    add: (text: string) =>
      inTurn(
        async () =>
          !!(await run(
            (before) => splice(before, addSteps(before.description, text)),
            text,
          )),
      ),
  };
}
