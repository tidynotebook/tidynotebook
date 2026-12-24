/**
 * The one recipe of every control, as pure functions.
 *
 * A control in `controls.tsx` is JSX, so no unit test can load it. The rules
 * that decide how a control looks, and how it names itself to a person who
 * cannot see it, are not JSX, and they are the part a rule of this repository
 * holds: the named scale, the palette, the ban on making a colour at paint
 * time, and the accessible name of every action. They live here so
 * `control-classes.test.ts` can read them, and every control of the product
 * renders with them.
 *
 * Nothing outside this module writes the classes of a button, a clickable
 * row, a field or a keyboard hint.
 */
import {
  transitionRaise,
  transitionState,
  transitionSurface,
} from './motion.ts';

/**
 * The focus treatment of a control with room around it.
 *
 * One treatment for the whole product: the `focus-outline` utility of
 * `packages/ui/src/theme.css`, a thin ring of the focus colour, which
 * `theme.test.ts` holds to the 3 to 1 non text minimum on every surface. The
 * ring sits outside the control, so it never covers the label.
 *
 * The shared `focus-visible` variant shows it only for focus that a
 * navigation key moved (`focus-input.ts`).
 */
export const focusOutline = 'focus-visible:focus-outline';

/**
 * The focus treatment of a control inside a box that scrolls.
 *
 * The same ring, drawn inside the edge of the control. A tree row, a
 * menu row and a list row sit in a box that clips its children, and an
 * outline offset outward is the part that box cuts off first.
 */
export const focusOutlineInset = 'focus-visible:focus-outline-inset';

/**
 * A short property, such as P2, keeps a full touch target. The target grows to
 * the left of the mark, so the properties of a row stay evenly apart.
 */
const propertyTarget =
  'relative coarse:before:absolute coarse:before:inset-y-0 coarse:before:end-0 coarse:before:min-w-touch-target';

const forcedSelection =
  'forced-colors:outline-1 forced-colors:-outline-offset-1 forced-colors:focus-visible:outline-2 forced-colors:focus-visible:-outline-offset-2';

/** Forced colours remove a fill, so an edge shows where the button is. */
const forcedFill =
  'forced-colors:outline-1 forced-colors:-outline-offset-1 forced-colors:focus-visible:outline-2 forced-colors:focus-visible:outline-offset-2';

const forcedFieldFocus =
  'forced-colors:focus-visible:outline-2 forced-colors:focus-visible:outline-offset-2 forced-colors:focus-visible:outline-solid';

/** How a button looks. */
export type ButtonVariant =
  'primary' | 'secondary' | 'ghost' | 'link' | 'danger';

/** How large a button is. */
export type ButtonSize =
  'property' | 'field' | 'compact' | 'default' | 'segment';
export type IconSize = 'row' | 'toolbar' | 'header' | 'rail' | 'stack';

/**
 * The tone of a quiet button.
 *
 * `danger` marks a ghost or a secondary button that starts a destructive
 * action, such as Delete on a Trash row, before the filled
 * `danger` variant confirms it. The tone is part of the recipe and never a
 * class a caller adds, because two colour utilities on one element are decided
 * by the stylesheet and not by the caller.
 */
export type ButtonTone = 'danger';

/** The colour key of one button: its variant, and its tone where it has one. */
type ButtonColour = ButtonVariant | 'secondary-danger' | 'ghost-danger';

/**
 * The colour and surface of every button, written out in full.
 *
 * Tailwind reads the source text to decide which utilities to emit, so a
 * class that a template builds from a prefix and a name is never emitted
 * unless another file happens to write it whole. The group hover of a compact
 * primary or danger button was such a class, and it drew no hover at all.
 * Every class is therefore a whole word here.
 *
 * A disabled button states that it is unavailable with its own colours: the
 * muted text on the surface of `disabledButtonSurface`, in every state. An
 * opacity on the whole control did that before, and it made a colour at paint
 * time that no contrast test could see: the ink fill of a primary button at
 * half strength was a grey fill that still read as the action of the screen.
 * The hover of a disabled button names the same surface. A variant prefix
 * outranks the plain class, and the second prefix outranks the hover of the
 * resting recipe, so the outcome does not depend on the order of the
 * stylesheet. A compact button carries both states on its `group`.
 */
const buttonColours: Readonly<
  Record<'button' | 'group', Readonly<Record<ButtonColour, string>>>
> = {
  button: {
    primary: `bg-accent-fill text-on-accent hover:bg-accent-fill-hover disabled:bg-hover disabled:hover:bg-hover disabled:text-muted ${forcedFill}`,
    danger: `bg-danger-fill text-on-danger hover:bg-danger-fill-hover disabled:bg-hover disabled:hover:bg-hover disabled:text-muted ${forcedFill}`,
    secondary:
      'border border-edge-line bg-card text-strong shadow-raised hover:bg-hover disabled:bg-card disabled:hover:bg-card disabled:text-muted',
    'secondary-danger':
      'border border-edge-line bg-card text-danger shadow-raised hover:bg-danger-surface disabled:bg-card disabled:hover:bg-card disabled:text-muted',
    ghost:
      'bg-transparent text-strong hover:bg-hover disabled:bg-transparent disabled:hover:bg-transparent disabled:text-muted',
    link: 'bg-transparent text-accent hover:underline disabled:bg-transparent disabled:hover:bg-transparent disabled:text-muted disabled:hover:no-underline',
    'ghost-danger':
      'bg-transparent text-danger hover:bg-danger-surface disabled:bg-transparent disabled:hover:bg-transparent disabled:text-muted',
  },
  group: {
    primary: `bg-accent-fill text-on-accent group-hover:bg-accent-fill-hover group-disabled:bg-hover group-disabled:group-hover:bg-hover group-disabled:text-muted ${forcedFill}`,
    danger: `bg-danger-fill text-on-danger group-hover:bg-danger-fill-hover group-disabled:bg-hover group-disabled:group-hover:bg-hover group-disabled:text-muted ${forcedFill}`,
    secondary:
      'border border-edge-line bg-card text-strong shadow-raised group-hover:bg-hover group-disabled:bg-card group-disabled:group-hover:bg-card group-disabled:text-muted',
    'secondary-danger':
      'border border-edge-line bg-card text-danger shadow-raised group-hover:bg-danger-surface group-disabled:bg-card group-disabled:group-hover:bg-card group-disabled:text-muted',
    ghost:
      'bg-transparent text-strong group-hover:bg-hover group-disabled:bg-transparent group-disabled:group-hover:bg-transparent group-disabled:text-muted',
    link: 'bg-transparent text-accent group-hover:underline group-disabled:bg-transparent group-disabled:group-hover:bg-transparent group-disabled:text-muted group-disabled:group-hover:no-underline',
    'ghost-danger':
      'bg-transparent text-danger group-hover:bg-danger-surface group-disabled:bg-transparent group-disabled:group-hover:bg-transparent group-disabled:text-muted',
  },
};

