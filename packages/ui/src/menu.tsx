import { rowActionVisibility } from './icon-button.tsx';
import {
  Stack,
  Inline,
  Inset,
  Divider,
  FieldValue,
  IconSlot,
} from './primitives.tsx';
import { listRowClasses } from './layout.tsx';
import { Button } from './controls.tsx';
import { Dialog, DialogBody, DialogFooter } from './dialog.tsx';
import { usePhonePicker } from './picker.tsx';
import { Region, fixedRegionClasses } from './scroll-region.tsx';
/**
 * A menu button with full keyboard support.
 *
 * The trigger owns `aria-haspopup` and `aria-expanded`. The open menu takes
 * focus, moves it with the arrow keys, Home, and End, activates an item with
 * Enter or Space, and closes on Escape, on a pointer press outside, and
 * after an item runs. Focus always returns to the trigger.
 *
 * Every class the menu renders comes from `./control-classes.ts`: the trigger
 * is a ghost button and each row is `rowClassName` (decision 0065). A
 * `compact` trigger keeps its touch target and draws a smaller surface inside
 * it, exactly as a compact `Button` does, so a menu in a row of actions or in
 * the frame header stays as quiet as every other control. The
 * surface is a raised plane: the card fill, the subtle edge and the overlay
 * step (decisions 0052 and 0063). `hint` is the quiet value on the right of a
 * row, such as the theme that is in force; a keyboard hint is a key cap from
 * `kbdClassName` and the screen that owns the keys draws it. A row can name a
 * `group`, and the subtle hairline of the raised surface separates one group
 * from the next, as it separates the pinned rows; `./menu-groups.ts` decides
 * where it goes.
 *
 * The list is put at the end of the document and placed on the screen, not
 * laid out beside the trigger. A trigger can stand in a box that scrolls, and
 * a box that scrolls on one axis clips on both, so a list laid out inside it
 * loses every row that reaches past its edge. The row actions of the folder
 * tree are the case that proves it: a row near the foot of the tree showed
 * one of its five actions, and a row deep in a narrow sidebar lost its left
 * edge. `./overlay-position.ts` decides the place and this file is the one
 * that writes it. See
 * [decision 0058](../../../docs/decisions/0058-an-overlay-is-placed-on-the-screen.md).
 */
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import {
  buttonClassName,
  buttonIconClassName,
  compactButtonVisualClassName,
  menuSurfaceClassName,
  rowClassName,
} from './control-classes.ts';
import { CheckIcon, ChevronLeftIcon, ChevronRightIcon } from './icons.tsx';
import { startsGroup } from './menu-groups.ts';
import {
  overlayMargin,
  placeOverlay,
  readOverlayAnchor,
  readOverlayColumn,
} from './overlay-position.ts';
import { followVisibleArea, readVisibleArea } from './visible-area.ts';

/** One row of a menu. */
export type MenuItem = {
  /** A value that is unique inside one menu. */
  readonly id: string;
  readonly label: string;
  readonly detail?: string | undefined;
  /** A short value shown on the right, such as the current theme. */
  readonly hint?: ReactNode | undefined;
  readonly icon?: ReactNode | undefined;
  readonly disabled?: boolean | undefined;
  /** Draws the row with the danger token. */
  readonly danger?: boolean | undefined;
  /**
   * Marks the row as the one in force, for a menu that chooses between
   * alternatives rather than running actions.
   *
   * A menu that sets this on any row states the choice to assistive software:
   * the marked row carries `menuitemradio` and `aria-checked`, so a person
   * hears which one is open before they move off it.
   */
  readonly selected?: boolean | undefined;
  /**
   * The set this row belongs to. Rows of one group sit together, and a
   * hairline separates one group from the next.
   */
  readonly group?: string | undefined;
  readonly onSelect?: () => void;
  readonly submenu?: readonly MenuItem[];
  /** Load an action when a pointer or keyboard shows intent. */
  readonly onIntent?: () => void;
};

/**
 * The one hairline inside a menu: between two groups of rows, and above the
 * pinned rows. It is the subtle edge of a raised surface (decision 0063).
 */

/** Where the menu opens relative to its trigger. */
export type MenuAlign = 'start' | 'end';

