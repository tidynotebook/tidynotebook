/**
 * Where the focus goes when a dialog opens and when it closes.
 *
 * A dialog gives the focus back to the element that opened it, so a person
 * who closes it goes on where they were. The act of a dialog can remove that
 * element: Move to folder takes away the row of the tree that opened it when
 * the row moves into a closed folder, and a focus given to a removed element
 * falls to the page. A caller whose opener can leave therefore names the
 * place itself, and that place wins over the opener.
 *
 * The rule is a module of its own, because Node loads no `.tsx` file and
 * `dialog-focus.test.ts` states it.
 */

const listSearchSelector = 'input[data-list-search]';
export const fieldSelector =
  'input:not([readonly], [type="checkbox"], [type="radio"], [type="file"], [type="color"], [type="range"]), textarea:not([readonly]), select';

/**
 * The control that has the focus when a dialog opens.
 *
 * A person types at once, and a space on the close control closes the dialog.
 * So the first field goes before the close control. A touch screen shows
 * its keyboard only when the person asks for it.
 */
export function firstDialogFocus<
  Target extends { matches(selector: string): boolean },
>(targets: readonly Target[], touch: boolean): Target | undefined {
  if (touch)
    return targets.find((target) => !target.matches(listSearchSelector));
  return targets.find((target) => target.matches(fieldSelector)) ?? targets[0];
}

const wordFieldSelector =
  'input:is(:not([type]), [type="text"], [type="search"], [type="email"], [type="url"], [type="tel"], [type="password"]):not([readonly], [disabled]), textarea:not([readonly], [disabled])';
// A shown password has the type of a text, but the device leaves it alone.
const passwordSelector = '[type="password"], [autocapitalize="none"]';

/**
 * The field that gets the words that a person typed while the dialog loaded.
 * There is none if a password comes first: those words are not a password.
 */
export function heldWordsField(dialog: ParentNode): HTMLElement | null {
  const first = dialog.querySelector<HTMLElement>(wordFieldSelector);
  return first?.matches(passwordSelector) ? null : first;
}

/** Gives the focus back after a dialog closes. */
export function giveFocusBack(
  opener: { focus(): void } | null,
  returnFocus: (() => void) | undefined,
): void {
  if (returnFocus === undefined) opener?.focus();
  else returnFocus();
}