/** The colour and surface of one button. */
function buttonVariantClassName(
  variant: ButtonVariant,
  tone: ButtonTone | undefined,
  interaction: 'button' | 'group',
  settingsRow = false,
): string {
  const colours = buttonColours[interaction];
  const key =
    tone === 'danger' && variant === 'secondary'
      ? 'secondary-danger'
      : tone === 'danger' && variant === 'ghost'
        ? 'ghost-danger'
        : variant;
  // Phone Settings actions have no raised surface. Their desktop depth stays.
  return settingsRow
    ? colours[key].replace(' shadow-raised ', ' fine:shadow-raised ')
    : colours[key];
}

/**
 * The surface a disabled button rests on, by variant.
 *
 * A filled button gives up its fill, because the fill is what states that
 * this is the action of the screen. Every other button keeps its surface.
 * Each of these is a fill that `theme-rules.ts` holds the muted text to, so
 * an unavailable label still reads on every palette.
 */
export const disabledButtonSurface: Readonly<
  Record<ButtonVariant, 'bg-hover' | 'bg-card' | 'bg-transparent'>
> = {
  primary: 'bg-hover',
  danger: 'bg-hover',
  secondary: 'bg-card',
  ghost: 'bg-transparent',
  link: 'bg-transparent',
};

/**
 * The appearance of a button, as classes.
 *
 * A control that navigates is an anchor and never a button, so the platform
 * keeps the middle click, the context menu, and the address. The router of
 * the application owns that anchor, so this function hands out the same
 * appearance to it and every action button of a screen looks the same.
 *
 * `primary` is the one action of a screen. `secondary` is every other button:
 * the card fill, the resting divider as its edge and one elevation step, so a
 * light palette shows the shadow and a dark palette shows the edge. `ghost` is
 * an icon only action and a Cancel, and it draws nothing until a pointer or the
 * keyboard reaches it. `danger` confirms a destructive action.
 *
 * A filled button reads its hover fill from the palette. The registry moves
 * that fill away from the page background, so the control comes forward on a
 * light palette and on a dark one, and the contrast test holds the label of the
 * fill on it. Nothing scales on press: a control that moves under the pointer
 * moves the target a person is aiming at.
 */
export function buttonClassName(
  options: {
    readonly variant?: ButtonVariant | undefined;
    readonly size?: ButtonSize | undefined;
    readonly tone?: ButtonTone | undefined;
    readonly iconOnly?: boolean | undefined;
    readonly iconSize?: IconSize | undefined;
    readonly compact?: boolean | undefined;
    readonly settingsRow?: boolean;
    readonly textEdge?: 'start' | 'end' | undefined;
    readonly className?: string | undefined;
  } = {},
): string {
  const variant = options.variant ?? 'primary';
  const size = options.size ?? 'default';
  const compact = options.compact === true;
  const variantClass = compact
    ? 'group bg-transparent'
    : buttonVariantClassName(
        variant,
        options.tone,
        'button',
        options.settingsRow,
      );

  const property = size === 'property';
  const field = size === 'field';
  const compactSize = property || field || compact || size === 'compact';
  const square = 'size-compact-control coarse:size-touch-target';
  const iconSizes = {
    row: square,
    toolbar: square,
    header: square,
    rail: square,
    stack: 'h-compact-control coarse:h-touch-target coarse:min-w-touch-target',
  } as const;
  const textPadding = options.settingsRow
    ? 'px-2 coarse:px-0'
    : options.textEdge === 'end'
      ? 'ps-2 narrow-coarse:ps-4'
      : options.textEdge === 'start'
        ? 'pe-2 narrow-coarse:pe-4'
        : property
          ? 'px-1'
          : field
            ? 'px-2'
            : size === 'compact' && !compact
              ? 'px-2 narrow-coarse:px-4'
              : 'px-3 narrow-coarse:px-4';
  const sizeClass = options.iconOnly
    ? `ui-icon-button ${iconSizes[options.iconSize ?? 'header']} p-0 ${compact && options.iconSize === 'row' ? 'fine:pl-1' : ''}`
    : size === 'segment'
      ? 'min-w-0 px-2 py-field-block text-center coarse:py-touch-row'
      : field
        ? `${textPadding} py-1 coarse:py-touch-row`
        : `${compactSize ? 'h-compact-control' : 'h-control'} ${textPadding} coarse:h-touch-target ${property ? propertyTarget : 'coarse:min-w-touch-target'}`;
  return [
    `ui-button inline-flex shrink-0 cursor-pointer items-center ${field ? 'min-w-0 max-w-full justify-start text-left' : 'justify-center'} ${property ? 'min-w-0 max-w-full gap-1 text-secondary' : field ? 'gap-2 text-body' : 'gap-2 text-label'} ${field ? '' : 'whitespace-nowrap'} rounded-md no-underline ${transitionSurface} ${compact ? 'focus-visible:outline-none' : field || options.iconOnly ? focusOutlineInset : focusOutline} disabled:cursor-not-allowed`,
    variantClass,
    sizeClass,
    'forced-colors:aria-pressed:outline-1 forced-colors:aria-pressed:-outline-offset-1 forced-colors:aria-pressed:focus-visible:outline-2 forced-colors:aria-pressed:focus-visible:-outline-offset-2',
    options.className ?? '',
  ]
    .filter(Boolean)
    .join(' ');
}