/** One row of an open menu, in either region. */
function MenuRow({
  item,
  onRun,
  leadingSlot,
  showFocus = true,
  tabIndex = -1,
}: {
  readonly item: MenuItem;
  readonly showFocus?: boolean;
  readonly leadingSlot?: boolean;
  readonly tabIndex?: number;
  readonly onRun: (item: MenuItem) => void;
}): ReactNode {
  const choice = item.selected !== undefined;
  return (
    <button
      type="button"
      role={choice ? 'menuitemradio' : 'menuitem'}
      aria-checked={item.selected}
      aria-haspopup={item.submenu ? 'menu' : undefined}
      aria-label={item.detail === undefined ? undefined : item.label}
      aria-description={item.detail}
      tabIndex={tabIndex}
      data-menu-row={item.id}
      data-menu-input={showFocus ? 'keyboard' : 'pointer'}
      className={rowClassName({
        danger: item.danger,
        density: 'menu',
        className: `w-full text-left ${showFocus ? '' : 'focus-visible:outline-none'}`,
      })}
      disabled={item.disabled}
      onPointerEnter={item.onIntent}
      onFocus={item.onIntent}
      onClick={() => onRun(item)}
    >
      {item.icon === undefined && !leadingSlot ? null : (
        <span
          className={`inline-flex shrink-0 items-center justify-center ${leadingSlot ? 'w-5' : ''}`}
          aria-hidden="true"
        >
          {item.icon}
        </span>
      )}
      <span data-menu-label="" className="min-w-0 flex-1">
        <span
          className={item.submenu ? 'block wrap-anywhere' : 'block truncate'}
        >
          {item.label}
        </span>
        {item.detail === undefined ? null : (
          <span className="block text-secondary text-muted">{item.detail}</span>
        )}
      </span>
      {item.hint === undefined ? null : (
        <span className="shrink-0 text-secondary text-muted">{item.hint}</span>
      )}
      {choice || item.submenu ? (
        <span
          data-menu-check
          className="inline-flex size-4 shrink-0"
          aria-hidden="true"
        >
          {item.submenu ? (
            <ChevronRightIcon />
          ) : item.selected ? (
            <CheckIcon />
          ) : null}
        </span>
      ) : null}
    </button>
  );
}

export function ChoiceRow({
  item,
}: {
  readonly item: MenuItem & { readonly selected: boolean };
}): ReactNode {
  return (
    <MenuRow
      item={item}
      leadingSlot={item.icon !== undefined}
      tabIndex={0}
      onRun={(choice) => choice.onSelect?.()}
    />
  );
}

export function MenuInformation({
  children,
  className,
}: {
  readonly children: ReactNode;
  readonly className?: string;
}): ReactNode {
  return (
    <Stack gap={1} className={className} role="presentation">
      <Divider />
      <Inline gap={2} padX={{ fine: 2, coarse: 3 }} padY={1}>
        <span aria-hidden="true">
          <IconSlot />
        </span>
        {children}
      </Inline>
    </Stack>
  );
}

/** A place on the screen that a menu opens beside. */
export type MenuAnchor = {
  readonly column?: Pick<DOMRect, 'left' | 'right'>;
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
};

/**
 * The open list of a menu: its rows, its keys, its place and its close.
 *
 * `Menu` renders it under its trigger and `AnchoredMenu` renders it at a place
 * that a caller names, so both menus share one behaviour for the keys, the
 * placement and a press outside.
 */
