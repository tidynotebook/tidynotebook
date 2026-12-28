/**
 * Design and copy rules of the user interface.
 *
 * The project rule is that Tailwind utilities, the named scales, and the
 * theme registry decide presentation, and that no identifier reaches the
 * person who reads a screen. This check makes those rules fail `pnpm lint`
 * instead of a review.
 *
 * It parses `.ts` and `.tsx` under `apps/web/src`, `apps/docs/src`,
 * `packages/ui/src` and `packages/editor/src`, plus the two files of the
 * server that write a page, excluding test files. It reads every `.html`
 * file of those trees and the shell document `apps/web/index.html` as well,
 * because a document is design code too (see {@link scanDocument}). It
 * reports:
 *
 * - `inline-style`: a `style` JSX attribute, a `style` attribute or a
 *   `<style>` element in a document, or a string that writes either.
 * - `inner-html`: `dangerouslySetInnerHTML`, or an assignment to `innerHTML`.
 * - `colour-literal`: a hex colour or an `rgb(` value in a string, outside
 *   `packages/ui/src/themes/`, which is the one registry that holds colour.
 * - `colour-token`: a colour class that begins with a palette word and names
 *   no `--color-*` token of `packages/ui/src/theme.css`. A class such as
 *   `bg-surface-hover` renders nothing at all, and nothing else sees it.
 * - `arbitrary-value`: a Tailwind arbitrary value such as `w-[32rem]`.
 * - `banned-class`: a class outside the named scales: a text size, a radius,
 *   a weight, a tracking step, `uppercase`, `border-dashed` and a press
 *   scale, each named in {@link bannedClasses} with the step to use instead.
 * - `icon-size`: an icon rendered at a size other than 16 or 20.
 * - `icon-attribute`: a `viewBox`, a `strokeWidth` or a line end written on an
 *   element. `packages/ui/src/icon-grid.ts` states the grid of every icon and
 *   one frame spreads it.
 * - `stateful-edge`: `border-edge` or `ring-edge` outside the controls whose
 *   state a person reads with no text. Every other control rests on
 *   `edge-line`.
 * - `pointer-focus`: a `focus:` variant on anything but the edge and the ring
 *   of a field. `focus-visible:` is the one focus treatment.
 * - `font-family`: a family name or a `font-family` declaration outside
 *   `packages/ui/src/theme.css`, which is the one file that declares the face
 *   of the product.
 * - `raw-elevation`: a built in shadow utility. Depth comes from the three
 *   named steps.
 * - `colour-filter`: a filter utility that changes a colour, such as
 *   `brightness-110`. A colour comes from the palette, so a hover fill reads a
 *   derived name and never a filter.
 * - `faded-control`: an opacity utility between none and all, outside
 *   `packages/ui/src/motion.ts`. A faded control makes a colour that no
 *   contrast rule holds, so a disabled control takes the muted text instead.
 * - `muted-on-hover`: a resting `bg-hover` fill with `text-muted` and no
 *   `row-hover-text`. Inside a raised card or an overlay, `bg-hover` is a
 *   darker fill, and only the derived muted text of `row-hover-text` keeps
 *   4.5 to 1 on it.
 * - `raw-motion`: a transition, a duration, or an easing utility outside
 *   `packages/ui/src/motion.ts`, which is the one motion scale.
 * - `jsx-text`: a `.md` path suffix or a UUID inside text that a person
 *   reads.
 * - `hidden-control`: `aria-hidden` on a button, a link or a
 *   select. A control that a screen reader cannot reach is out of reach on a
 *   touch screen, so a control that leaves the tab order keeps its name.
 * - `changing-button`: a Button whose words change while it works or when it
 *   is done. The button changes its width then and moves its neighbours.
 * - `trash-label`: a Delete label, title or button text in the web
 *   application, and the glyph of a bin outside the module that owns its
 *   words. The move to Trash is named Move to Trash from
 *   `apps/web/src/lib/note-menu.ts`, and a removal for good reads Delete from
 *   `apps/web/src/lib/delete-label.ts` (issue 245). A bin reaches a screen
 *   only through an action glyph name, and each name only through its owner.
 *
 * `tools/checks/design-rules-allow.json` lists the accepted exceptions with a
 * reason. An entry names one file and one rule.
 *
 * Spacing and raw type roles also cover CSS in web and shared UI sources.
 * These rules exclude `.test.ts`, but include `.test.tsx`. Spacing exceptions
 * in `tools/checks/design-system-allow.json` name a file, rule and exact match.
 * `--prune` removes stale spacing exceptions.
 *
 * A separate root permits a disposable negative check without application
 * fixtures, in the same shape as `tools/checks/check-boundaries.mjs`.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { relative, resolve, sep } from 'node:path';
import { parseSync } from 'oxc-parser';
import { hasLongDash } from './check-docs.mjs';
import { readSpacingCss, spacingReader } from './design-spacing.mjs';
import {
  attributeName,
  problemKey,
  repositoryTree,
  spacingScope,
  stylesheet,
  within,
} from './design-tree.mjs';
import { filesIn, record, root } from '../workspace.mjs';

/** The one directory that may hold a colour value. */
export const themeDirectory = 'packages/ui/src/themes/';