export function buttonIconClassName(size?: ButtonSize, iconSize?: IconSize) {
  const glyph =
    size === 'property'
      ? 'glyph:size-icon-property'
      : iconSize === 'row'
        ? 'glyph:size-icon-row-action'
        : iconSize === 'toolbar'
          ? 'glyph:size-icon-toolbar'
          : '';
  return `inline-flex shrink-0 items-center justify-center ${glyph}`;
}

/**
 * The visible surface inside a compact button.
 *
 * The visible surface takes the focus treatment, fill and hover state.
 * An icon-only surface stays square. A disclosure uses glyph padding to
 * keep its fill inside the row focus outline.
 */
export function compactButtonVisualClassName(options: {
  readonly variant?: ButtonVariant | undefined;
  readonly size?: ButtonSize | undefined;
  readonly tone?: ButtonTone | undefined;
  readonly iconOnly: boolean;
  readonly endAligned?: boolean;
  readonly iconSize?: IconSize | undefined;
}): string {
  const variant = options.variant ?? 'primary';
  const sizeClass =
    options.iconSize === 'stack'
      ? 'h-7 px-1'
      : options.iconSize === 'row'
        ? 'p-0.5'
        : options.iconOnly
          ? 'h-7 w-7'
          : options.endAligned
            ? 'h-7 ps-2'
            : 'h-7 px-2';
  return [
    `inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md ${transitionSurface}`,
    'group-focus-visible:focus-outline',
    buttonVariantClassName(variant, options.tone, 'group'),
    sizeClass,
  ].join(' ');
}

/**
 * The appearance of an account avatar, as classes.
 *
 * A monochrome circle of the initial of the account, and the one mark of the
 * product that is not an icon and not a word. It is 24 px, one step wider than
 * the 16 px icon beside it, because a letter needs more room than a glyph drawn
 * on the icon grid. `edgeControlClassName` reads that width, so the two facts
 * stay one fact.
 */
export function avatarClassName(
  size: 'account' | 'menu' | 'value' = 'account',
): string {
  const mark = {
    account: 'size-6 bg-active',
    menu: 'size-5 border border-edge-line bg-card',
    value: 'size-4 border border-edge-line bg-card',
  };
  return `inline-flex shrink-0 ${mark[size]} items-center justify-center rounded-full text-avatar text-strong`;
}

/** The mark that a control at the edge of a frame draws inside its box. */
export type EdgeMark = 'icon' | 'avatar';

/** The side of a frame that a control sits on. */
export type FrameEdge = 'start' | 'end';

/**
 * The pull of a small compact control at the edge of a frame, as classes.
 *
 * A compact control keeps the 44 px touch target and draws a smaller surface
 * inside it, so the mark that a person reads sits well inside the box. At the
 * edge of a frame that distance pushes the mark off the gutter line, and the
 * header stops lining up with the page below it. The control takes the
 * distance back as a negative margin: the box grows into the gutter, the
 * touch target stays 44 px, and the mark lands on the line. The sidebar
 * reaches the same line with padding, because a row of 8 px inside a column
 * of 8 px puts the text of the row 16 px from the edge.
 *
 * The pull is half of the difference between the box and the mark. A small
 * control is 44 px under touch and 28 px from the medium width up, an icon is
 * 16 px and the avatar of the account menu is 24 px. An icon therefore takes
 * 14 px and then 6 px, and the avatar takes 10 px and then 2 px.
 * `control-classes.test.ts` holds each string below to that arithmetic.
 */
/** The same optical slot works at either edge. Targets grow around it. */
export function edgeControlClassName(options: {
  readonly edge: FrameEdge;
  readonly mark: EdgeMark;
}): string {
  return options.mark === 'avatar'
    ? 'relative inline-flex h-6 w-6'
    : 'relative inline-flex h-4 w-4';
}

/**
 * The box of a row of small compact controls that scrolls sideways, as
 * classes.
 *
 * A row that can hold more controls than its width, such as the formatting
 * tools of a note, scrolls instead of hiding the rest in a menu, so every
 * control stays one press away and no list covers the text.
 *
 * A box that scrolls clips what reaches past it. The first control of the row
 * pulls its box into the gutter so its mark lands on the line of the text
 * (`edgeControlClassName`), and inside a scroller that pull is the part the
 * box cuts off. The scroller takes the pull instead: it grows by the pull on
 * both sides, so the first and the last mark land on the line. From the
 * medium width up a control is as small as its surface, and the focus outline
 * reaches four pixels past it, so the scroller grows four pixels more and
 * pads them back. Under touch the 44 px box already holds the outline.
 * `control-classes.test.ts` holds the strings to that arithmetic.
 */
export function controlStripClassName(): string {
  return 'flex items-center overflow-x-auto py-1';
}

