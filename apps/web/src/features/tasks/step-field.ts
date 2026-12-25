/**
 * One step in the details of a task: its check box and the field with its
 * words. Each save waits for the one before it, because that one can change
 * the words that name the step.
 *
 * - No draft: the field shows the step.
 * - A draft: the typed words, with the step that they replace. A step that
 *   changed on another device while the person types does not change it.
 * - A save ends the draft. Words that were typed during the save stay a draft
 *   of the saved step.
 * - A save that fails keeps the draft, and the next one tries it again.
 */
import {
  setStepDone,
  setStepWords,
  stepWords,
  type StepChange,
  type TaskStep,
} from '../../lib/task-steps.ts';

/**
 * Saves a change of the description, and states its message. Answers null
 * after a failure, which the page states with the typed `words`.
 */
export type ChangeDescription = (
  change: (description: string) => StepChange,
  words?: string,
) => Promise<StepChange | null>;

type Draft = {
  readonly words: string;
  readonly from: TaskStep;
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

  async function save() {
    const saving = draft;
    if (!saving) return;
    const { words, from } = saving;
    let step = from;
    if (stepWords(words) !== from.text) {
      const saved = await change?.(
        (description) => setStepWords(description, from, words, known),
        words,
      );
      if (!saved) return;
      // Words for a step that this save removed must not find another one.
      step = saved.step ?? { ...from, text: '' };
      // With a message, the words are in another step than the one of the field.
      if (!saved.message) known = step;
    }
    if (draft === saving) keep(undefined);
    else if (draft) draft = { words: draft.words, from: step };
  }

  return {
    /** The step and the save as the page has them now. */
    update(step: TaskStep, save: ChangeDescription | undefined) {
      known = step;
      change = save;
    },
    type(words: string) {
      keep({ words, from: draft?.from ?? known });
    },
    /** Takes back the typed words. Answers false when there are none. */
    cancel() {
      if (!draft) return false;
      keep(undefined);
      return true;
    },
    /** Saves the typed words. */
    leave: () => inTurn(save),
    /** Checks the step off, or takes the check back, after its words are saved. */
    press() {
      const done = !(pressed ?? known.done);
      pressed = done;
      presses += 1;
      return inTurn(async () => {
        const step = known;
        const saved = await change?.((description) =>
          setStepDone(description, step, done),
        );
        if (saved?.step) known = saved.step;
        presses -= 1;
        if (!presses) pressed = undefined;
      });
    },
  };
}
