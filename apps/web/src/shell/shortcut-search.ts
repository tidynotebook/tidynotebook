/**
 * The filter of the keyboard shortcuts dialog.
 *
 * A person searches by the action ("link") or by the keys they see on the cap
 * ("ctrl k", "⌘K", "Command"). The two kinds of query match apart, so a key
 * letter never matches a letter of an action:
 *
 * - An action query matches when each of its words is in the description.
 * - A key query matches when one key combination of the row holds every key
 *   that the query names. Each alternative of a row is its own combination,
 *   so "tab+ctrl" does not join the keys of "Tab or Cmd or Ctrl + ]". A
 *   range such as `1 to 6` is one combination for each key in it, so
 *   "ctrl+2" finds the heading shortcut and "ctrl+2+3" does not.
 *
 * A key of the query is a word, a `+`-joined part, or a sign such as `⌘`. An
 * arrow key name such as "up arrow" stays one key. A single letter or digit
 * names a key only when it is the whole key name; a longer word also finds the
 * keys whose names start with it, so a person who types "shi" already sees
 * the Shift rows. A query of one character is always a key, because one
 * letter is inside most action names.
 *
 * The modifier key of the table, `Cmd or Ctrl`, answers only to the name of
 * the modifier of this device, so "ctrl" on an Apple keyboard does not find
 * the Command rows.
 */
import {
  appleKeyboard,
  keyCapOf,
  keyCombos,
  modifierKeyWords,
} from './modifier-key.ts';

/** One row of the shortcut table, as the filter reads it. */
export type SearchableShortcut = {
  readonly keys: string;
  readonly apple?: string | undefined;
  readonly description: string;
};

/** The names that find one key: table words, cap sign and cap name. */
type KeySlot = readonly string[];

/** A key range of the table, such as `1 to 6`. */
const keyRange = /^(\d) to (\d)$/;

/** The caps that a sign of the query may stand next to with no space. */
const signs = /([⌘⇧⌥⌃↵↑↓←→])/u;

/** Key names of two words, which the query keeps as one key. */
const twoWordKeys = /\b(up|down|left|right) arrow\b/gu;

/** The names of one key, or one choice of names for each key of a range. */
function slotChoices(key: string, apple: boolean): readonly KeySlot[] {
  const range = keyRange.exec(key);
  if (range !== null) {
    const choices: KeySlot[] = [];
    for (let digit = Number(range[1]); digit <= Number(range[2]); digit++)
      choices.push([String(digit)]);
    return choices;
  }
  const cap = keyCapOf(key, apple);
  const words =
    key === modifierKeyWords ? [apple ? 'cmd' : 'ctrl'] : [key.toLowerCase()];
  return [[...words, cap.sign.toLowerCase(), cap.name.toLowerCase()]];
}

function combosOf(
  shortcut: SearchableShortcut,
  apple: boolean,
): readonly (readonly KeySlot[])[] {
  const line =
    apple && shortcut.apple !== undefined ? shortcut.apple : shortcut.keys;
  return keyCombos(line).flatMap((combo) =>
    combo.reduce<KeySlot[][]>(
      (combos, key) =>
        combos.flatMap((start) =>
          slotChoices(key, apple).map((slot) => [...start, slot]),
        ),
      [[]],
    ),
  );
}

/** The keys that a query names, in the case the slots use. */
export function queryKeys(query: string): readonly string[] {
  return query
    .toLowerCase()
    .replace(twoWordKeys, (name) => name.replace(' ', '\u00a0'))
    .split(/[ \t\n+]+/u)
    .flatMap((part) => part.split(signs))
    .map((part) => part.replace('\u00a0', ' '))
    .filter((part) => part !== '');
}

function namesKey(word: string, slot: KeySlot): boolean {
  return slot.some((name) =>
    word.length === 1 ? name === word : name.startsWith(word),
  );
}

function matchesKeys(
  words: readonly string[],
  combos: readonly (readonly KeySlot[])[],
): boolean {
  return combos.some((combo) =>
    words.every((word) => combo.some((slot) => namesKey(word, slot))),
  );
}

function matchesAction(query: string, description: string): boolean {
  const text = description.toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/u)
    .filter((word) => word !== '')
    .every((word) => text.includes(word));
}

/** The rows that match the query, in table order. */
export function filterShortcuts<Row extends SearchableShortcut>(
  shortcuts: readonly Row[],
  query: string,
  apple: boolean = appleKeyboard,
): readonly Row[] {
  const words = queryKeys(query);
  if (words.length === 0) return shortcuts;
  const actionQuery = query.trim().length > 1;
  return shortcuts.filter(
    (shortcut) =>
      (actionQuery && matchesAction(query, shortcut.description)) ||
      matchesKeys(words, combosOf(shortcut, apple)),
  );
}