/**
 * The appearance of a clickable row, as classes.
 *
 * One recipe for every row a person can press: a tree row, a list row, a menu
 * row, a row of the command palette and a footer row of the sidebar. One
 * line of text and equal padding give a row its height. Space and fill
 * separate adjacent rows.
 *
 * `selected` is the choice a person made, for example the folder that a new
 * note goes into. `current` is the route that is open, which a row states to
 * assistive software with `aria-current`. Both read as one mark, because a
 * person reads one list and needs one answer to "which row is mine".
 *
 * `inset` is true by default, because almost every row of the product sits in
 * a box that scrolls and clips. A row that stands on its own passes false and
 * takes the outward outline of every other control.
 *
 * `interactive` is true by default. A row that is only a container, with the
 * actions inside it, passes false: it keeps the size, the radius and the
 * spacing of a row and drops the pointer, the hover and the focus treatment,
 * so the cursor never promises an action the row does not have.
 *
 * `danger` is a row that destroys something, such as Delete in a menu, or a
 * row that reports work a person has to rescue. The tone is part of the
 * recipe and not a class a caller adds, because two colour utilities on one
 * element are decided by the order of the stylesheet and not by the order of
 * the string: `text-danger` appended to this recipe lost to the `text-ink` of
 * the recipe itself, so every Delete row of the product was the colour of
 * every other row.
 */
/** Row content stays on the parent edge; its painted hit surface grows into the gutter. */
export const contentEdgeRowClassName =
  'ui-content-row relative isolate before:absolute before:inset-y-0 before:-inset-x-2 narrow-coarse:before:-inset-x-3 before:-z-10 before:rounded-md coarse:before:rounded-lg before:bg-inherit before:pointer-events-auto';

export const rowPadding = {
  compact: 'py-tree-row coarse:py-touch-row',
  menu: 'py-menu-row coarse:py-touch-row',
  list: 'py-list-row coarse:py-menu-row',
  pageLink: 'py-list-row coarse:py-touch-row',
  /*
   * A task row puts its box, its actions and the touch area of its marks on
   * the line of the text beside them, so under touch its padding holds the
   * part of each touch target that goes past that line.
   */
  task: 'py-list-row coarse:py-touch-row',
} as const;

export function rowClassName(
  options: {
    readonly layout?: boolean;
    readonly density?: keyof typeof rowPadding;
    readonly divider?: boolean;
    readonly contentEdge?: boolean;
    readonly selected?: boolean | undefined;
    /** Aligns a Settings control with the content column. */
    readonly flush?: boolean | undefined;
    readonly current?: boolean | undefined;
    readonly inset?: boolean | undefined;
    readonly interactive?: boolean | undefined;
    readonly danger?: boolean | undefined;
    /**
     * Keeps the body weight on a marked row. A list whose mark follows the
     * pointer or the arrow keys, such as the command palette, changes the
     * mark on every move, and a heavier weight changed the width of the
     * text and the height of a row that wraps.
     */
    readonly steadyWeight?: boolean | undefined;
    readonly className?: string | undefined;
  } = {},
): string {
  const marked = options.selected === true || options.current === true;
  const weight =
    marked && options.steadyWeight !== true ? 'text-label' : 'text-body';
  const interactive = options.interactive ?? true;
  // A row with a tone keeps that tone in every state, so the mark and the
  // hover of a toned row change the fill alone. One colour utility for one
  // element, because two of them are decided by the order of the stylesheet
  // and not by the order of the string.
  const toned = options.danger === true;
  const colour = toned ? 'text-danger' : 'text-strong';
  const state = marked
    ? toned
      ? 'bg-active'
      : 'bg-active text-strong'
    : interactive
      ? toned
        ? 'hover:bg-hover'
        : 'hover:bg-hover hover:text-strong'
      : '';
  // A row that is a button can be disabled, such as a menu row that cannot
  // run now. It takes the muted text and keeps its fill under the pointer,
  // the way a disabled button does, and no opacity makes a colour of it. A
  // marked row states no hover, so it has none to undo.
  const disabled = interactive
    ? marked
      ? 'disabled:cursor-not-allowed disabled:text-muted'
      : 'disabled:cursor-not-allowed disabled:text-muted disabled:hover:bg-transparent disabled:hover:text-muted'
    : '';
  return [
    `${options.layout === false ? '' : 'ui-tree-row flex items-center gap-2 rounded-md coarse:rounded-lg ' + rowPadding[options.density ?? 'compact'] + ' ' + (options.flush === true || options.contentEdge ? 'px-0' : 'px-2 narrow-coarse:px-3')} ${weight} ${colour} no-underline ${transitionSurface}`,
    options.contentEdge ? contentEdgeRowClassName : '',
    options.divider
      ? 'relative after:pointer-events-none after:absolute after:inset-x-0 after:top-full after:border-t after:border-edge-subtle last:after:hidden'
      : '',
    interactive ? 'cursor-pointer' : '',
    disabled,
    interactive
      ? options.inset === false
        ? focusOutline
        : focusOutlineInset
      : '',
    state,
    marked
      ? 'row-active-text'
      : interactive
        ? 'hover:not-disabled:row-hover-text'
        : '',
    marked ? forcedSelection : '',
    options.className ?? '',
  ]
    .filter(Boolean)
    .join(' ');
}

/**
 * The appearance of one button of the view bar of the sidebar, as classes.
 *
 * An icon-only button that selects what the sidebar shows. It is 44 px under
 * touch and 32 px on a desktop. The view that shows takes the mark of a current
 * row, so the bar and the tree state "where am I" in one way, and a view that
 * does not show is muted until a pointer reaches it.
 */
export function sidebarViewClassName(options: {
  readonly current: boolean;
}): string {
  return [
    `ui-button ui-icon-button size-compact-control p-0 coarse:size-touch-target inline-flex shrink-0 cursor-pointer items-center justify-center rounded-md ${transitionSurface} ${focusOutline}`,
    options.current
      ? `bg-active text-strong ${forcedSelection}`
      : 'text-muted hover:bg-hover hover:text-strong',
  ].join(' ');
}

/**
 * The appearance of a task box, as classes.
 *
 * A task box is a control whose state a person reads from its shape alone, so
 * it is one of the five controls that take the component edge. The published
 * page draws the native box of a task with a copy of these classes. No test
 * holds the copy to this recipe, so change them together. The editor draws the
 * same box with the same edge from its theme. This is the one place of the web
 * that names the task box edge, so the `stateful-edge` rule reads it here and
 * needs no exception.
 */