function MenuList({
  id,
  label,
  items: rootItems,
  header,
  pinned: rootPinned,
  information,
  fitTouchViewport,
  anchor,
  align,
  matchWidth,
  initialIndex,
  keyboard = false,
  onClose,
  isInside,
}: {
  readonly id: string;
  readonly label: string;

  readonly header?: ReactNode;
  readonly items: readonly MenuItem[];
  readonly pinned: readonly MenuItem[];
  readonly information?: ReactNode;
  readonly fitTouchViewport?: boolean | undefined;
  /** Reads the place the list opens beside, at the time it is placed. */
  readonly anchor: () => MenuAnchor | null;
  readonly align: MenuAlign;
  readonly matchWidth: boolean;
  readonly initialIndex: number;
  readonly keyboard?: boolean;
  /** Closes the list. `restoreFocus` is true after a key or a chosen row. */
  readonly onClose: (restoreFocus: boolean) => void;
  /** A press here does not count as a press outside, such as the trigger. */
  readonly isInside?: ((target: Node) => boolean) | undefined;
}): ReactNode {
  const [[path, focusIndex], setNavigation] = useState<
    readonly [path: readonly string[], focusIndex: number]
  >([[], initialIndex]);
  let level: readonly MenuItem[] = [...rootItems, ...rootPinned];
  let parentRows = level;
  let submenu: MenuItem | undefined;
  for (const id of path) {
    const item = level.find((row) => row.id === id);
    if (item?.submenu === undefined) {
      setNavigation([[], 0]);
      break;
    }
    submenu = item;
    parentRows = level;
    level = item.submenu;
  }

  const items = submenu?.submenu ?? rootItems;
  const back = (): void => {
    const index = parentRows
      .filter((row) => !row.disabled)
      .findIndex((row) => row === submenu);
    setNavigation([path.slice(0, -1), Math.max(0, index)]);
  };
  const pinned: readonly MenuItem[] = submenu
    ? [
        {
          id: 'menu-back',
          label: 'Back',
          icon: <ChevronLeftIcon />,
        },
      ]
    : rootPinned;
  const [showFocus, setShowFocus] = useState(keyboard);
  const listRef = useRef<HTMLDivElement | null>(null);
  const bottomEdge = useRef<HTMLDivElement | null>(null);
  const safeArea = useRef<HTMLSpanElement | null>(null);
  const focusedRow = useRef<string | undefined>(undefined);
  const previous = useRef<readonly [readonly string[], string[]] | null>(null);

  // The arrow keys run over both regions in the order they are on the screen,
  // so a pinned row is reached by pressing End and never disappears from the
  // keyboard order when the scrolling list grows.
  const rows = [...items, ...pinned];

  useEffect(() => {
    const onPointerDown = (event: MouseEvent): void => {
      const target = event.target;
      if (!(target instanceof Node)) return;
      if (isInside?.(target) === true) return;
      if (listRef.current?.contains(target) === true) return;
      onClose(false);
    };
    // Capture Escape before the containing drawer handles it, even during
    // the frame before focus reaches the menu.
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      if (submenu) back();
      else onClose(true);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [onClose, isInside, submenu, back]);

  /**
   * Writes the place of the open list.
   *
   * The height bound of the last placement is cleared first, so the list
   * reports the height it wants and not the height it was given. Nothing else
   * about the list is written here: its colour, its edge, its radius, its
   * padding and its depth all stay in the named scales.
   */
  const place = useCallback((): void => {
    const list = listRef.current;
    const spot = anchor();
    if (list === null || spot === null) return;
    list.style.maxHeight = '';
    const screen = readVisibleArea();
    const width =
      Math.min(screen.right - overlayMargin, spot.column?.right ?? Infinity) -
      Math.max(screen.left + overlayMargin, spot.column?.left ?? -Infinity);
    list.style.maxWidth = `${String(width)}px`;
    list.style.minWidth = '';
    if (matchWidth) list.style.width = `${String(spot.width)}px`;
    if (width < 224) list.style.minWidth = '0';
    const size = list.getBoundingClientRect();
    const fit =
      fitTouchViewport === true &&
      window.matchMedia('(pointer: coarse)').matches;
    const placed = placeOverlay({
      anchor: spot,
      overlay: { width: size.width, height: size.height },
      screen,
      ...(spot.column && { column: spot.column }),
      align,
      ...(fit
        ? {
            heightLimit: Infinity,
            bottomInset: safeArea.current?.offsetHeight ?? 0,
          }
        : {}),
    });
    list.style.top = `${String(placed.top)}px`;
    list.style.left = `${String(placed.left)}px`;
    list.style.maxHeight = `${String(placed.maxHeight)}px`;
  }, [align, matchWidth, anchor, fitTouchViewport]);

  useLayoutEffect(() => {
    place();
    const followAnchor = (event: Event): void => {
      if (
        !(event.target instanceof Node) ||
        !listRef.current?.contains(event.target)
      )
        place();
    };
    // The keyboard of a phone moves the visible area and not the window.
    const stopFollowing = followVisibleArea(place);
    // The capture phase, because the trigger can sit in a box that scrolls,
    // such as the folder tree, and a scroll there does not reach the window.
    window.addEventListener('scroll', followAnchor, true);
    return () => {
      stopFollowing();
      window.removeEventListener('scroll', followAnchor, true);
    };
  }, [place, submenu]);

  useLayoutEffect(() => {
    const prior = previous.current;
    previous.current = [path, (submenu ? items : rows).map((row) => row.id)];
    const list = listRef.current;
    if (!list) return;
    if (prior?.[0] !== path) {
      focusedRow.current = undefined;
      menuButtons(list).at(focusIndex)?.focus();
      return;
    }

    const id = focusedRow.current;
    if (id === undefined || document.activeElement !== document.body) return;
    const buttons = menuButtons(list);
    const index = prior[1].indexOf(id);
    const candidates = [
      id,
      ...prior[1].slice(index + 1),
      ...prior[1].slice(0, index).reverse(),
    ];
    for (const candidate of candidates) {
      const target = buttons.find(
        (button) => button.dataset.menuRow === candidate,
      );
      if (target) {
        target.focus();
        return;
      }
    }
    buttons[0]?.focus();
  });

  // A menu states a selection only when a row claims one, so every menu that
  // runs actions keeps the plain `menuitem` role it had.
  const leadingSlot = rows.some((item) => item.icon !== undefined);

  const run = (item: MenuItem): void => {
    if (item.submenu) {
      // The new rows can land under a stationary pointer.
      setShowFocus(true);
      setNavigation([[...path, item.id], 0]);
      return;
    }
    onClose(true);
    item.onSelect?.();
  };

  return createPortal(
    <Stack
      gap={1}
      ref={listRef}
      id={id}
      className={`fixed z-50 ${menuSurfaceClassName()} ${matchWidth ? '' : 'min-w-56'}`}
      role="menu"
      data-overlay-align={align}
      data-menu-fit-viewport={fitTouchViewport ? '' : undefined}
      onPointerMove={() => setShowFocus(false)}
      onPointerDown={() => setShowFocus(false)}
      onFocus={(event) => {
        focusedRow.current = event.target.dataset.menuRow;
      }}
      aria-label={submenu?.label ?? label}
      onKeyDown={(event): void => {
        setShowFocus(true);
        const { key } = event;
        if (key === 'Tab') {
          event.preventDefault();
          onClose(true);
          return;
        }
        const enabled = menuButtons(event.currentTarget);
        let index = 0;
        if (key === 'ArrowDown' || key === 'ArrowUp') {
          if (enabled.length === 0) return;
          const current = enabled.findIndex((row) => row === event.target);
          const next =
            key === 'ArrowDown' ? current + 1 : Math.max(current, 0) - 1;
          index = (next + enabled.length) % enabled.length;
        } else if (key === 'End') {
          index = enabled.length - 1;
        } else if (key !== 'Home') return;
        event.preventDefault();
        enabled[index]?.focus();
      }}
    >
      {header === undefined && submenu === undefined ? null : (
        <Inset
          pad={2}
          role="presentation"
          className="border-b border-edge-subtle wrap-anywhere"
        >
          {submenu?.label ?? header}
        </Inset>
      )}
      {fitTouchViewport ? (
        <span
          ref={safeArea}
          data-menu-safe-area=""
          aria-hidden="true"
          className="pointer-events-none invisible absolute h-0 coarse:h-safe"
        />
      ) : null}
      <div className="min-h-0 flex flex-1 flex-col">
        <Region
          below={bottomEdge}
          data-menu-scroll=""
          className="overflow-x-hidden"
        >
          {items.map((item, index) => (
            <Fragment key={item.id}>
              {startsGroup(items, index) ? (
                <Inset padY={1}>
                  <Divider />
                </Inset>
              ) : null}
              <MenuRow
                item={item}
                leadingSlot={leadingSlot}
                onRun={run}
                showFocus={showFocus}
              />
            </Fragment>
          ))}
        </Region>
        <div
          ref={bottomEdge}
          data-scroll-edge="below"
          className={fixedRegionClasses('top')}
          aria-hidden="true"
        />
      </div>
      {pinned.length === 0 ? null : (
        <Stack gap={1} className="shrink-0">
          <Divider />
          {pinned.map((item) => (
            <MenuRow
              key={item.id}
              item={item}
              leadingSlot={leadingSlot}
              onRun={submenu === undefined ? run : back}
              showFocus={showFocus}
            />
          ))}
        </Stack>
      )}
      {information}
    </Stack>,
    document.body,
  );
}

function menuButtons(list: HTMLElement): HTMLButtonElement[] {
  return [
    ...list.querySelectorAll<HTMLButtonElement>(
      '[data-menu-row]:not([disabled])',
    ),
  ];
}

/** The id of the list of one menu, from its name. */
function menuIdOf(label: string): string {
  return `${label.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-')}-menu`;
}

/** A button that opens one menu of actions. */
export function Menu({
  label,
  icon,
  items,
  header,
  pinned = [],
  information,
  fitTouchViewport,
  matchTrigger = false,
  trigger = 'default',
  align = trigger === 'property' ? 'start' : 'end',
  triggerClassName,
  compact = false,
  children,
  sheetTitle = label,
}: {
  readonly sheetTitle?: string;
  /** The accessible name of the trigger. */
  readonly label: string;
  readonly icon?: ReactNode | undefined;
  readonly header?: ReactNode;
  readonly information?: ReactNode;
  readonly fitTouchViewport?: boolean;
  readonly items: readonly MenuItem[];
  /**
   * Rows that stay in view while `items` scrolls.
   *
   * A list that can grow without bound, such as the workspaces of an account,
   * takes its create action here, so the action does not walk off the bottom
   * of the menu as the list fills. A pinned row is last in the keyboard order,
   * because it is last on the screen.
   */
  readonly pinned?: readonly MenuItem[] | undefined;
  /**
   * Opens the menu at the width of its trigger.
   *
   * A trigger that fills its column, such as the workspace switcher, reads as
   * one control with the list it opens. A menu narrower than its own trigger
   * lines up with neither edge and looks like a mistake.
   */
  readonly matchTrigger?: boolean | undefined;
  readonly align?: MenuAlign | undefined;
  readonly trigger?:
    | 'row'
    | 'row-action'
    | 'toolbar'
    | 'avatar'
    | 'value'
    | 'field'
    | 'property'
    | 'content-edge'
    | 'default';
  readonly triggerClassName?: string | undefined;
  /**
   * Keeps the touch target of the trigger and draws a smaller surface inside
   * it, the way a compact `Button` does.
   *
   * A compact trigger is a quiet icon-only control, so the surface reads the
   * ghost recipe at the small size. The trigger stays as easy to hit under
   * touch, and the mark a person sees is the one the rest of the product
   * draws.
   */
  readonly compact?: boolean | undefined;
  /** Visible trigger text. Omit it for an icon-only trigger. */
  readonly children?: ReactNode | undefined;
}): ReactNode {
  const [opening, setOpening] = useState<
    readonly [index: number, keyboard: boolean] | null
  >(null);
  const open = opening !== null;
  const sheet =
    usePhonePicker() && items.some((item) => item.selected !== undefined);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const contentEdge = trigger === 'content-edge';
  const textEdge = contentEdge && children !== undefined;
  const positioned = contentEdge || trigger === 'avatar';

  const close = useCallback((restoreFocus: boolean): void => {
    setOpening(null);
    if (restoreFocus) triggerRef.current?.focus();
  }, []);
  const anchor = useCallback((): MenuAnchor | null => {
    const trigger = triggerRef.current;
    if (!trigger) return null;
    const column = readOverlayColumn(trigger);
    return { ...readOverlayAnchor(trigger), ...(column && { column }) };
  }, []);
  // The list is not a child of the trigger in the document, so a press on the
  // trigger has to be read as inside, or the press would close and reopen it.
  const isInside = useCallback(
    (target: Node): boolean => rootRef.current?.contains(target) === true,
    [],
  );

  const menuId = menuIdOf(label);

  const size =
    trigger === 'property'
      ? 'property'
      : trigger === 'field'
        ? 'field'
        : compact
          ? 'compact'
          : 'default';
  const iconSize =
    trigger === 'toolbar'
      ? 'toolbar'
      : trigger === 'row-action'
        ? 'row'
        : 'header';
  const triggerClasses =
    trigger === 'row'
      ? listRowClasses('tree')
      : buttonClassName({
          variant: 'ghost',
          size,
          iconOnly: children === undefined,
          iconSize,
          compact,
          endAligned: trigger === 'value',
        });

  const triggerContent =
    trigger === 'field' ? (
      <FieldValue icon={icon}>{children}</FieldValue>
    ) : (
      <>
        {icon === undefined ? null : (
          <span
            className={buttonIconClassName(size, iconSize)}
            aria-hidden="true"
          >
            {icon}
          </span>
        )}
        {children === undefined ? null : (
          // A flex box and not a plain span, because a trigger that shows text
          // often shows more than text: an icon, a label that has to take the
          // free width, and a chevron at the far edge. A plain span made those
          // three one inline box, so the parts could not be laid out at all.
          <span className="flex min-w-0 flex-1 items-center gap-2">
            {children}
          </span>
        )}
      </>
    );

  return (
    <div
      className={`relative flex items-center ${trigger === 'avatar' ? 'coarse:max-md:-me-2' : ''}`}
      ref={rootRef}
    >
      <span
        className={
          trigger === 'avatar'
            ? 'relative inline-flex h-6 w-6 shrink-0 items-center justify-center coarse:max-md:w-11'
            : contentEdge
              ? `relative inline-flex shrink-0 ${children === undefined ? 'size-4' : ''}`
              : 'contents'
        }
      >
        {textEdge ? (
          <span aria-hidden="true" className="invisible inline-flex text-label">
            {triggerContent}
          </span>
        ) : null}
        <button
          ref={triggerRef}
          data-button-role={
            trigger === 'field' || trigger === 'property' ? trigger : undefined
          }
          type="button"
          className={`${triggerClasses} ${positioned ? `absolute top-1/2 -translate-y-1/2 ${textEdge ? '-end-5' : 'left-1/2 -translate-x-1/2'}` : ''} ${trigger === 'row-action' ? rowActionVisibility : ''} ${triggerClassName ?? ''}`}

          aria-haspopup={sheet ? 'dialog' : 'menu'}
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          // `label` names the trigger whether or not it also shows text, because
          // visible text says what the menu is about and not what the control
          // does. A trigger reading `Personal` is a workspace name; its name has
          // to say that it opens the workspace menu. The visible text stays
          // inside the name, so speech input still reaches it.
          aria-label={label}
          // A trigger with visible text needs no tooltip. An icon-only one does,
          // because nothing else on the screen states its purpose.
          title={children === undefined ? label : undefined}
          onClick={(event) => {
            setOpening(open ? null : [0, event.detail === 0]);
          }}
          onKeyDown={(event): void => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault();
              setOpening([event.key === 'ArrowDown' ? 0 : -1, true]);
            }
          }}
        >
          {compact ? (
            <span
              className={compactButtonVisualClassName({
                variant: 'ghost',
                size: 'compact',
                iconOnly: children === undefined,
                endAligned: trigger === 'value',
              })}
            >
              {triggerContent}
            </span>
          ) : (
            triggerContent
          )}
        </button>
      </span>
      {opening === null ? null : sheet ? (
        <MenuSheet
          id={menuId}
          label={sheetTitle}
          items={items}
          pinned={pinned}
          header={header}
          onClose={close}
        />
      ) : (
        <MenuList
          id={menuId}
          label={label}
          header={header}
          items={items}
          pinned={pinned}
          information={information}
          fitTouchViewport={fitTouchViewport}
          anchor={anchor}
          align={align}
          matchWidth={matchTrigger}
          initialIndex={opening[0]}
          keyboard={opening[1]}
          onClose={close}
          isInside={isInside}
        />
      )}
    </div>
  );
}

