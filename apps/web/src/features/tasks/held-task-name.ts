import { isComposingKey } from '@tidynotebook/ui';
import { holdTyping } from '../../shell/held-typing.ts';

/** The keys of a person before the name field of a task is there. */
export type HeldTaskName = {
  readonly settled: () => Promise<void>;
  /** Answers the text. Each line break in it is a press on Enter. */
  readonly end: () => string;
  /** Changes what Escape does. */
  readonly cancelWith: (cancel: () => void) => void;
};

/** The keys after a command that opens the add line on another page. */
let coming: HeldTaskName | null = null;

export const isTaskNameComing = (): boolean => coming !== null;

/** Takes the keys of a command over, or gives `null`. */
export function takeComingTaskName(): HeldTaskName | null {
  const name = coming;
  coming = null;
  return name;
}

/** `cancel` runs when the person presses Escape. */
export function holdTaskName(cancel: () => void): HeldTaskName {
  const arrived = takeComingTaskName();
  if (arrived) {
    arrived.cancelWith(cancel);
    return arrived;
  }
  let onCancel = cancel;
  const typing = holdTyping('Task name', () => onCancel());
  const field = document.activeElement;
  const ended = new AbortController();
  let lines = '';
  let pressed = false;
  const { signal } = ended;
  document.addEventListener(
    'keydown',
    (event) => {
      if (
        event.key !== 'Enter' ||
        event.target !== field ||
        !(field instanceof HTMLInputElement) ||
        isComposingKey(event)
      )
        return;
      event.preventDefault();
      if (event.repeat) return;
      lines += field.value + '\n';
      field.value = '';
    },
    { signal },
  );
  // A menu or a dialog that closes gives the focus back to the page. Only a
  // press of the person takes it from this field.
  document.addEventListener('pointerdown', () => (pressed = true), {
    capture: true,
    signal,
  });
  document.addEventListener(
    'focusin',
    (event) => {
      if (!pressed && event.target !== field) typing.focus();
    },
    { signal },
  );
  // The second click of a double press opens the same field.
  document.addEventListener(
    'click',
    (event) => {
      if (event.detail < 2) return;
      pressed = false;
      typing.focus();
    },
    { signal },
  );
  return {
    settled: typing.settled,
    end: () => {
      ended.abort();
      return lines + typing.end();
    },
    cancelWith: (next) => {
      onCancel = next;
    },
  };
}

/**
 * Runs a command that opens the add line, maybe on another page. The keys after
 * it do not change the open note: the add line takes them over.
 */
export function holdComingTaskName(open: () => void): void {
  const field = document.getElementById('task-title');
  if (field) field.focus();
  else {
    takeComingTaskName()?.end();
    coming = holdTaskName(() => takeComingTaskName()?.end());
  }
  open();
}
