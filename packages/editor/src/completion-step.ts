/** Makes the choice of a row in a completion list an undo step of its own. */
import {
  closeCompletion,
  insertCompletionText,
  pickedCompletion,
  type Completion,
  type CompletionResult,
  type CompletionSource,
} from '@codemirror/autocomplete';
import type { EditorState, TransactionSpec } from '@codemirror/state';
import { asOwnStep } from './move-by-one.ts';

/** What a choice needs of the view. */
type ChoiceView = {
  readonly state: EditorState;
  readonly dispatch: (spec: TransactionSpec) => void;
};

/** Writes the text of a row in place of the typed text. */
export function writeChoice(
  view: ChoiceView,
  option: Completion,
  text: string,
  from: number,
  to: number,
): void {
  asOwnStep(view.state, () =>
    view.dispatch({
      ...insertCompletionText(view.state, text, from, to),
      annotations: pickedCompletion.of(option),
    }),
  );
}

function withOwnStep(option: Completion): Completion {
  const { apply = option.label } = option;
  return {
    ...option,
    apply: (view, _option, from, to): void => {
      if (typeof apply === 'function')
        asOwnStep(view.state, () => apply(view, option, from, to));
      // A row that stands in the text already changes nothing.
      else if (view.state.sliceDoc(from, to) === apply) closeCompletion(view);
      else writeChoice(view, option, apply, from, to);
    },
  };
}

function withOwnSteps(result: CompletionResult | null) {
  return result && { ...result, options: result.options.map(withOwnStep) };
}

/**
 * The source with choices that one undo takes back alone. The undo manager of
 * a live note joins edits that are near in time, so an undo directly after a
 * choice also took the text that was typed before it.
 */
export function choicesAsOwnSteps(source: CompletionSource): CompletionSource {
  return (context) => {
    const result = source(context);
    return result instanceof Promise
      ? result.then(withOwnSteps)
      : withOwnSteps(result);
  };
}