function MenuSheet({
  id,
  label,
  items,
  pinned,
  header,
  onClose,
}: {
  readonly id: string;
  readonly label: string;
  readonly items: readonly MenuItem[];
  readonly pinned: readonly MenuItem[];
  readonly header?: ReactNode;
  readonly onClose: (restoreFocus: boolean) => void;
}): ReactNode {
  const [path, setPath] = useState<readonly MenuItem[]>([]);
  const submenu = path.at(-1);
  const choices = submenu?.submenu ?? items;
  const leadingSlot = [...choices, ...pinned].some(
    (item) => item.icon !== undefined,
  );
  const back = () => setPath(path.slice(0, -1));
  const run = (item: MenuItem) => {
    if (item.submenu) {
      setPath([...path, item]);
      return;
    }
    onClose(true);
    item.onSelect?.();
  };
  return (
    <Dialog
      open
      narrowSheet
      title={submenu?.label ?? label}
      titleId={id + '-title'}
      panelId={id}
      onClose={() => onClose(true)}
    >
      <DialogBody>
        {submenu === undefined ? header : null}
        <Stack
          role="menu"
          aria-label={submenu?.label ?? label}
          gap={0}
          onKeyDown={(event) => {
            const buttons = menuButtons(event.currentTarget);
            const index = buttons.findIndex(
              (button) => button === event.target,
            );
            const delta =
              event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
            const next =
              event.key === 'Home'
                ? 0
                : event.key === 'End'
                  ? buttons.length - 1
                  : delta
                    ? (index + delta + buttons.length) % buttons.length
                    : -1;
            if (next < 0) return;
            event.preventDefault();
            buttons[next]?.focus();
          }}
        >
          {choices.map((item, index) => (
            <Fragment key={item.id}>
              {startsGroup(choices, index) ? (
                <Inset padY={1}>
                  <Divider />
                </Inset>
              ) : null}
              <MenuRow
                item={item}
                leadingSlot={leadingSlot}
                tabIndex={0}
                onRun={run}
              />
            </Fragment>
          ))}
        </Stack>
      </DialogBody>
      {submenu ? (
        <DialogFooter>
          <Button variant="secondary" onClick={back}>
            Back
          </Button>
        </DialogFooter>
      ) : pinned.length > 0 ? (
        <DialogFooter>
          <Stack gap={0} role="menu" aria-label={label + ' actions'}>
            {pinned.map((item) => (
              <MenuRow
                key={item.id}
                item={item}
                leadingSlot={leadingSlot}
                tabIndex={0}
                onRun={run}
              />
            ))}
          </Stack>
        </DialogFooter>
      ) : null}
    </Dialog>
  );
}