const hexColour = /#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3}(?:[0-9a-fA-F]{2})?)?\b/;
const rgbColour = /\brgba?\(/;
// A Tailwind arbitrary value is a utility prefix, then a bracket group. This
// shape does not match a CSS selector such as `[role="menuitem"]`, which has
// no prefix, and it does not match an index expression, which is not a string.
const arbitraryValue = /(?:^|\s|:)-?[a-z][a-zA-Z0-9-]*-\[/;
/**
 * Every class outside the named scales, with what to use instead.
 *
 * The type steps, the radius scale and the two chrome weights live in
 * `packages/ui/src/theme.css` and in the design guide. A class here is one a
 * screen reached for instead of a named step, and each one is the mark of a
 * generated page rather than a decision somebody made.
 */
export const bannedClasses = {
  'text-xs': 'Use text-secondary for help and metadata.',
  'text-sm': 'Use text-body or text-label.',
  'text-lg': 'Use text-title-header or text-title-page.',
  'text-2xl': 'text-xl titles a page. text-3xl names a note.',
  'text-4xl': 'text-3xl is the largest step.',
  'text-5xl': 'text-3xl is the largest step.',
  'text-6xl': 'text-3xl is the largest step.',
  'text-white': 'A colour comes from the palette.',
  'bg-black': 'A colour comes from the palette.',
  uppercase: 'Every label is sentence case.',
  'tracking-wide': 'Large type tightens with tracking-heading.',
  'tracking-wider': 'Large type tightens with tracking-heading.',
  'tracking-widest': 'Large type tightens with tracking-heading.',
  'font-bold': 'Use a shared type role.',
  'font-extrabold': 'Use a shared type role.',
  'font-black': 'Use a shared type role.',
  'border-dashed': 'An empty state has no box at all.',
  rounded: 'Name the step: rounded-sm, md, lg or xl.',
  'rounded-none': 'A square corner is not on the radius scale.',
  'rounded-2xl': 'rounded-xl is the largest step, and it is a dialog.',
  'rounded-3xl': 'rounded-xl is the largest step, and it is a dialog.',
};

// A press that shrinks the control moves the target a person is aiming at,
// and `scale-9*` is the utility every generated page reaches for.
const pressScale = /(?:^|[\s:])(?:scale|scale-x|scale-y)-\d+(?![\w-])/;

/**
 * A colour class: a utility that paints, then a palette word.
 *
 * The second group is the first word of every colour token of the stylesheet,
 * so `bg-surface-hover` matches and `bg-transparent` does not. An opacity
 * modifier is stripped before the token is looked up.
 */
const colourClass =
  /(?:^|[\s:])(?:bg|text|border|ring|outline|fill|stroke|decoration|placeholder|caret|accent|divide|shadow|from|via|to)-(app|surface|card|hover|active|ink|strong|muted|accent|success|danger|edge|focus|scrim|on|syntax)((?:-[a-z]+)*)(?:\/\d+)?(?![\w-])/g;

/** The component edge, which only a control with a drawn state may name. */
const statefulEdge = /(?:^|[\s:])(?:border|ring)-edge(?![\w-])/;

/** The module that holds the recipe of every control, the task box among them. */
export const controlRecipeModule = 'packages/ui/src/control-classes.ts';

/** The edge of the task box recipe, under the variant of a published task. */
const publishedTaskBoxEdge = 'content-task-list-item-input:border-edge ';

/** A `focus:` variant, and the two utilities a field may put behind one. */
const pointerFocus = /(?:^|[\s:])focus:([a-z][\w-]*)/g;
const fieldFocusUtilities = /^(?:border|ring)-/;

/**
 * A family name, or a declaration of one.
 *
 * `packages/ui/src/theme.css` declares the face and names the two families,
 * and every module reads `var(--font-sans)` or `var(--font-mono)` instead. A
 * module that names a family has a second answer to what the product is set in.
 */
const familyName =
  /font-family|\b(?:Geist|Inter|Helvetica|Arial|Roboto|Menlo|Consolas|Segoe UI|BlinkMacSystemFont|SFMono-Regular|Cascadia Code|system-ui|ui-sans-serif|ui-monospace|sans-serif|monospace)\b/;

/** An icon rendered at a numeric size, and the two sizes it may take. */
const iconSize = /<([A-Z]\w*Icon)\b[^>]*?\bsize=\{(\d+)\}/g;

/**
 * An SVG presentation attribute written on an element.
 *
 * `packages/ui/src/icon-grid.ts` states the viewport, the stroke and the line
 * ends of every icon, and one frame in `packages/ui/src/icons.tsx` spreads
 * them. An element that writes one of these has a second answer to what the
 * grid of an icon is, and the same glyph then draws as a hairline at one size
 * and as a heavy mark at the other.
 */
const iconAttribute = /\b(viewBox|strokeWidth|strokeLinecap|strokeLinejoin)=/g;

/** The two sizes an icon renders at. */
export const iconSizes = [16, 20];

/**
 * The colour tokens that one stylesheet declares.
 *
 * @param {string} css
 * @returns {Set<string>}
 */
export function colourTokens(css) {
  /** @type {Set<string>} */
  const tokens = new Set();
  for (const match of css.matchAll(/--color-([a-z][a-z0-9-]*)\s*:/g))
    tokens.add(match[1] ?? '');
  return tokens;
}
/** The one module that may name a duration, an easing, or a transition. */
export const motionModule = 'packages/ui/src/motion.ts';
/** The three named elevation steps of the central theme. */
export const elevationSteps = [
  'raised',
  'overlay',
  'modal',
  'edge-top',
  'edge-bottom',
];
// A utility starts a class string, follows a space, or follows the colon of a
// variant. It never follows a letter, so `transition-shadow` is not a shadow
// utility and `lease-held` is not an easing.
const shadowUtility = /(?:^|[\s:])(shadow(?:-[a-z0-9]+)?)(?![\w-])/g;
// A filter that changes a colour. The palette answers what a colour is, so a
// screen that reaches for one of these is making a colour the gate cannot
// read. A numeric suffix is required where Tailwind also names a variant, so
// the `contrast-more:` preference variant is not a filter.
const colourFilter =
  /(?:^|[\s:])((?:brightness|saturate|contrast|hue-rotate)-\d+|(?:grayscale|invert|sepia)(?:-\d+)?)(?![\w-])/;
// An opacity that keeps part of a colour. `opacity-0` hides and
// `opacity-100` shows, and the motion module fades an element in from none.
const fadedOpacity = /(?:^|[\s:])(opacity-(?:[1-9]\d?|0\.\d+))(?![\w-])/;
const motionUtility =
  /(?:^|[\s:])((?:transition(?:-[a-z]+)?|duration-[a-z0-9]+|ease-[a-z]+))(?![\w-])/g;
const restingHover = /(?:^|\s)bg-hover(?![\w-])/;
const restingMuted = /(?:^|\s)text-muted(?![\w-])/;
const rowHoverText = /(?:^|\s)row-hover-text(?![\w-])/;
const markdownSuffix = /\.md\b/;
/** A `<style>` element, as a document or a string of markup writes one. */
const styleElement = /<style\b/i;
/** A `style` attribute, as a document or a string of markup writes one. */
const styleAttribute = /\sstyle\s*=\s*["'{]/i;
/** A `class` attribute of a document, and its value. */
const classAttribute = /\sclass\s*=\s*(["'])([^"']*)\1/g;
/** The text rules that read every line of a document, not only a class. */
const documentRules = new Set([
  'inline-style',
  'font-family',
  'colour-literal',
  'long-dash',
]);
/** A comment of a document, which sets nothing. */
const documentComment = /<!--[\s\S]*?-->/g;
const uuid =
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i;

/**
 * The rules that read one piece of text.
 *
 * Each returns a message, or `null` when the text passes. A rule that needs
 * more than the text reads it from the third argument, which the scan fills
 * once per run.
 *
 * @typedef {{ colourTokens?: Set<string> | undefined, spacingNames?: Set<string> | undefined, tree?: import('./design-tree.mjs').DesignTree }} RuleContext
 */
export const textRules = {
  /** @param {string} text @returns {string | null} */
  'long-dash'(text) {
    return hasLongDash(text) ? 'Use a hyphen or rewrite the sentence.' : null;
  },
  /** @param {string} text @returns {string | null} */
  'inline-style'(text) {
    if (styleElement.test(text))
      return 'A style element sets presentation outside the one stylesheet.';
    if (styleAttribute.test(text))
      return 'A style attribute sets presentation outside Tailwind.';
    return null;
  },
  /** @param {string} text @param {string} path @returns {string | null} */
  'colour-literal'(text, path) {
    if (path.startsWith(themeDirectory)) return null;
    const hex = hexColour.exec(text);
    if (hex) return `Colour value ${hex[0]} outside the theme registry.`;
    if (rgbColour.test(text))
      return 'Colour value rgb( outside the theme registry.';
    return null;
  },
  /**
   * @param {string} text
   * @param {string} _path
   * @param {RuleContext} [context]
   * @returns {string | null}
   */
  'colour-token'(text, _path, context) {
    text = text.replace(/shadow-edge-(?:top|bottom|left)/g, '');
    const tokens = context?.colourTokens;
    if (tokens === undefined) return null;
    for (const match of text.matchAll(colourClass)) {
      const name = `${match[1] ?? ''}${match[2] ?? ''}`;
      if (tokens.has(name)) continue;
      const written = match[0].trim().replace(/^:/, '');
      return `Colour class ${written} names no --color-${name} token of ${stylesheet}.`;
    }
    return null;
  },
  /** @param {string} text @returns {string | null} */
  'arbitrary-value'(text) {
    const found = arbitraryValue.exec(text);
    return found
      ? `Arbitrary Tailwind value near ${found[0].trim()}. Use the named scale.`
      : null;
  },
  /** @param {string} text @returns {string | null} */
  'banned-class'(text) {
    for (const [name, instead] of Object.entries(bannedClasses)) {
      if (new RegExp(`(?:^|[\\s:])${name}(?![\\w-])`).test(text))
        return `Class ${name} is not part of the named scale. ${instead}`;
    }
    if (pressScale.test(text))
      return 'Nothing scales when a person presses it.';
    return null;
  },
  /** @param {string} text @param {string} [path] @returns {string | null} */
  'stateful-edge'(text, path = '') {
    // The one recipe of the task box names its edge, and the published copy
    // of that recipe names it under the variant of the box of a task item,
    // which the published styles test holds to the recipe class for class.
    if (path === controlRecipeModule) return null;
    const rest = text.replaceAll(publishedTaskBoxEdge, '');
    return statefulEdge.test(rest)
      ? 'The resting edge of a control is edge-line. edge is a task box, a checkbox, a radio, a switch track and a drop target.'
      : null;
  },
  /** @param {string} text @returns {string | null} */
  'pointer-focus'(text) {
    for (const match of text.matchAll(pointerFocus)) {
      const utility = match[1] ?? '';
      if (fieldFocusUtilities.test(utility)) continue;
      return `focus:${utility} answers a pointer press as well. Use focus-visible:.`;
    }
    return null;
  },
  /** @param {string} text @param {string} path @returns {string | null} */
  'font-family'(text, path) {
    if (path === stylesheet) return null;
    const found = familyName.exec(text);
    return found
      ? `Family name ${found[0]} outside ${stylesheet}. Read var(--font-sans) or var(--font-mono).`
      : null;
  },
  /** @param {string} text @returns {string | null} */
  'raw-elevation'(text) {
    for (const match of text.matchAll(shadowUtility)) {
      const utility = match[1] ?? '';
      if (elevationSteps.some((step) => utility === `shadow-${step}`)) continue;
      return `Shadow utility ${utility} is not a named elevation step. Use shadow-${elevationSteps.join(', shadow-')}.`;
    }
    return null;
  },
  /** @param {string} text @returns {string | null} */
  'colour-filter'(text) {
    const found = colourFilter.exec(text);
    return found
      ? `Filter utility ${found[1]} makes a colour that no contrast rule holds. Read a name from the palette.`
      : null;
  },
  /** @param {string} text @param {string} path @returns {string | null} */
  'faded-control'(text, path) {
    if (path === motionModule) return null;
    // The approved history controls alone use 40 percent opacity.
    const checked =
      path === controlRecipeModule
        ? text.replace('cursor-not-allowed text-muted opacity-40', '')
        : text;
    const found = fadedOpacity.exec(checked);
    return found
      ? `Opacity utility ${found[1]} makes a colour that no contrast rule holds. A disabled control takes text-muted.`
      : null;
  },
  /** @param {string} text @returns {string | null} */
  'muted-on-hover'(text) {
    return restingHover.test(text) &&
      restingMuted.test(text) &&
      !rowHoverText.test(text)
      ? 'Muted text on a bg-hover fill takes row-hover-text, so it keeps its contrast in a raised card and an overlay.'
      : null;
  },
  /** @param {string} text @param {string} path @returns {string | null} */
  'raw-motion'(text, path) {
    if (path === motionModule) return null;
    const found = motionUtility.exec(text);
    motionUtility.lastIndex = 0;
    return found
      ? `Motion utility ${found[1]} outside ${motionModule}. Read a name from the motion scale.`
      : null;
  },
};

/**
 * The rule that reads text a person sees on a screen.
 *
 * @param {string} text
 * @returns {string | null}
 */
export function jsxTextRule(text) {
  if (markdownSuffix.test(text))
    return 'A note path suffix must not reach the person who reads it.';
  if (uuid.test(text))
    return 'An identifier must not reach the person who reads it.';
  return null;
}

/**
 * The elements that a person acts on. One of them hidden from assistive
 * software is out of reach of a screen reader on a touch screen, which has no
 * keys to reach the same action another way.
 */
const hiddenControlElements = new Set(['button', 'a', 'select']);

/** The one module that names the move to Trash and draws its glyph. */
export const trashLabelModule = 'apps/web/src/lib/note-menu.ts';

/** The one module that names a removal for good and draws its glyph. */
export const deleteLabelModule = 'apps/web/src/lib/delete-label.ts';

/** The one module that turns a glyph name into the bin of the icon set. */
export const actionIconModule = 'apps/web/src/shell/action-icons.tsx';

/**
 * Every action glyph name that draws the bin, and the modules that may name
 * it. A name that draws the bin and is not here fails the test of this
 * check, which reads the glyphs of `actionIconModule`.
 */
export const binGlyphOwners = {
  'move-to-trash': [trashLabelModule],
  delete: [deleteLabelModule],
  trash: [deleteLabelModule],
};

/** A Delete label, title or button text, as a screen writes one. */
const deleteLabel =
  /(?:label|title):\s*['"`]Delete(?: note| folder| this note)?['"`]|(?:label|title)="Delete(?: note| folder| this note)?"|>\s*Delete(?: note| folder| this note)?\s*</gu;

/** A bin glyph name, as a screen names it, or the bin of the icon set. */
const binGlyph =
  /(?:actionIcon|everyActionIcon)\(\s*'([a-z-]+)'|icon:\s*'([a-z-]+)'|(?:Action|Frame)IconName\s*=\s*'([a-z-]+)'|\bTrashIcon\b/gu;

/**
 * The rules that read one whole source file.
 *
 * A `size` on an icon is a JSX attribute and not a string, so no rule that
 * reads a piece of text can see it. Each rule answers a list of findings with
 * the offset that names the line.
 */
export const fileRules = {
  /**
   * @param {string} text
   * @param {string} [_path]
   * @returns {{ message: string; offset: number }[]}
   */
  'icon-attribute'(text, _path) {
    /** @type {{ message: string; offset: number }[]} */
    const found = [];
    for (const match of text.matchAll(iconAttribute)) {
      found.push({
        message: `${match[1] ?? ''} is stated once, in packages/ui/src/icon-grid.ts, and one frame spreads it.`,
        offset: match.index,
      });
    }
    return found;
  },
  /**
   * @param {string} text
   * @param {string} path
   * @returns {{ message: string; offset: number }[]}
   */
  'trash-label'(text, path) {
    if (!path.startsWith('apps/web/src/')) return [];
    /** @type {{ message: string; offset: number }[]} */
    const found = [];
    for (const match of text.matchAll(deleteLabel))
      found.push({
        message: `A move to Trash is named Move to Trash from ${trashLabelModule}, and a removal for good reads Delete from ${deleteLabelModule}.`,
        offset: match.index,
      });
    if (path === actionIconModule) return found;
    /** @type {Readonly<Record<string, readonly string[]>>} */
    const owners = binGlyphOwners;
    for (const match of text.matchAll(binGlyph)) {
      const name = match[1] ?? match[2] ?? match[3];
      const allowed = name === undefined ? [actionIconModule] : owners[name];
      if (allowed === undefined || allowed.includes(path)) continue;
      found.push({
        message:
          name === undefined
            ? `The bin reaches a screen through a glyph name of ${actionIconModule}.`
            : `The glyph ${name} draws the bin, so it comes with its words from ${allowed.join(' or ')}.`,
        offset: match.index,
      });
    }
    return found;
  },
  /**
   * @param {string} text
   * @param {string} path
   * @returns {{ message: string; offset: number }[]}
   */
  'icon-size'(text, path) {
    if (!path.endsWith('.tsx')) return [];
    /** @type {{ message: string; offset: number }[]} */
    const found = [];
    for (const match of text.matchAll(iconSize)) {
      const size = Number(match[2]);
      if (iconSizes.includes(size)) continue;
      // The frozen redesign specifies 22 px for these two history icons.
      if (size === 22 && ['UndoIcon', 'RedoIcon'].includes(match[1] ?? ''))
        continue;
      found.push({
        message: `${match[1] ?? 'An icon'} renders at ${String(size)} px. An icon is ${iconSizes.join(' px in a control and ')} px in an empty state.`,
        offset: match.index,
      });
    }
    return found;
  },
};

/**
 * @param {unknown} value
 * @param {(node: Record<string, unknown>, parent: Record<string, unknown> | null, inDialog: boolean) => void} visit
 * @param {Record<string, unknown> | null} [parent]
 * @param {boolean} [inDialog]
 */
function walk(value, visit, parent = null, inDialog = false) {
  if (Array.isArray(value)) {
    for (const child of value) walk(child, visit, parent, inDialog);
    return;
  }
  if (value === null || typeof value !== 'object') return;
  const node = record(value);
  const type = typeof node.type === 'string' ? node.type : '';
  if (type) visit(node, parent, inDialog);
  const next = type ? node : parent;
  const inside = inDialog || (type === 'JSXElement' && isDialogElement(node));
  for (const child of Object.values(node)) walk(child, visit, next, inside);
}

/** @param {Record<string, unknown>} node */
function isDialogElement(node) {
  const opening = record(node.openingElement);
  const tag = attributeName(opening);
  if (
    /^(?:dialog|Dialog|Sheet|SettingsDialog|FixedDialogLayout|FieldPopover)$/.test(
      tag,
    )
  )
    return true;
  return (
    Array.isArray(opening.attributes) &&
    opening.attributes.map(record).some((attr) => {
      const role = record(attr.value).value;
      return (
        attributeName(attr) === 'role' &&
        (role === 'dialog' || role === 'alertdialog')
      );
    })
  );
}

const rawType =
  /\b(?:text-(?:xs|sm|base|lg|xl|[2-9]xl|\d+(?:\.\d+)?)(?![\w-])|text-[[(]|leading-(?=[\w[(])|font-(?!(?:sans|mono|note|src|size-adjust)(?![\w-]))(?=[\w[(]))|\b(?:fontSize|fontWeight|lineHeight)\s*[:=]|\b(?:font-size|font-weight|line-height)\s*:/;
/**
 * The two files that offer the typefaces of a note, and the names each may use.
 *
 * @type {Readonly<Record<string, RegExp>>}
 */
const noteTypefaces = {
  'apps/web/src/features/accounts/note-text-settings.tsx':
    /\bfont-(?:specimen-serif|specimen-legible|note-heading)(?![\w-])/g,
  'apps/web/src/lib/display-settings.ts':
    /\bfont-(?:writing-serif|writing-legible)(?![\w-])/g,
};
const rawTypeSpacing =
  /(?<![\w-])(?:(?:word|letter)-spacing\s*:|(?:word-spacing|letter-spacing|tracking)-[[(]|(?:wordSpacing|letterSpacing)\s*[:=])/;
/** @param {string} path @param {string} source @param {Set<string>} [typeNames] @param {import('./design-tree.mjs').DesignTree} [tree] */
export function rawTypeRole(
  path,
  source,
  typeNames = new Set(),
  tree = repositoryTree,
) {
  const document =
    path.endsWith('.html') &&
    within([...tree.features, ...tree.components, ...tree.files], path);
  if (!document && !spacingScope(path, tree)) return false;
  if (rawTypeSpacing.test(source)) return true;
  if (path === stylesheet) return false;
  const typefaces = noteTypefaces[path];
  if (rawType.test(typefaces ? source.replace(typefaces, '') : source))
    return true;
  return [...source.matchAll(/\btext-([a-z][a-z0-9-]*)\//g)].some(
    ([, name]) => name !== undefined && typeNames.has(name),
  );
}
/**
 * Reports every rule that one source file breaks.
 *
 * @param {string} path Repository relative path, with forward slashes.
 * @param {string} text
 * @param {RuleContext} [context] What a rule needs beyond the text.
 * @returns {{ path: string; line: number; rule: string; message: string }[]}
 */
export function scanSource(path, text, context) {
  return scanFile(path, text, context).rules;
}

const tooltipMessage =
  'Use an explicit shared tooltip only for information the control does not show.';

/** @param {string} text */
function lineReader(text) {
  const lineStarts = [0];
  for (let index = 0; index < text.length; index += 1)
    if (text[index] === '\n') lineStarts.push(index + 1);
  /** @param {unknown} offset @returns {number} */
  return (offset) => {
    const position = typeof offset === 'number' ? offset : 0;
    let low = 0;
    let high = lineStarts.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if ((lineStarts[middle] ?? 0) <= position) low = middle;
      else high = middle - 1;
    }
    return low + 1;
  };
}

/**
 * Words that say what a button does now or did, such as Saving or Copied. The
 * form with -ing leaves out Bring, Nothing and the nouns of a notebook.
 */
const changingWords =
  /^(?!(?:meeting|heading|setting|morning|evening|building|during)\b)[a-z]*[aeiouy][a-z]*(?<!th)ing\b|^(?:copied|saved|added|sent)$/i;

/**
 * If a condition in the content of a button gives such words.
 *
 * @param {unknown} value
 * @returns {boolean}
 */
function hasChangingWords(value) {
  const node = record(value);
  if (node.type === 'Literal')
    return typeof node.value === 'string' && changingWords.test(node.value);
  if (node.type === 'ParenthesizedExpression')
    return hasChangingWords(node.expression);
  return (
    node.type === 'ConditionalExpression' &&
    (hasChangingWords(node.consequent) || hasChangingWords(node.alternate))
  );
}

/**
 * The rules that read one element with its content.
 *
 * @param {string} path
 * @param {Record<string, unknown>} node
 * @param {boolean} inDialog
 * @param {(rule: string, message: string, offset: unknown) => void} report
 */
function readElement(path, node, inDialog, report) {
  const opening = record(node.openingElement);
  if (
    attributeName(opening) === 'Button' &&
    Array.isArray(node.children) &&
    node.children.some((child) => hasChangingWords(record(child).expression))
  )
    report(
      'changing-button',
      'The words of a Button do not change. Name the work in busyText and the result in doneText, which keep its width.',
      node.start,
    );
  if (!inDialog || path === 'packages/ui/src/dialog.tsx') return;
  const attributes = Array.isArray(opening.attributes)
    ? opening.attributes.map(record)
    : [];
  const footer =
    attributeName(opening) === 'footer' ||
    attributes.some(
      (attr) =>
        attributeName(attr) === 'as' && record(attr.value).value === 'footer',
    );
  if (footer)
    report('dialog-footer', 'Use DialogFooter for dialog actions.', node.start);
}

/** @param {string} path @param {string} text @param {RuleContext} [context] */
export function scanFile(path, text, context) {
  /** @type {import('./design-tree.mjs').DesignProblem[]} */
  const spacing = [];
  const tree = context?.tree ?? repositoryTree;
  const appTooltip = within(tree.tooltips, path);
  /** @param {string} rule @param {string} match */
  const add = (rule, match) => spacing.push({ file: path, rule, match });
  if (path.endsWith('.css')) {
    readSpacingCss(path, text, tree, add);
    return { rules: [], spacing };
  }
  /** @type {{ path: string; line: number; rule: string; message: string }[]} */
  const found = [];
  const lineOf = lineReader(text);
  /** @param {string} rule @param {string} message @param {unknown} offset */
  const report = (rule, message, offset) =>
    found.push({ path, line: lineOf(offset), rule, message });

  for (const [rule, check] of Object.entries(fileRules))
    for (const finding of check(text, path))
      report(rule, finding.message, finding.offset);

  const parsed = parseSync(path, text);
  for (const error of parsed.errors)
    report('parse', String(error.message ?? error), 0);

  const readSpacing = spacingReader(
    path,
    text,
    tree,
    context?.spacingNames,
    add,
  );
  walk(parsed.program, (node, parent, inDialog) => {
    readSpacing(node);
    const type = String(node.type);
    if (type === 'CallExpression') {
      const callee = record(node.callee);
      const args = Array.isArray(node.arguments) ? node.arguments : [];
      const property = record(args[0]).value;
      if (
        appTooltip &&
        ['setAttribute', 'toggleAttribute'].includes(
          String(record(callee.property).name),
        ) &&
        property === 'title'
      )
        report('tooltip', tooltipMessage, node.start);
      if (
        record(callee.property).name === 'setProperty' &&
        typeof property === 'string' &&
        property.startsWith('--frame-')
      ) {
        if (
          path !== 'apps/web/src/shell/use-frame-size.ts' ||
          !['--frame-sidebar-width', '--frame-side-width'].includes(property)
        )
          report(
            'frame-geometry',
            'The frame size hook owns both panel widths.',
            node.start,
          );
      }
    }
    if (type === 'JSXElement') readElement(path, node, inDialog, report);
    if (type === 'JSXAttribute') {
      const name = attributeName(node);
      const element = parent === null ? '' : attributeName(parent);
      const value = record(node.value);
      const literal = value.value ?? record(value.expression).value;
      if (
        appTooltip &&
        ((name === 'title' &&
          /^(?:[a-z].*|Button|IconButton|Menu|FieldButton|Link|NavLink|Inline|Stack)$/.test(
            element,
          )) ||
          ((name === 'tooltip' || name === 'data-tooltip') &&
            typeof literal === 'string' &&
            (literal.trim().length === 0 || literal.length > 64)))
      )
        report('tooltip', tooltipMessage, node.start);
      if (name === 'aria-hidden' && hiddenControlElements.has(element))
        report(
          'hidden-control',
          `A ${element} hidden from assistive software is a control that a screen reader on a touch screen cannot reach. Take it out of the tab order with tabIndex -1 and keep its name.`,
          node.start,
        );
      if (
        path !== 'packages/ui/src/dialog.tsx' &&
        (name === 'data-dialog-footer' ||
          name === 'data-phone-sheet-footer' ||
          (name === 'className' &&
            /\bui-dialog-footer\b/.test(
              text.slice(Number(node.start), Number(node.end)),
            )))
      )
        report(
          'dialog-footer',
          'Use DialogFooter for dialog actions.',
          node.start,
        );
      if (name === 'style')
        report(
          'inline-style',
          'A style attribute sets presentation outside Tailwind.',
          node.start,
        );
      if (name === 'dangerouslySetInnerHTML')
        report(
          'inner-html',
          'dangerouslySetInnerHTML writes unchecked markup.',
          node.start,
        );
      return;
    }
    if (type === 'AssignmentExpression') {
      const left = record(node.left);
      const property = record(left.property);
      if (
        appTooltip &&
        left.type === 'MemberExpression' &&
        (left.computed ? property.value : property.name) === 'title' &&
        record(left.object).name !== 'document'
      )
        report('tooltip', tooltipMessage, node.start);
      if (
        String(left.type) === 'MemberExpression' &&
        left.computed !== true &&
        property.name === 'innerHTML'
      )
        report(
          'inner-html',
          'An innerHTML assignment writes unchecked markup.',
          node.start,
        );
      return;
    }
    /** @type {string | null} */
    let value = null;
    let isJsxText = false;
    if (type === 'JSXText') {
      value = typeof node.value === 'string' ? node.value : '';
      isJsxText = true;
    } else if (type === 'Literal' && typeof node.value === 'string') {
      value = node.value;
      isJsxText = parent !== null && String(parent.type) === 'JSXElement';
    } else if (type === 'TemplateElement') {
      const quasi = record(node.value);
      const cooked = quasi.cooked ?? quasi.raw;
      value = typeof cooked === 'string' ? cooked : '';
    }
    if (value === null || value.trim() === '') return;
    for (const [rule, check] of Object.entries(textRules)) {
      const message = check(value, path, context);
      if (message !== null) report(rule, message, node.start);
    }
    if (isJsxText) {
      const message = jsxTextRule(value);
      if (message !== null) report('jsx-text', message, node.start);
    }
  });
  return {
    rules: found,
    spacing: [...new Map(spacing.map((i) => [problemKey(i), i])).values()],
  };
}

/**
 * Reports every rule that one document breaks.
 *
 * A document is the shell of the application, the sandboxed diagram frame,
 * or any other `.html` file of the scanned trees. A parser of TypeScript
 * cannot read it, so the rules read its text. A comment sets nothing, so it
 * is blanked first, with its length kept so a line number stays true.
 *
 * - The rules of one piece of text read the whole document, so a `<style>`
 *   element, a `style` attribute, a family name and a colour value fail as
 *   they fail in a module. The diagram frame held a style block of its own
 *   with a family of its own, and nothing read it.
 * - The value of each `class` attribute is a class string, so every class
 *   rule reads it as it reads a class string of a module.
 *
 * @param {string} path Repository relative path, with forward slashes.
 * @param {string} text
 * @param {RuleContext} [context] What a rule needs beyond the text.
 * @returns {{ path: string; line: number; rule: string; message: string }[]}
 */
export function scanDocument(path, text, context) {
  const source = text.replace(documentComment, (comment) =>
    comment.replace(/[^\n]/g, ' '),
  );
  /** @type {{ path: string; line: number; rule: string; message: string }[]} */
  const found = [];
  /** @param {number} offset @returns {number} */
  const lineOf = (offset) => source.slice(0, offset).split('\n').length;
  /** @param {string} rule @param {string | null} message @param {number} offset */
  const report = (rule, message, offset) => {
    if (message !== null)
      found.push({ path, line: lineOf(offset), rule, message });
  };
  const rules = Object.entries(textRules);
  let offset = 0;
  for (const line of source.split('\n')) {
    for (const [rule, check] of rules)
      if (documentRules.has(rule))
        report(rule, check(line, path, context), offset);
    offset += line.length + 1;
  }
  for (const match of source.matchAll(classAttribute))
    for (const [rule, check] of rules)
      if (!documentRules.has(rule))
        report(rule, check(match[2] ?? '', path, context), match.index);
  if (within((context?.tree ?? repositoryTree).tooltips, path))
    for (const match of source.matchAll(
      /<[a-z][\w-]*(?:\s+[\w:-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+))?)*\s+title(?=\s|=|>)/gi,
    ))
      report('tooltip', tooltipMessage, match.index);
  return found;
}

/**
 * Reports each colour value of a stylesheet that may hold none.
 *
 * @param {string} directory
 * @param {string} path
 */
async function scanColourless(directory, path) {
  const text = await readFile(resolve(directory, path), 'utf8');
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '))
    .split('\n')
    .flatMap((line, index) => {
      const message = textRules['colour-literal'](line, path);
      return message === null
        ? []
        : [{ path, line: index + 1, rule: 'colour-literal', message }];
    });
}

/**
 * Reads the accepted exceptions.
 *
 * @param {string} directory
 * @returns {Promise<{ file: string; rule: string; reason: string }[]>}
 */
export async function readAllowlist(directory) {
  const file = resolve(directory, 'tools/checks/design-rules-allow.json');
  const text = await readFile(file, 'utf8').catch(() => '{"allow":[]}');
  const parsed = record(JSON.parse(text));
  if (!Array.isArray(parsed.allow)) return [];
  /** @param {unknown} value @returns {string} */
  const text_ = (value) => (typeof value === 'string' ? value : '');
  return parsed.allow.map((entry) => {
    const item = record(entry);
    return {
      file: text_(item.file),
      rule: text_(item.rule),
      reason: text_(item.reason),
    };
  });
}

/**
 * Reads the stylesheets that name the palette, so the colour rule reads the
 * same list that the build compiles. A missing stylesheet is a broken tree
 * and not a reason to stop checking colour.
 *
 * @param {string} directory
 * @param {import('./design-tree.mjs').DesignTree} tree
 */
function readStylesheets(directory, tree) {
  return Promise.all(
    [stylesheet, ...tree.themes].map(async (file) => ({
      file,
      text: await readFile(resolve(directory, file), 'utf8').catch(() => null),
    })),
  );
}

/**
 * Runs the check over one repository tree.
 *
 * @param {string} directory
 * @param {boolean} [prune] Remove the spacing exceptions that nothing uses.
 * @param {import('./design-tree.mjs').DesignTree} [tree]
 * @returns {Promise<number>} The process status.
 */
export async function main(directory, prune = false, tree = repositoryTree) {
  const allowed = await readAllowlist(directory);
  const sheets = await readStylesheets(directory, tree);
  const absent = sheets.find(({ text }) => text === null);
  if (absent) {
    process.stderr.write(
      `Design rule check failed: ${absent.file} is missing, so no colour token can be read.\n`,
    );
    return 1;
  }
  const css = sheets.map(({ text }) => text).join('\n');
  /** @param {string} rule */
  const applies = (rule) => tree.rules?.includes(rule) ?? true;
  const context = {
    tree,
    colourTokens: colourTokens(css),
    spacingNames: new Set(
      [...css.matchAll(/--spacing-([\w-]+)\s*:/g)].map(
        ([, name]) => name ?? '',
      ),
    ),
  };
  const typeNames = new Set(
    [...css.matchAll(/--text-([a-z][a-z0-9-]*)\s*:/g)].map(
      ([, name]) => name ?? '',
    ),
  );
  const named = await Promise.all(
    tree.files.map(async (file) => {
      const full = resolve(directory, file);
      return (await readFile(full, 'utf8').catch(() => null)) === null
        ? []
        : [full];
    }),
  );
  const files = (
    await Promise.all(
      tree.directories.map((folder) => filesIn(resolve(directory, folder))),
    )
  )
    .concat(named)
    .flat()
    .filter(
      (file) =>
        (/\.(?:tsx?|html)$/.test(file) && !/\.test\.tsx?$/.test(file)) ||
        spacingScope(relative(directory, file).split(sep).join('/'), tree),
    );
  /** @type {{ path: string; line: number; rule: string; message: string }[]} */
  const issues = (
    await Promise.all(
      tree.colourless.map((path) => scanColourless(directory, path)),
    )
  ).flat();
  /** @type {import('./design-tree.mjs').DesignProblem[]} */
  const spacing = [];
  for (const file of files) {
    const path = relative(directory, file).split(sep).join('/');
    const text = await readFile(file, 'utf8');
    const result = path.endsWith('.html')
      ? { rules: scanDocument(path, text, context), spacing: [] }
      : scanFile(path, text, context);
    spacing.push(...result.spacing.filter(({ rule }) => applies(rule)));
    if (rawTypeRole(path, text, typeNames, tree))
      issues.push({
        path,
        line: 1,
        rule: 'raw-type-role',
        message:
          'Use shared type tokens for size, line height, weight and text spacing.',
      });
    if (!/\.test\.tsx$/.test(path)) issues.push(...result.rules);
  }
  const failures = issues.filter(
    ({ path, rule }) =>
      applies(rule) &&
      (rule === 'raw-type-role' ||
        !allowed.some((entry) => entry.file === path && entry.rule === rule)),
  );
  const allowPath = resolve(directory, 'tools/checks/design-system-allow.json');
  const allowText = await readFile(allowPath, 'utf8').catch((error) => {
    if (record(error).code === 'ENOENT') return '{"allow":[]}';
    throw error;
  });
  const data = record(JSON.parse(allowText));
  if (!Array.isArray(data.allow))
    throw Error('Spacing exceptions need an allow array.');
  const entries = data.allow.map(record);
  const allow = entries.map((entry) => {
    if (
      typeof entry.file !== 'string' ||
      typeof entry.rule !== 'string' ||
      typeof entry.match !== 'string' ||
      typeof entry.reason !== 'string'
    )
      throw Error('Every exception needs a file, rule, match and reason.');
    return {
      file: entry.file,
      rule: entry.rule,
      match: entry.match,
      reason: entry.reason,
    };
  });
  const active = new Set(spacing.map(problemKey));
  if (prune) {
    const kept = allow.filter((i) => active.has(problemKey(i)));
    if (kept.length !== allow.length) {
      data.allow = kept;
      await writeFile(allowPath, JSON.stringify(data, null, 2) + '\n');
    }
  }
  const exact = new Set(allow.map(problemKey));
  const spacingFailures = spacing.filter((i) => !exact.has(problemKey(i)));
  if (spacingFailures.length)
    process.stderr.write(
      'Design system check failed:\n' +
        spacingFailures
          .map((i) => `  ${i.file}: ${i.rule}: ${i.match}`)
          .join('\n') +
        '\n',
    );
  if (failures.length > 0) {
    process.stderr.write(
      [
        'Design rule check failed:',
        ...failures.map(
          (failure) =>
            `  ${failure.path}:${failure.line}: ${failure.rule}: ${failure.message}`,
        ),
        'Add the exception with its reason to tools/checks/design-rules-allow.json only when the rule cannot hold.',
      ].join('\n') + '\n',
    );
    return 1;
  }
  process.stdout.write(
    `Design rules: ${files.length} files checked, ${allowed.length} accepted exceptions, ${spacing.length} recorded spacing cases.\n`,
  );
  return spacingFailures.length ? 1 : 0;
}

// The rule functions above are imported by the unit test, so the check itself
// runs only when this file is the program.
if (import.meta.main) {
  const args = process.argv.slice(2).filter((arg) => arg !== '--prune');
  if (args.length && (args.length !== 2 || args[0] !== '--root')) {
    process.stderr.write(
      'Usage: node tools/checks/check-design-rules.mjs [--root <directory>] [--prune]\n',
    );
    process.exit(1);
  }
  process.exit(
    await main(resolve(args[1] ?? root), process.argv.includes('--prune')),
  );
}