export function taskBoxClassName(completed = false): string {
  const state = completed
    ? 'border-accent-fill bg-accent-fill text-on-accent forced-colors:forced-color-adjust-none forced-colors:border-system-highlight forced-colors:bg-system-highlight forced-colors:text-system-highlight-text'
    : 'border-edge bg-app';
  return `size-4 appearance-none rounded-sm border align-(--alignment-note-task) ${state}`;
}

/**
 * The target around a task box that completes or reopens a task, as classes.
 *
 * The button has the width of the box and the height of the title line, so
 * the box sits on the content edge and the gap of the row is the only space
 * between the box and the title. A pseudo-element holds the hit area: 24 px
 * around the box with a fine pointer, and the touch target under touch. The
 * touch target ends at the start of the title, which is `gap={3}` of the
 * task row after the box, so it grows into the page gutter and never covers the title, which
 * selects the task. The focus ring takes the box shape. The pseudo-element
 * has no inset on an axis that it centres on, because the flex alignment of
 * the button then places it.
 */
export function taskCheckTargetClassName(): string {
  return 'relative inline-flex h-5 w-4 shrink-0 items-center justify-center self-start rounded-sm before:absolute before:size-6 coarse:before:-right-3 coarse:before:size-touch-target focus-visible:focus-outline';
}

/**
 * A slot at the end of a task row, such as its actions, as classes. It has
 * the height of the title line, so its control stays on that line, the way
 * the task box does.
 */
export function taskRowEndClassName(): string {
  return 'flex h-5 shrink-0 items-center self-start';
}

/**
 * The slot of the box, the plus or the link of a step, as classes. Under touch
 * the words of a step have the padding of a touch row, so the slot starts at
 * their first line.
 */
export function taskStepMarkClassName(): string {
  return 'box-content flex h-5 min-w-4 shrink-0 items-center justify-center self-start coarse:py-touch-row';
}

/** The words of a step that a person cannot change, as classes. */
export function taskStepWordsClassName(): string {
  return 'min-w-0 flex-1 wrap-anywhere text-secondary text-strong coarse:py-touch-row';
}

/**
 * The slot of the actions button at the end of a task row, as classes. The
 * button is wider than its glyph, so a negative end margin puts the glyph on
 * the content edge, the way the task box is on the other edge. The rest of
 * the button goes into the gutter of the page.
 */
export function taskRowActionsClassName(): string {
  return 'flex h-5 shrink-0 items-center self-start -me-icon-button-edge coarse:-me-touch-icon-button-edge';
}

/**
 * A mark in a task row that shows one of its fields in the side panel, as
 * classes. It reads as the metadata text beside it. A pseudo-element grows its
 * target to 24 px, and to the touch target on coarse pointers, and the mark keeps the
 * height of the text, so the facts of a row that wrap to a second line stay
 * one text line apart.
 */
export function taskMarkClassName(): string {
  return 'relative inline-flex min-w-0 items-center gap-1 rounded-sm fine-hover:hover:text-strong focus-visible:focus-outline before:absolute before:top-1/2 before:left-1/2 before:h-6 before:w-full before:min-w-6 before:-translate-1/2 coarse:before:h-touch-target';
}

/**
 * The appearance of one tab of a set of views, as classes.
 *
 * A tab chooses which view of one thing a panel shows, such as the changes
 * of a version or its preview in History. It reads as a chip: the text of a
 * control at the medium weight, `rounded-md`, the hover fill at rest and the
 * fill of a chosen row when its view shows, so the tab that is open is the one
 * mark of the set and no line is drawn under it. It is 28 px on a desktop and
 * 44 px under touch, like a row.
 */
export function tabClassName(options: { readonly selected: boolean }): string {
  return [
    `ui-button ui-compact h-compact-control px-3 coarse:h-touch-target narrow-coarse:px-4 inline-flex shrink-0 cursor-pointer items-center rounded-md text-label ${transitionSurface} ${focusOutline}`,
    options.selected
      ? `bg-active text-strong ${forcedSelection}`
      : 'text-muted hover:bg-hover hover:text-strong',
  ].join(' ');
}

/**
 * The appearance of a field inside a row, as classes.
 *
 * A row of the tree turns its name into this field while a person renames
 * it. The field takes the height of the text inside the row, so the row keeps
 * its own height and the rows below it do not move. It has the fill of a field
 * and the resting edge, and the focus edge of every field.
 */
export function inlineFieldClassName(): string {
  return `ui-field h-control px-3 coarse:h-touch-target min-w-0 flex-1 rounded-md border bg-app text-body placeholder:text-body text-strong border-edge-line ${focusOutlineInset}`;
}

/**
 * The title uses a separate text layer for highlights, so its native text
 * stays transparent.
 *
 * The description takes the smaller muted text of the description in a task
 * row, so the editor keeps the two levels of the row it replaces. Its
 * placeholder is slanted: it has the colour of a typed description, so the
 * slant tells the empty field from a written one.
 */
export function inlineTextAreaClassName(
  part: 'title' | 'description' | 'detail-title' | 'step',
): string {
  const text =
    part === 'title'
      ? 'relative wrap-anywhere text-body placeholder:text-body text-transparent'
      : part === 'detail-title'
        ? 'text-title-header text-strong'
        : part === 'step'
          ? 'wrap-anywhere text-secondary placeholder:text-secondary text-strong'
          : 'text-secondary placeholder:text-secondary text-muted placeholder:italic';
  return `block w-full resize-none field-sizing-content border-0 bg-transparent caret-strong ${focusOutlineInset} coarse:min-h-touch-target coarse:py-touch-row placeholder:text-muted ${text}`;
}

