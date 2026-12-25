/**
 * The list of steps in the details of a task: what the screen shows, the words
 * that are not saved, and the saves. Each save waits for the one before it.
 *
 * Typed words are a draft until their save ends. A save that fails keeps the
 * draft, and the next one tries it again. `task-step-ids.ts` says which step a
 * change goes to.
 */
import {
  createStepIds,
  stepOf,
  type KnownDescription,
  type SeenStep,
} from '../../lib/task-step-ids.ts';
import {
  descriptionBlocks,
  stepWords,
  type StepChange,
  type TaskStep,
} from '../../lib/task-steps.ts';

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
    /** The page closes, so no open editor of the task takes the change. */
    readonly isLast?: boolean;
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

export type StepList = ReturnType<typeof createStepList>;

/** Runs each work after the one before it. */
function createTurns() {
  let last: Promise<unknown> = Promise.resolve();
  let pending = 0;
  return {
    isBusy: () => pending > 0,
    inTurn<Result>(this: void, work: () => Promise<Result>): Promise<Result> {
      pending += 1;
      const result = last.then(work).finally(() => {
        pending -= 1;
      });
      last = result.catch(() => undefined);
      return result;
    },
  };
}

/** The blocks that the page shows. */
function createView() {
  let blocks: readonly StepListBlock[] = [];
  const listeners = new Set<() => void>();
  return {
    read: () => blocks,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    set(next: readonly StepListBlock[]) {
      blocks = next;
      for (const listener of listeners) listener();
    },
  };
}

/** The save of the page. It stays for the last changes when the page ends it. */
function createSave() {
  let save: ChangeDescription | undefined;
  let last: ChangeDescription | undefined;
  return {
    set(change: ChangeDescription | undefined) {
      save = change;
    },
    now: () => last ?? save,
    /** Answers whether each of the last changes is saved. */
    async last(changes: () => readonly Promise<unknown>[], end: () => void) {
      const current = save;
      if (!current) return true;
      last = (change, options) => current(change, { ...options, isLast: true });
      const results = await Promise.all(changes());
      last = undefined;
      end();
      return results.every(Boolean);
    },
  };
}

/** Quick presses of one box: each one turns the result of the press before it. */
function createPresses() {
  const presses = new Map<number, { done: boolean; count: number }>();
  return {
    start(id: number, seen: boolean) {
      const last = presses.get(id) ?? { done: seen, count: 0 };
      const done = !last.done;
      presses.set(id, { done, count: last.count + 1 });
      return done;
    },
    end(id: number) {
      const last = presses.get(id);
      if (last && last.count > 1)
        presses.set(id, { ...last, count: last.count - 1 });
      else presses.delete(id);
    },
  };
}

/** The blocks on the screen. A list keeps its key while it has one of its steps. */
function createBlocks() {
  let nextList = 0;
  const lists = new Map<number, number>();
  return (
    { description, ids }: KnownDescription,
    rowOf: (id: number, step: TaskStep) => StepRow,
  ): readonly StepListBlock[] => {
    const used = new Set<number>();
    return descriptionBlocks(description).map((block, index) => {
      if (block.kind === 'text')
        return { kind: 'text', key: `text ${index}`, text: block.text };
      const steps = block.steps.map((step) =>
        rowOf(ids[step.line] ?? -1, step),
      );
      const list =
        steps
          .map(({ id }) => lists.get(id))
          .find((known) => known !== undefined && !used.has(known)) ??
        nextList++;
      used.add(list);
      for (const { id } of steps) lists.set(id, list);
      return { kind: 'steps', key: `steps ${list}`, steps };
    });
  };
}

export function createStepList(first: string) {
  const ids = createStepIds();
  const save = createSave();
  const drafts = new Map<number, Draft>();
  const starts = new Map<number, Start>();
  const presses = createPresses();
  /** The steps that this person saved and the page does not show yet. */
  const saved = new Map<number, SeenStep>();
  let shown = ids.newest();
  /** How many descriptions of other devices came. */
  let arrivals = 0;
  /** How many presses of a pointer keep the rows. */
  let holds = 0;
  let next: string | undefined;
  /** The last message, until this person starts another action. */
  let told: string | undefined;
  const blocksOf = createBlocks();
  const { inTurn, isBusy } = createTurns();
  const view = createView();

  function render() {
    const blocks = blocksOf(shown, (id, step) => ({
      id,
      ...(saved.get(id) ?? { text: step.text, done: step.done }),
      typed: drafts.get(id)?.words,
    }));
    view.set(blocks);
  }

  function show(description: string) {
    if (holds) {
      next = description;
      return;
    }
    const isNew = !ids.has(description);
    if (isNew) arrivals += 1;
    // An older description of this person can come during a later change.
    if (isNew || !isBusy()) ids.take(description);
    shown = ids.of(description);
    if (isNew || !isBusy() || description === ids.newest().description)
      saved.clear();
    render();
  }

  const seenNow = (id: number): SeenStep | undefined =>
    saved.get(id) ?? stepOf(shown, id);

  /**
   * Runs one operation on the newest description. Answers null after a failure.
   * The page can ask for the change of one description more than one time.
   */
  async function run(
    operation: Parameters<typeof ids.apply>[0],
    words?: string,
    id?: number,
  ): Promise<Outcome> {
    const results = new Map<string, StepChange>();
    let arrived = arrivals;
    const result = await save.now()?.(
      (description) => {
        arrived = arrivals;
        const change =
          results.get(description) ?? ids.apply(operation, description);
        results.set(description, change);
        return change;
      },
      { words, told },
    );
    if (!result) return null;
    told = result.message ?? told;
    // A description that came during the save already has this change.
    if (arrived !== arrivals) return result;
    ids.take(result.description);
    if (shown.description === result.description) saved.clear();
    else if (id !== undefined)
      saved.set(id, stepOf(ids.newest(), id) ?? { text: '', done: false });
    return result;
  }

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
        text === start.text
          ? {}
          : await run(ids.words(id, words, start), words, id);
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

  /** Adds a step for each line. Answers false after a failure. */
  const add = (text: string) =>
    inTurn(async () => !text.trim() || !!(await run(ids.add(text), text)));

  show(first);
  return {
    view: view.read,
    subscribe: view.subscribe,
    /** The description and the save as the page has them now. */
    update(description: string, change: ChangeDescription | undefined) {
      save.set(change);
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
      const done = presses.start(id, !!(seen ?? draft?.start)?.done);
      const isRemoved = draft && !text && draft.start.text !== '';
      const words = leave(id);
      return inTurn(async () => {
        if ((await words) && !isRemoved)
          await run(ids.done(id, { text, done }), undefined, id);
        presses.end(id);
        render();
      });
    },
    add,
    /**
     * Saves all typed words, and `text` as new steps, before the page takes the
     * save away. Answers false after a failure. Then the list shows only the
     * description of the page, because these changes do not stay in it.
     */
    keep: (text: string) =>
      save.last(
        () => [...Array.from(drafts.keys(), leave), add(text)],
        () => show(shown.description),
      ),
  };
}
