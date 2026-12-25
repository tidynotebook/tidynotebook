/**
 * Stops the input of the page while an update stores its words.
 *
 * The page stays on the screen for a moment after its last store, and a letter
 * that a person types in that moment is in no store when the page reloads. So
 * the page takes no letter from the last store until the reload. A page that
 * cannot update takes input again, with the cursor where it was.
 */

/** The input of this page, as an update needs it. */
export type PageInput = {
  /** Whether the page has typed words that only a person can store. */
  readonly openWords: () => boolean;
  /** Stops the input. It ends when the words on the screen are in the page. */
  readonly hold: () => Promise<void>;
  /** Gives the input back, with the focus where it was. */
  readonly release: () => void;
};

/** Marks a field that stores its words when it loses the focus. */
export const savesOnLeave = { 'data-saves-on-leave': '' } as const;

/** Marks a form that stays open while its store has all of its words. */
export const allWordsSaved = { 'data-all-words-saved': '' } as const;

/** Marks a control that a person can use while the page takes no input. */
export const usableDuringUpdate = { 'data-usable-during-update': '' } as const;

/**
 * The editor and an input method hand over the last letters in tasks of their
 * own, up to 50 milliseconds after the field loses the focus.
 */
const lastLettersMs = 100;

const wordFields =
  'textarea, input:not([type]), input:is([type="text"], [type="email"], [type="url"], [type="tel"], [type="number"], [type="password"])';

/** Fields with no words to keep, and fields that keep them without help. */
const keptFields =
  '.cm-editor *, [role="combobox"], [data-list-search], [data-saves-on-leave]:not([aria-invalid="true"]), [data-all-words-saved] *';

type WordField = HTMLInputElement | HTMLTextAreaElement;

const typed = new Set<WordField>();

function isWordField(target: EventTarget | null): target is WordField {
  return target instanceof HTMLElement && target.matches(wordFields);
}

function noteTyped(event: Event): void {
  for (const field of typed) if (!field.isConnected) typed.delete(field);
  if (isWordField(event.target)) typed.add(event.target);
}

/** Notes each field that a person types in, until the return is called. */
export function watchTypedFields(): () => void {
  document.addEventListener('input', noteTyped, true);
  return () => {
    document.removeEventListener('input', noteTyped, true);
    typed.clear();
  };
}

function openFields(): boolean {
  return [...typed].some(
    (field) =>
      field.isConnected &&
      field.value.trim() !== '' &&
      !field.matches(keptFields),
  );
}

const inputEvents = ['keydown', 'beforeinput', 'paste', 'drop', 'click'];

function stopInput(event: Event): void {
  if (
    event.target instanceof Element &&
    event.target.closest('[data-usable-during-update]') !== null
  )
    return;
  event.stopImmediatePropagation();
  // A key keeps its default act, so the browser still hears its own shortcuts.
  if (event.type !== 'keydown') event.preventDefault();
}

let holds = 0;
let giveBack = (): void => {};

function stopPage(): void {
  const focused = document.activeElement;
  // An input method gives its words to the field when the focus leaves it.
  if (focused instanceof HTMLElement) focused.blur();
  const stopped = [...document.body.children].filter(
    (child): child is HTMLElement =>
      child instanceof HTMLElement &&
      !child.inert &&
      !child.matches('[data-toast-layer]'),
  );
  for (const child of stopped) child.inert = true;
  for (const name of inputEvents)
    window.addEventListener(name, stopInput, true);
  giveBack = () => {
    for (const name of inputEvents)
      window.removeEventListener(name, stopInput, true);
    for (const child of stopped) child.inert = false;
    if (focused instanceof HTMLElement && focused.isConnected)
      focused.focus({ preventScroll: true });
  };
}

/**
 * The input of this page for one use. A tab can lead an update and close for
 * the update of another tab, and the page takes input when no use holds it.
 *
 * `wordsWait` answers for typed words that are in no field and in no store.
 */
export function pageInput(wordsWait: () => boolean): PageInput {
  let held = false;
  return {
    openWords: () => openFields() || wordsWait(),
    hold: () => {
      if (!held) {
        held = true;
        if (holds++ === 0) stopPage();
      }
      return new Promise((resolve) => setTimeout(resolve, lastLettersMs));
    },
    release: () => {
      if (!held) return;
      held = false;
      if (--holds === 0) giveBack();
    },
  };
}
