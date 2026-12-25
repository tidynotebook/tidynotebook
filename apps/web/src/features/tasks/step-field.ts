/**
 * One step in the details of a task: its check box and the field with its
 * words. Each save waits for the one before it.
 *
 * - No draft: the field shows the step.
 * - A draft: the typed words, and the words that the person started from. A
 *   step that changed on another device while the person types does not change
 *   them.
 * - A save ends the draft. Words that were typed during the save stay a draft
 *   of the step that got the saved words.
 * - A save that fails keeps the draft, and the next one tries it again.
 *
 * The step of a change is the one that the field shows when the change runs.
 * Only after the words went to a new step, because another device changed the
 * step, does the rest of that draft and its check mark belong to the new step.
 */
import {
  setStepDone,
  setStepWords,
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
  },
) => Promise<StepChange | null>;

type Draft = {
  readonly words: string;
  /** The words that the person started from, or null after a removal. */
  readonly seen: string | null;
  /** The new step that got the first part of the words. */
  readonly beside?: TaskStep | undefined;
};

/** What the last save of typed words did. No step has words that were removed. */
type Saved = {
  readonly step?: TaskStep | undefined;
  readonly beside: boolean;
  readonly message?: string | undefined;
};

export type StepField = ReturnType<typeof createStepField>;

export function createStepField(
  first: TaskStep,
  /** Shows the typed words, or the words of the step again. */
  show: (words: string | undefined) => void,
) {
  /** The step as the page or the last save of this field has it. */
  let known = first;
  let change: ChangeDescription | undefined;
  let draft: Draft | undefined;
  /** The draft whose save is in the queue. */
  let left: Draft | undefined;
  let saved: Saved | undefined;
  let last = Promise.resolve();
  let pressed: boolean | undefined;
  let presses = 0;

  function keep(next: Draft | undefined) {
    draft = next;
    show(next?.words);
  }

  function inTurn(work: () => Promise<void>) {
    last = last.then(work);
    return last;
  }

  async function write({ words, seen, beside }: Draft) {
    if (stepWords(words) === seen)
      return { step: { ...(beside ?? known), text: seen }, beside: !!beside };
    const result = await change?.(
      (description) => setStepWords(description, beside ?? known, words, seen),
      { words },
    );
    if (!result) return undefined;
    const { step, message } = result;
    const other = !!beside || !!message;
    if (step && !other) known = step;
    return { step, beside: other, message };
  }

  async function save() {
    const saving = draft;
    if (!saving) return;
    saved = await write(saving);
    if (!saved) {
      left = undefined;
      return;
    }
    if (draft === saving) return keep(undefined);
    if (!draft) return;
    const { step, beside, message } = saved;
    draft = {
      words: draft.words,
      seen: step ? step.text : message ? saving.seen : null,
      beside: beside ? step : undefined,
    };
  }

  function leave() {
    left = draft;
    return inTurn(save);
  }

  /** Marks the step that the person sees, or the one that got the words. */
  async function mark(done: boolean, typed: boolean, seen: string) {
    if (!typed || (saved?.step && !saved.beside)) {
      const text = typed ? saved?.step?.text : seen;
      const result = await change?.((description) =>
        setStepDone(description, known, done, text),
      );
      if (result?.step) known = result.step;
      return;
    }
    const { step, message } = saved ?? {};
    if (!step) return;
    const result = await change?.(
      (description) => setStepDone(description, step, done),
      { told: message },
    );
    if (result?.step) saved = { step: result.step, beside: true, message };
  }

  return {
    /** The step and the save as the page has them now. */
    update(step: TaskStep, save: ChangeDescription | undefined) {
      known = step;
      change = save;
    },
    type(words: string) {
      keep({
        words,
        seen: draft ? draft.seen : known.text,
        beside: draft?.beside,
      });
    },
    /** Takes back the typed words. Answers false when there are none. */
    cancel() {
      if (!draft) return false;
      keep(undefined);
      return true;
    },
    /** Saves the typed words. */
    leave,
    /** Checks the step off, or takes the check back, after its words are saved. */
    press() {
      const done = !(pressed ?? known.done);
      const typed = !!draft;
      const seen = known.text;
      pressed = done;
      presses += 1;
      if (draft && draft !== left) void leave();
      return inTurn(async () => {
        await mark(done, typed, seen);
        presses -= 1;
        if (!presses) pressed = undefined;
      });
    },
  };
}