/**
 * An inline edit target pads its hover fill, and its wrapper bleeds by the
 * same amount, so the text keeps the column edge of the rows around it.
 */
export const inlineTaskEditBleed = '-mx-2 -my-0.5';
export const inlineTaskEditTarget = 'px-2 py-0.5 coarse:min-h-touch-target';

/**
 * The editor that replaces a task row, as classes. Its card goes into the
 * gutter of the page by its own padding, the way the fill of a selected row
 * does, so the task box and the title keep their place. Above and below the
 * text it has the padding of the row. Under touch the text fields hold that
 * padding, so the box takes it too. The options start at the text.
 */
export const taskRowEditClassNames = {
  card: '-mx-2 narrow-coarse:-mx-3',
  text: 'px-2 narrow-coarse:px-3 py-list-row coarse:py-0',
  check: 'flex shrink-0 self-start coarse:py-touch-row',
  options: 'narrow-coarse:ps-1',
  optionStrip: 'ps-8 pe-2 coarse:py-0',
  // The touch target goes over the lower padding of the name.
  description: 'coarse:-mt-2',
} as const;

export const taskPropertyRowClassName = '-ms-1';

export const taskTitleMatchClasses = {
  mirror:
    'pointer-events-none absolute inset-0 overflow-hidden whitespace-pre-wrap wrap-anywhere text-body text-strong coarse:py-touch-row',
  // The negative margin cancels the highlight padding so the mirror keeps the textarea's text layout.
  match:
    '-mx-hairline box-decoration-clone rounded-sm bg-accent-match px-hairline text-accent-match-text',
};

/** The classes of the parts of one checkbox and its label. */
export type CheckboxClassNames = {
  /** The label around the box and its words. */
  readonly label: string;
  /** The frame of the box, which holds the box and its check mark. */
  readonly frame: string;
  /** The native box, its appearance drawn again from the theme. */
  readonly box: string;
  /** The check mark over the box, which shows while the box is checked. */
  readonly mark: string;
};

/**
 * The appearance of a checkbox and its label, as classes.
 *
 * The box is a native input, so the space key, the label click and the
 * reported state come from the platform. Its own appearance is removed and
 * drawn again from the theme, because a native box paints the accent of the
 * operating system. The box carries the component edge, `edge`, which is one
 * of the five controls that it is reserved for: a person reads the state of a
 * checkbox from its shape alone. The check mark is the check glyph of the icon
 * set, which follows the box with `peer-checked`.
 *
 * `Checkbox` of `controls.tsx` and the find panel of the editor, which builds
 * its own DOM, both read this.
 */
export function checkboxClassNames(
  options: {
    readonly disabled?: boolean | undefined;
    readonly invalid?: boolean | undefined;
  } = {},
): CheckboxClassNames {
  return {
    // The padding makes the pointer target larger, and the equal negative margin
    // takes it back, so the parent gap alone sets the space around the row. In a
    // block wrapper the label sits on a line box; `align-top` keeps the
    // descender space of that line out of the gap under the row.
    label: `align-top inline-flex items-center gap-2 py-1 -my-1 text-body coarse:py-touch-row coarse:-my-touch-row ${options.disabled === true ? 'cursor-not-allowed text-muted' : 'cursor-pointer text-strong'}`,
    frame: 'relative inline-flex size-4 shrink-0 items-center justify-center',
    box: `peer size-4 cursor-pointer appearance-none forced-colors:appearance-auto rounded-sm border ${options.invalid === true ? 'border-danger' : 'border-edge checked:border-accent-fill disabled:checked:border-edge'} bg-app ${transitionSurface} checked:bg-accent-fill disabled:cursor-not-allowed disabled:checked:bg-hover ${focusOutline}`,
    mark: 'pointer-events-none absolute inset-0 hidden text-on-accent peer-checked:block peer-disabled:text-muted forced-colors:peer-checked:hidden',
  };
}

/**
 * The parts of the surface of a menu: each class and the value it sets.
 *
 * One table states both, so the classes of a menu and the style of a menu
 * that no class reaches cannot drift. `theme-variables.test.ts` holds each
 * value to the theme variable that its class reads.
 */
const menuSurfaceParts = [
  {
    classes: 'rounded-lg',
    property: 'borderRadius',
    value: 'var(--radius-lg)',
  },
  {
    classes: 'border border-overlay-edge',
    property: 'border',
    value: '1px solid var(--notes-border-overlay)',
  },
  {
    classes: `bg-overlay state-overlay`,
    property: 'backgroundColor',
    value: 'var(--notes-surface-overlay)',
  },
  { classes: 'p-1', property: 'padding', value: 'var(--spacing)' },
  {
    classes: 'shadow-overlay',
    property: 'boxShadow',
    value: 'var(--shadow-overlay)',
  },
] as const;

/**
 * The surface of a menu, as classes: a raised card of the overlay step.
 *
 * `rounded-lg`, the subtle edge of a raised surface and the card plane, with
 * a small inset for its rows. A menu of `menu.tsx` reads it.
 */
export function menuSurfaceClassName(roomy = false): string {
  const parts = menuSurfaceParts.map((part) =>
    roomy && part.property === 'padding' ? 'p-3 gap-2' : part.classes,
  );
  return `flex flex-col ${parts.join(' ')} ${transitionRaise}`;
}

/**
 * The surface of a menu, as style values, for a typed adapter whose menu no
 * class reaches: the completion list of the editor, which CodeMirror builds.
 */
export const menuSurfaceStyle: Readonly<Record<string, string>> =
  Object.fromEntries(
    menuSurfaceParts.map((part) => [part.property, part.value]),
  );

/** The class and the value of each part of the surface of a menu. */
export const menuSurfaceValues: readonly {
  readonly classes: string;
  readonly property: string;
  readonly value: string;
}[] = menuSurfaceParts;

/** Fields use the body role. The iOS-only viewport rule prevents focus zoom. */