/**
 * A menu that opens at a place a caller names, with no trigger of its own.
 *
 * A control that the editor draws, such as the handle of a table row, is no
 * React element, so it cannot own a `Menu`, and a right click or Shift + F10
 * on a row of the tree opens a menu where the pointer or the row is. Each
 * names its place on the screen,
 * and this menu opens there with the rows, the keys and the placement of every
 * other menu. `onClose` runs when the list closes; `restoreFocus` is true when
 * a key or a chosen row closed it, and the caller gives the focus back.
 */
export function AnchoredMenu({
  label,
  items,
  header,
  pinned = [],
  anchor,
  align = 'start',
  keyboard = false,
  onClose,
}: {
  readonly label: string;

  readonly header?: ReactNode;
  readonly items: readonly MenuItem[];
  /**
   * Rows under the separator, as `Menu` takes them. The context menu of a
   * tree row pins Move to Trash there (record 0164).
   */
  readonly pinned?: readonly MenuItem[] | undefined;
  readonly anchor: MenuAnchor;
  readonly keyboard?: boolean;
  readonly align?: MenuAlign | undefined;
  readonly onClose: (restoreFocus: boolean) => void;
}): ReactNode {
  const place = useCallback((): MenuAnchor => anchor, [anchor]);
  const sheet =
    usePhonePicker() && items.some((item) => item.selected !== undefined);
  return sheet ? (
    <MenuSheet
      id={menuIdOf(label)}
      label={label}
      items={items}
      pinned={pinned}
      header={header}
      onClose={onClose}
    />
  ) : (
    <MenuList
      id={menuIdOf(label)}
      label={label}
      header={header}
      items={items}
      pinned={pinned}
      anchor={place}
      align={align}
      matchWidth={false}
      initialIndex={0}
      keyboard={keyboard}
      onClose={onClose}
    />
  );
}
