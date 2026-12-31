/**
 * The mark of a workspace: one or two characters on a coloured square.
 *
 * A workspace that has no custom mark shows the monogram of its name on the
 * colour that its identifier gives. The identifier does not change on a
 * rename, so the colour stays, and two workspaces with the same letters still
 * look different. A member who manages the workspace can store other letters,
 * another colour, or both. A stored null means "use the default".
 */

/** The named colours of a workspace mark. Each one is a theme token. */
export const workspaceIconColors = [
  'neutral',
  'violet',
  'blue',
  'amber',
  'rose',
  'green',
  'indigo',
] as const;

/** A named colour with a light and a dark value. */
export type WorkspaceIconToken = (typeof workspaceIconColors)[number];

/** A named colour, or a free colour that is stored as lower-case `#rrggbb`. */
export type WorkspaceIconColor = WorkspaceIconToken | `#${string}`;

/** The stored custom mark. A null member uses the default. */
export type WorkspaceIcon = {
  readonly text: string | null;
  readonly color: WorkspaceIconColor | null;
};

/** The mark as it is drawn: the letters and the colour. */
export type WorkspaceMark = {
  readonly text: string;
  readonly color: WorkspaceIconColor;
};

/**
 * The longest stored custom text in UTF-16 code units.
 *
 * Two graphemes can be many code units, such as a flag or a family emoji. The
 * migration states the same limit.
 */
export const workspaceIconTextMaximumLength = 16;

const graphemes = new Intl.Segmenter('en', { granularity: 'grapheme' });
/**
 * One complete emoji, such as a flag, a keycap or a family sequence. A lone
 * regional indicator is not one.
 */
const emoji = /^\p{RGI_Emoji}$/v;
const letterOrDigit = /^[\p{L}\p{N}][\p{M}]*$/u;
/** A letter of a script without case, such as Han, Arabic or Devanagari. */
const caseless = /^\p{Lo}/u;
const latin = /^\p{Script=Latin}/u;
const vowel = /^[aeiou]/;

function split(text: string): string[] {
  return Array.from(graphemes.segment(text), (part) => part.segment);
}

function upper(text: string): string {
  return split(text.toUpperCase()).slice(0, 2).join('');
}

/** True when a value is a mark colour in its stored form. */
export function isWorkspaceIconColor(
  value: unknown,
): value is WorkspaceIconColor {
  return (
    workspaceIconColors.some((color) => color === value) ||
    (typeof value === 'string' && /^#[0-9a-f]{6}$/.test(value))
  );
}

/**
 * The stored form of a mark colour, or null when the value is not one.
 *
 * A free colour is stored in lower case, so two equal colours are equal text.
 */
export function readWorkspaceIconColor(
  value: unknown,
): WorkspaceIconColor | null {
  const color =
    typeof value === 'string' && value.startsWith('#')
      ? value.toLowerCase()
      : value;
  return isWorkspaceIconColor(color) ? color : null;
}

/**
 * The words of a name: runs of letters and digits.
 *
 * A change from a lower-case to an upper-case letter also starts a word, so
 * "QuickNotes" has two words.
 */
function wordsOf(name: string): string[] {
  return (
    name
      .replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2')
      .match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu) ?? []
  );
}

/** The first consonant after the first letter of one Latin word. */
function firstConsonant(word: readonly string[]): string | undefined {
  return word.slice(1).find((grapheme) => {
    const base = grapheme.normalize('NFD').charAt(0).toLowerCase();
    return latin.test(grapheme) && /\p{L}/u.test(base) && !vowel.test(base);
  });
}

/**
 * The default letters of a workspace mark.
 *
 * - A name that starts with an emoji gives that emoji.
 * - Two or more words give the first letter of the first two words.
 * - One Latin word gives its first letter and the first consonant after it,
 *   or its first two letters when it has no consonant after the first.
 * - One word in another script with case, such as Cyrillic, gives its first
 *   two letters.
 * - A letter of a script without case gives that one letter, because two of
 *   them do not fit the small square.
 * - A name with no letter or digit gives its first character.
 */
export function workspaceMonogram(name: string): string {
  const trimmed = name.trim();
  const first = split(trimmed)[0];
  if (first === undefined) return '';
  if (emoji.test(first)) return first;
  const words = wordsOf(trimmed).map(split);
  const [head, next] = words;
  const initial = head?.[0];
  if (head === undefined || initial === undefined) return upper(first);
  if (caseless.test(initial)) return initial;
  const second =
    next === undefined
      ? latin.test(initial)
        ? (firstConsonant(head) ?? head[1])
        : head[1]
      : next[0];
  if (second === undefined || caseless.test(second)) return upper(initial);
  return upper(initial + second);
}

/** One of the six colours, chosen from a stable hash of the identifier. */
export function defaultWorkspaceIconColor(
  workspaceId: string,
): WorkspaceIconToken {
  let hash = 0x811c9dc5;
  for (let index = 0; index < workspaceId.length; index += 1) {
    hash ^= workspaceId.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  const palette = workspaceIconColors.slice(1);
  return palette[hash % palette.length] ?? 'neutral';
}

/**
 * The stored form of custom letters, or null when they are not valid.
 *
 * Valid letters are one or two letters or digits, or one emoji. The stored
 * form is trimmed, composed and in upper case.
 */
export function normalizeWorkspaceIconText(text: string): string | null {
  const value = text.trim().normalize('NFC').toUpperCase();
  if (value.length === 0 || value.length > workspaceIconTextMaximumLength)
    return null;
  const parts = split(value);
  if (parts.length === 1 && emoji.test(value)) return value;
  if (parts.length > 2) return null;
  return parts.every((part) => letterOrDigit.test(part)) ? value : null;
}

/**
 * The part of a summary that carries a custom mark.
 *
 * A workspace with no custom letters and no custom colour has no `icon`, so
 * a response for it stays the same as before marks existed.
 */
export function customIconPart<
  Icon extends { readonly text: string | null; readonly color: string | null },
>(icon: Icon | undefined): { readonly icon?: Icon } {
  return icon === undefined || (icon.text === null && icon.color === null)
    ? {}
    : { icon };
}

/**
 * The mark to draw for a workspace.
 *
 * A colour that this release does not know, such as one from a newer server,
 * shows the default colour.
 */
export function workspaceMark(workspace: {
  readonly workspaceId: string;
  readonly name: string;
  readonly icon?:
    { readonly text: string | null; readonly color: string | null } | undefined;
}): WorkspaceMark {
  const color = workspace.icon?.color;
  return {
    text: workspace.icon?.text ?? workspaceMonogram(workspace.name),
    color: isWorkspaceIconColor(color)
      ? color
      : defaultWorkspaceIconColor(workspace.workspaceId),
  };
}