/**
 * The appearance of a field, as classes.
 *
 * A text field, a select and a read only field all read this, so the three
 * copies of one field are one field. The resting edge is the derived divider: a
 * field is identified by its label above it, by its fill and by the ring it
 * takes when it is active, and the component edge on a field read as a cage
 * around every form of the product. This is a choice and not a defect.
 *
 * Keyboard focus adds the focus colour on the edge and a ring at a quarter
 * of its strength.
 *
 * `invalid` is the error state, and it is the one other edge a field changes.
 */
export function fieldClassName(
  options: {
    readonly invalid?: boolean | undefined;
    readonly className?: string | undefined;
  } = {},
): string {
  return [
    `ui-field h-control px-3 coarse:h-touch-target w-full ${fieldSurface} text-body placeholder:text-body`,
    fieldEdge(options.invalid === true),
    options.className ?? '',
  ]
    .filter(Boolean)
    .join(' ');
}

/** The box, the fill and the focus ring that every field shares. */
const fieldSurface = `rounded-md border bg-app px-3 text-strong outline-none focus-visible:ring-2 focus-visible:ring-focus/25 ${forcedFieldFocus}`;

/** The edge of a field at rest and in its error state. */
function fieldEdge(invalid: boolean): string {
  return invalid
    ? 'border-danger'
    : 'border-edge-line focus-visible:border-focus';
}

/**
 * The appearance of a field of several lines, as classes.
 *
 * It is a field in every part but its size: it holds a document in Markdown,
 * so it is tall, a person can make it taller, and it sets its text in the
 * code face at the control step, as a source text is.
 */
export function textAreaClassName(
  options: {
    readonly invalid?: boolean | undefined;
    readonly size?: 'document' | 'short' | 'growing';
  } = {},
): string {
  return [
    `block w-full ${options.size === 'growing' ? 'max-h-48' : options.size === 'short' ? '' : 'min-h-64 font-mono'} resize-y py-2 text-body placeholder:text-body ${fieldSurface}`,
    fieldEdge(options.invalid === true),
  ].join(' ');
}

/**
 * The appearance of a field with no box of its own, as classes.
 *
 * The query of the command palette is a field inside a surface that already
 * frames it, so it takes no edge, no fill and no radius, and it takes the
 * body step of the chrome and the target height of every field. It owns
 * equal inner block padding, including the space above a containing row edge.
 */
export function bareFieldClassName(): string {
  return `ui-field ui-bare-field h-control coarse:h-touch-target py-field-block coarse:py-touch-row min-w-0 flex-1 border-0 bg-transparent text-body placeholder:text-body text-strong placeholder:text-muted`;
}

/**
 * The appearance of a select, as classes: a field with its own chevron.
 *
 * Safari on iOS and on macOS draws a native select in its own shape and
 * height and ignores the height of a field, so the select stood apart from
 * the fields beside it. The native appearance is removed, the field recipe
 * draws the box, and `SelectField` draws the chevron in the space at the end.
 */
export function selectClassName(): string {
  return fieldClassName({
    className: 'ui-select cursor-pointer appearance-none pe-select-edge',
  });
}

/**
 * The appearance of one key cap of a keyboard hint, as classes.
 *
 * The key cap uses the small role in monospace. A combination uses one cap
 * for each key.
 */
export function kbdClassName(): string {
  return 'inline-flex h-key-cap items-center rounded-sm border border-edge-line bg-surface px-1 font-mono text-key-cap text-muted';
}

/**
 * The appearance of a badge, as classes.
 *
 * A badge states one fact about the row it sits on, for example that a note
 * exists on this device alone. It is not a tone: a fill that a screen mixes
 * from a tone moves with its own label, so the two close on each other and
 * the label loses its minimum. The badge therefore takes the hover surface,
 * which the contrast test holds the muted text to, and it states its meaning in
 * its word.
 */
export function badgeClassName(): string {
  return 'inline-flex items-center rounded-sm bg-active px-2 text-secondary text-muted';
}

export const railBadgeClassName =
  'pointer-events-none absolute -top-1 -right-2 min-w-key-cap rounded-full bg-accent-fill text-center text-avatar text-on-accent ring-2 ring-surface tabular-nums coarse:top-0 coarse:right-0';

/** The real fill percentage, clamped to the track. */
export function meterFillPercent(value: number, max: number): number {
  if (!Number.isFinite(value) || value < 0 || !Number.isFinite(max) || max <= 0)
    throw new RangeError(
      'A meter needs a nonnegative value and a positive maximum.',
    );
  return Math.min(value / max, 1) * 100;
}

/** Whether use is near the limit but has not reached it. */
export function meterAlmostFull(value: number, max: number): boolean {
  return value / max >= 0.9 && value < max;
}

/** The one recipe of a static meter, including its limit state. */
export function meterClassNames(
  value: number,
  max: number,
  kind: 'capacity' | 'progress' = 'capacity',
): {
  readonly text: string;
  readonly settingsValue: string;
  readonly track: string;
  readonly fill: string;
} {
  const reached = kind === 'capacity' && value >= max;
  return {
    text: `text-secondary ${reached ? 'text-danger' : 'text-muted'}`,
    settingsValue: `text-body ${reached ? 'text-danger' : 'text-muted'}`,
    track: 'h-1.5 w-full overflow-hidden rounded-sm bg-hover',
    fill: `block h-1.5 w-full rounded-sm ${reached ? 'fill-danger-fill' : 'fill-accent-fill'}`,
  };
}

/**
 * The appearance of one day of a month calendar, as classes.
 *
 * A day fills the width of its cell of the sidebar calendar and is 28 px
 * high on a desktop, the height of a row, and 32 px under touch. Seven cells
 * of 44 px do not fit the narrowest sidebar, and the target stays above the
 * 24 px minimum of WCAG 2.5.8. It takes `rounded-md` and the row hover. Every
 * state is a fact a person reads without colour alone (the accent is only for a
 * link, a focus ring, a caret and a selection):
 *
 * - `selected` is the day the keyboard stands on and the calendar opens. It
 *   takes the fill of a chosen row.
 * - `today` takes the resting edge of a control and the title weight, so it
 *   reads beside a selected day and on its own. Every other day keeps a
 *   transparent edge of the same width, so no day moves.
 * - `inMonth` false is a day of the month before or after, in muted text.
 *
 * The mark of a day that holds a note is `calendarNoteMarkClassName`.
 */
export function calendarDayClassName(options: {
  readonly selected: boolean;
  readonly today: boolean;
  readonly inMonth: boolean;
}): string {
  const text =
    options.selected || options.today
      ? 'text-strong'
      : options.inMonth
        ? 'text-ink'
        : 'text-muted';
  return [
    `ui-calendar-day h-compact-control coarse:h-touch-target p-0 relative inline-flex w-full cursor-pointer items-center justify-center rounded-md border ${options.selected || options.today ? 'text-label' : 'text-body'} tabular-nums ${transitionSurface} ${focusOutlineInset}`,
    options.today ? 'border-edge-line' : 'border-transparent',
    options.selected
      ? `bg-active ${forcedSelection}`
      : 'hover:bg-hover hover:text-strong',
    text,
  ].join(' ');
}

/**
 * One day of a week strip, as classes: the weekday, the number of the day and
 * a count, one below the other. `over` marks the day under dragged items.
 */
export function weekDayClassName(options: {
  readonly today: boolean;
  readonly over: boolean;
}): string {
  return [
    `flex h-16 w-full cursor-pointer flex-col items-center justify-center rounded-md border p-0 tabular-nums aria-disabled:cursor-default ${transitionSurface} ${focusOutlineInset}`,
    options.over
      ? `border-focus bg-active ${forcedSelection}`
      : `${options.today ? 'border-edge-line' : 'border-transparent'} hover:bg-hover`,
    options.today ? 'text-label text-strong' : 'text-body text-ink',
  ].join(' ');
}

/**
 * The mark under the number of a day that holds a note, as classes.
 *
 * A dot in the muted text colour, which the contrast test holds on every
 * surface a day sits on. It is a shape, so it needs no colour to be read, and
 * the name of the day states it to a person who cannot see it.
 */
export function calendarNoteMarkClassName(): string {
  return 'pointer-events-none absolute bottom-0.5 size-1 rounded-full bg-muted forced-colors:border forced-colors:border-current';
}

/**
 * The approved history controls are tools of the format row.
 *
 * The button uses the compact target. Undo and Redo show the same 16 px
 * glyph size, fill and colours as the other tools. A history
 * control is unavailable through `aria-disabled` and not `disabled`, so it
 * keeps the focus, and its muted colour is written here and not read from a
 * `group-disabled` state that never applies to it.
 */
export function historyButtonClassName(): string {
  return buttonClassName({
    variant: 'ghost',
    size: 'compact',
    iconOnly: true,
    compact: true,
    className: 'shrink-0 aria-disabled:cursor-not-allowed',
  });
}

/** The visible surface of a history control, as a small compact tool. */
export function historyButtonVisualClassName(disabled: boolean): string {
  return [
    `inline-flex items-center justify-center rounded-md ${transitionSurface}`,
    'group-focus-visible:focus-outline',
    disabled
      ? 'bg-transparent text-muted'
      : 'bg-transparent text-strong group-hover:bg-hover',
    'h-7 w-7',
  ].join(' ');
}

/** A history shortcut uses words that also work in a screen reader. */
export function historyButtonName(
  action: 'undo' | 'redo',
  apple: boolean,
): {
  readonly label: string;
  readonly tooltip: string;
} {
  const label = action === 'undo' ? 'Undo' : 'Redo';
  return {
    label,
    tooltip: `${label} (${apple ? 'Cmd' : 'Ctrl'}+${action === 'redo' ? 'Shift+' : ''}Z)`,
  };
}

/** The parts of an offline choice. The full row is the control. */
export function switchClassNames(checked: boolean): {
  readonly row: string;
  readonly compact: string;
  readonly track: string;
  readonly thumb: string;
} {
  return {
    row: rowClassName({
      flush: true,
      className: 'w-full text-left py-3 px-0 coarse:px-4',
    }),
    compact: `inline-flex h-compact-control w-11 items-center rounded-md bg-transparent p-0 coarse:h-touch-target disabled:cursor-not-allowed ${focusOutlineInset}`,
    track: `inline-flex h-5 w-8 shrink-0 items-center rounded-full border border-edge p-0.5 ${transitionSurface} ${checked ? 'bg-accent-fill' : 'bg-hover'}`,
    thumb: `size-3 rounded-full forced-colors:border-2 forced-colors:border-current ${transitionState} ${checked ? 'translate-x-3.5 bg-on-accent' : 'bg-muted'}`,
  };
}

/** Name the missing field and keep initial abbreviations intact. */
export function requiredFieldMessage(label: string): string {
  return `Enter the ${label.replace(/^[A-Z](?![A-Z])/, (initial) => initial.toLowerCase())}.`;
}

/** The label above a field, and the label beside a checkbox. */
export const fieldLabelClassName = 'block text-label text-strong';

export const rowActionVisibility =
  'fine:pointer-events-none fine:opacity-0 fine:group-hover:pointer-events-auto fine:group-hover:opacity-100 fine:group-hover/item:pointer-events-auto fine:group-hover/item:opacity-100 fine:group-focus-within:pointer-events-auto fine:group-focus-within:opacity-100 fine:group-focus-within/item:pointer-events-auto fine:group-focus-within/item:opacity-100 fine:aria-expanded:pointer-events-auto fine:aria-expanded:opacity-100';
