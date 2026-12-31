import {
  DialogInsetContext,
  SectionFormContext,
  DialogFrameContext,
  PhoneSheetContext,
  DialogHeaderActionsContext,
  FixedDialogContext,
} from './dialog-layout-context.ts';
import { useCloseOnBack } from './close-on-back.ts';
import { isComposingKey } from './composition.ts';
import { Inline } from './primitives.tsx';
/**
 * The one modal dialog of the application.
 *
 * The dialog owns every rule that a modal needs, so no screen repeats them:
 * a labelled title, Escape, a focus trap on Tab and Shift plus Tab, focus
 * restore to the element that opened it, or to the place that `returnFocus`
 * names when the act of the dialog can remove that element, and `inert` on
 * the page behind it
 * where the browser supports that property. The scrim uses the theme token,
 * so both palettes dim the page by the same amount.
 *
 * The panel is the largest radius of the named scale, the card fill, the
 * subtle edge and the modal elevation step. Its three parts separate by space
 * and not by a rule: three rules across one small panel is the look of a
 * generated form, and the title, the body and the footer already differ in
 * type and in alignment. A dialog never grows past the screen: the panel
 * scrolls between its title and its action row, which `dialog-classes.ts`
 * states and tests.
 */
import {
  Children,
  Fragment,
  cloneElement,
  isValidElement,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type ComponentProps,
} from 'react';
import {
  dialogPanelClassName,
  dialogRingRoom,
  dialogRootClassName,
  dialogHeaderClassName,
  dialogHeaderTitleClassName,
  dialogTitleClassName,
  type DialogAlign,
  type DialogWidth,
} from './dialog-classes.ts';
import { createPortal } from 'react-dom';
import { isTouchInput } from './input-focus.ts';
import { firstDialogFocus, giveFocusBack } from './dialog-focus.ts';
import { DialogClose, PhoneSheetHeader } from './phone-sheet.tsx';
import { CardRowsContext } from './card-rows-context.ts';
import { IconButton } from './icon-button.tsx';
import { ChevronLeftIcon } from './icons.tsx';
import { lockPageScroll } from './page-scroll-lock.ts';
import { useDialogFrame } from './use-dialog-frame.ts';
import { phoneSheetQuery, useDialogPlace } from './use-dialog-place.ts';
import { Button } from './controls.tsx';
import { Region } from './scroll-region.tsx';
import { useSettingsSurface } from './settings-surface.ts';
import { transitionRaise } from './motion.ts';

export type { DialogWidth } from './dialog-classes.ts';

const focusableSelector =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
const toastLayerSelector = '[data-toast-layer]';

/** Whether an element is on the screen, where the browser can tell. */
function shown(element: HTMLElement): boolean {
  const check: unknown = Reflect.get(element, 'checkVisibility');
  return typeof check !== 'function' || element.checkVisibility();
}

/**
 * The controls of a panel that take the focus. A control that a responsive
 * class hides takes none. A browser with no visibility check keeps every
 * control.
 */
function focusablesOf(panel: HTMLElement): HTMLElement[] {
  return Array.from(
    panel.querySelectorAll<HTMLElement>(focusableSelector),
  ).filter(shown);
}

/**
 * Whether Tab leaves the panel from here. A message below the last button can
 * hold the focus, and it is no control.
 */
function endsAt(
  last: HTMLElement | undefined,
  active: Element | null,
): boolean {
  if (last === undefined || active === null) return false;
  return (
    active === last ||
    (last.compareDocumentPosition(active) &
      Node.DOCUMENT_POSITION_FOLLOWING) !==
      0
  );
}

/** Marks the page behind the dialog inert where the browser supports it. */
function makeDialogBackgroundInert(root: Element | null): () => void {
  const changed: HTMLElement[] = [];
  for (
    let branch = root;
    branch && branch !== document.body;
    branch = branch.parentElement
  ) {
    for (const sibling of Array.from(branch.parentElement?.children ?? [])) {
      if (
        sibling === branch ||
        !(sibling instanceof HTMLElement) ||
        sibling.matches(toastLayerSelector) ||
        !('inert' in sibling) ||
        sibling.inert
      )
        continue;
      sibling.inert = true;
      changed.push(sibling);
    }
  }
  return () => {
    for (const element of changed) element.inert = false;
  };
}

/**
 * A modal dialog.
 *
 * `open` controls visibility. `onClose` runs for Escape, for the close
 * control, and for a pointer press on the scrim. The panel receives focus
 * when it opens unless a child already claimed it. When it closes, the focus
 * goes back to the element that opened it, or `returnFocus` gives it back
 * instead: a row that the act of the dialog moves away is no place to return
 * to.
 */
export function Dialog({
  open,
  onClose,
  onBack,
  title,
  titleId,
  panelId,
  hideTitle = false,
  customTitle = false,
  width = 'medium',
  align = 'center',
  children,
  describedBy,
  returnFocus,
  actions,
  headerActions = false,
  fillSheet = false,
  narrowSheet = false,
  titleDivider = true,
}: {
  readonly fillSheet?: boolean;
  readonly narrowSheet?: boolean;
  readonly titleDivider?: boolean;
  readonly anchor?: HTMLElement | null;
  /** Controls at the end of the title row, such as a link to settings. */
  readonly actions?: ReactNode;
  /** Allows a child picker to place a control beside the title. */
  readonly headerActions?: boolean | undefined;
  readonly open: boolean;
  readonly onClose: () => void;
  readonly onBack?: (() => void) | undefined;
  readonly title: string;
  readonly titleId: string;
  readonly panelId?: string;
  /** Keeps the title for assistive technology only. */
  readonly hideTitle?: boolean | undefined;
  /** A heading in children supplies the title via titleId. */
  readonly customTitle?: boolean;
  readonly width?: DialogWidth | undefined;
  readonly align?: DialogAlign | undefined;
  readonly children: ReactNode;
  readonly describedBy?: string | undefined;
  /** Gives the focus back on close, in place of the element that opened it. */
  readonly returnFocus?: (() => void) | undefined;
}): ReactNode {
  const settings = useSettingsSurface();
  const sheetQuery = narrowSheet ? '(max-width: 1023px)' : phoneSheetQuery;
  const [phone, setPhone] = useState(
    () =>
      typeof window !== 'undefined' && window.matchMedia(sheetQuery).matches,
  );
  useEffect(() => {
    const media = window.matchMedia(sheetQuery);
    const change = (): void => setPhone(media.matches);
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, [sheetQuery]);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [headerTarget, setHeaderTarget] = useState<HTMLDivElement | null>(null);
  const frame = useDialogFrame(open);
  // The latest close handler, which the effect below reads when a key or a
  // pointer asks for it. A screen passes a new function on every render, and
  // the effect must not run again for that: it moves focus when it starts and
  // when it ends, so a repeat would take the caret out of the field a person
  // is typing in.
  const closeRef = useCloseOnBack(open, onClose);
  const returnRef = useRef(returnFocus);
  useEffect(() => {
    returnRef.current = returnFocus;
  }, [returnFocus]);

  // Settings is a page with many fields, and none of them comes first.
  const form = width !== 'settings';
  useLayoutEffect(() => {
    if (!open) return;
    const takeFocus = (): void => {
      const panel = panelRef.current;
      if (panel === null || panel.contains(document.activeElement)) return;
      const targets = focusablesOf(panel);
      (
        (form ? firstDialogFocus(targets, isTouchInput()) : targets[0]) ?? panel
      ).focus();
    };
    // Now, so that the next key does not go to the page behind. And again after
    // the menu that opened this dialog gave the focus back to its button.
    takeFocus();
    const frame = window.requestAnimationFrame(takeFocus);
    return () => window.cancelAnimationFrame(frame);
  }, [open, form]);

  const { opener } = frame;
  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    const root = panel?.closest('[data-notes-dialog-root]') ?? null;
    const releaseInert = makeDialogBackgroundInert(root);
    const unlockScroll = lockPageScroll();
    const focusables = (): HTMLElement[] =>
      panel === null ? [] : focusablesOf(panel);
    const onKeyDown = (event: KeyboardEvent): void => {
      const target = event.target instanceof Element ? event.target : null;
      const toast = target?.closest(toastLayerSelector) ?? null;
      // A dialog that this one opened, such as a confirmation inside
      // Settings, owns the keys while it is open.
      if (
        target !== null &&
        root !== null &&
        target.closest('[data-notes-dialog-root]') !== root
      ) {
        if (
          (event.key !== 'Tab' &&
            !(event.key === 'Escape' && target === document.body)) ||
          (toast === null && target !== document.body)
        )
          return;
        const foreground = Array.from(
          document.querySelectorAll('[data-notes-dialog-root]'),
        ).findLast((dialog) => dialog.closest('[inert]') === null);
        if (foreground !== root) return;
      }
      if (event.key === 'Escape') {
        // Escape during input method composition cancels the composition.
        // The input method keeps its default action, and no overlay behind
        // the dialog reads the key, so everything stays open. Safari can
        // report the confirming key with keyCode 229 and no isComposing.
        if (isComposingKey(event)) {
          event.stopImmediatePropagation();
          return;
        }
        // A popup inside the dialog, such as a folder tree under a field,
        // closes itself first, and the dialog stays open.
        if (
          event.target instanceof Element &&
          event.target.closest('[data-dialog-escape="local"]') !== null
        )
          return;
        event.preventDefault();
        event.stopImmediatePropagation();
        closeRef.current();
        return;
      }
      if (event.key !== 'Tab') return;
      const targets = focusables();
      if (panel === null) return;
      const toastTargets = Array.from(
        document.querySelectorAll<HTMLElement>(
          `:is(${toastLayerSelector}) :is(${focusableSelector})`,
        ),
      ).filter(shown);
      const first = targets[0];
      const last = targets.at(-1);
      const active = document.activeElement;
      if (toast !== null) {
        const index = toastTargets.findIndex((element) => element === active);
        event.preventDefault();
        (event.shiftKey
          ? (toastTargets[index - 1] ?? last ?? panel)
          : (toastTargets[index + 1] ?? first ?? panel)
        ).focus();
      } else if (!event.shiftKey && endsAt(last, active)) {
        event.preventDefault();
        (toastTargets[0] ?? first ?? panel).focus();
      } else if (event.shiftKey && active === first) {
        event.preventDefault();
        (toastTargets.at(-1) ?? last ?? panel).focus();
      } else if (first === undefined || target === document.body) {
        event.preventDefault();
        (
          (event.shiftKey
            ? (toastTargets.at(-1) ?? last)
            : (first ?? toastTargets[0])) ?? panel
        ).focus();
      }
    };
    // Capture phase: the open dialog owns Escape before any other window
    // handler, such as the drawer behind it, can act on the same press.
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      releaseInert();
      unlockScroll();
      giveFocusBack(opener, returnRef.current);
    };
  }, [open, opener, closeRef]);

  useDialogPlace({ open, phone, width, rootRef, panelRef, closeRef, frame });

  if (!open) return null;

  const screen = width === 'screen';
  const sheet = phone && !screen;
  const ownsInset = !sheet && width !== 'settings' && width !== 'command';
  const root = dialogRootClassName(width, align, phone);
  const panel = dialogPanelClassName(width, phone, fillSheet);
  const fadeIn = frame.follows || sheet ? '' : transitionRaise;

  const rendered = (
    <div
      ref={rootRef}
      className={`fixed inset-0 z-50 flex justify-center ${root} ${fadeIn}`}
      data-notes-dialog-root=""
      role="presentation"
      onMouseDown={(event): void => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      {sheet ? (
        <div
          data-sheet-scrim=""
          role="presentation"
          className="absolute inset-0 bg-scrim/40 opacity-0"
          onMouseDown={onClose}
        />
      ) : null}
      <div
        ref={panelRef}
        id={panelId ?? `${titleId}-panel`}
        className={`${panel} ${fadeIn}`}
        data-scroll-frame=""
        data-dialog-inset={ownsInset ? '' : undefined}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={describedBy}
        tabIndex={-1}
      >
        {sheet ? (
          <div
            data-sheet-drag=""
            className="flex h-6 shrink-0 touch-pan-x touch-pinch-zoom items-center justify-center"
            aria-hidden="true"
          >
            <span className="h-1 w-9 rounded-full bg-edge-line" />
          </div>
        ) : null}
        {customTitle ? null : phone && !hideTitle && !screen ? (
          <PhoneSheetHeader
            title={title}
            titleId={titleId}
            onClose={onClose}
            leading={
              onBack === undefined ? null : (
                <IconButton
                  label="Back"
                  glyph={<ChevronLeftIcon />}
                  onClick={onBack}
                />
              )
            }
            trailing={
              actions === undefined && !headerActions ? null : (
                <>
                  {actions}
                  {headerActions ? (
                    <div
                      ref={setHeaderTarget}
                      className="flex shrink-0 items-center"
                    />
                  ) : null}
                </>
              )
            }
          />
        ) : hideTitle || screen ? (
          <h2
            data-scroll-edge={titleDivider ? 'above' : undefined}
            data-edge-always={settings && titleDivider ? '' : undefined}
            className={`${dialogTitleClassName(hideTitle || screen)} ${settings && titleDivider ? 'ui-settings-dialog-heading' : ''}`}
            id={titleId}
          >
            {title}
          </h2>
        ) : (
          <div
            data-scroll-edge={titleDivider ? 'above' : undefined}
            data-edge-always={settings && titleDivider ? '' : undefined}
            className={`${dialogHeaderClassName()} ${settings && titleDivider ? 'ui-settings-dialog-heading' : ''}`}
          >
            <h2 className={dialogHeaderTitleClassName()} id={titleId}>
              {title}
            </h2>
            {actions}
            {headerActions ? (
              <div
                ref={setHeaderTarget}
                className="flex shrink-0 items-center empty:hidden"
              />
            ) : null}
            <DialogClose onClose={onClose} />
          </div>
        )}
        <DialogContent phone={sheet && width !== 'settings'}>
          <DialogInsetContext value={ownsInset}>
            <DialogFrameContext value={null}>
              <SectionFormContext value={false}>
                <DialogHeaderActionsContext value={headerTarget}>
                  {children}
                </DialogHeaderActionsContext>
              </SectionFormContext>
            </DialogFrameContext>
          </DialogInsetContext>
        </DialogContent>
      </div>
    </div>
  );
  return width === 'settings' || width === 'screen'
    ? rendered
    : createPortal(rendered, document.body);
}

/**
 * The content of a dialog and of a view that takes its place. A portal keeps
 * the context of the card that opened it, and the content is not in that card.
 */
function DialogContent({
  phone,
  children,
}: {
  readonly phone: boolean;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <CardRowsContext value={false}>
      <PhoneSheetContext value={phone}>{children}</PhoneSheetContext>
    </CardRowsContext>
  );
}

export function DialogHeaderAction({
  children,
}: {
  readonly children: ReactNode;
}): ReactNode {
  const target = useContext(DialogHeaderActionsContext);
  return target === null ? null : createPortal(children, target);
}

/** Keeps the body scrollable and the footer fixed inside a fixed-height view. */
export function FixedDialogLayout({
  children,
  phone = false,
}: {
  readonly children: ReactNode;
  readonly phone?: boolean;
}): ReactNode {
  return (
    <FixedDialogContext.Provider value>
      <DialogContent phone={phone}>{children}</DialogContent>
    </FixedDialogContext.Provider>
  );
}

/** The standard padded body of a dialog. */
export function DialogBody({
  children,
  className,
  steady = false,
}: {
  readonly children: ReactNode;
  readonly className?: string;
  /** The body keeps its height, such as a description above the form. */
  readonly steady?: boolean;
}): ReactNode {
  const fixed = useContext(FixedDialogContext);
  const phone = useContext(PhoneSheetContext);
  const settings = useSettingsSurface();
  const ownsInset = useContext(DialogInsetContext);
  const sectionForm = useContext(SectionFormContext);
  const compact = phone && !settings && !sectionForm && !ownsInset;
  const inSection = sectionForm || (settings && !ownsInset);
  const ringRoom = ownsInset && !inSection;
  return (
    <Region
      data-ring-room={ringRoom ? '' : undefined}
      pad={inSection || compact ? undefined : phone && !ownsInset ? 4 : 0}
      padX={inSection ? { fine: 6, coarse: 4 } : compact ? 4 : undefined}
      padY={inSection ? { fine: 'edge', coarse: 4 } : compact ? 2 : undefined}
      gap={3}
      className={`${ringRoom ? dialogRingRoom : ''} ${steady ? 'shrink-0' : `${fixed || phone ? 'flex-1' : ''} shrink-9999`} ${className ?? ''}`}
    >
      <div
        data-form-column=""
        className={
          sectionForm
            ? 'flex w-full flex-col gap-12 fine:max-w-lg'
            : 'flex w-full flex-col gap-3 fine:max-w-lg'
        }
      >
        {children}
      </div>
    </Region>
  );
}

/**
 * The action row at the bottom of a dialog.
 *
 * The buttons sit at the end of the row, because the confirming action is the
 * last thing a person reads and the closest to where their pointer already
 * is. There is no rule above them: the space is the separation.
 */
function footerActions(children: ReactNode): ReactNode[] {
  return Children.toArray(children).flatMap((node) =>
    isValidElement<{ children?: ReactNode }>(node) && node.type === Fragment
      ? footerActions(node.props.children)
      : [node],
  );
}

export function DialogFooter({
  children,
  column,
  preserveSecondary = false,
  fullSecondary = false,
  problem,
}: {
  readonly children: ReactNode;
  /**
   * The `FormProblem` of the dialog. It stands below the buttons of a panel,
   * which grows down, and above the button of a phone sheet, which grows up,
   * so the buttons keep their place.
   */
  readonly problem?: ReactNode;
  readonly preserveSecondary?: boolean;
  /** On a phone, each other action is as wide as the main one. */
  readonly fullSecondary?: boolean;
  /** Keep the automatic form column, or opt into the full content width. */
  readonly column?: boolean;
}): ReactNode {
  const settings = useSettingsSurface();
  const phone = useContext(PhoneSheetContext);
  const ownsInset = useContext(DialogInsetContext);
  const sectionForm = useContext(SectionFormContext);
  const all = footerActions(children);
  const isCancel = (node: ReactNode) =>
    isValidElement<{ children?: ReactNode }>(node) &&
    node.props.children === 'Cancel';
  children = [
    ...all.filter(isCancel),
    ...all.filter((node) => !isCancel(node)),
  ];
  if (phone) {
    const nodes = Children.toArray(children);
    const buttons = nodes.filter(
      (node) => isValidElement(node) && node.type === Button,
    );
    const primary =
      buttons.findLast(
        (node) =>
          isValidElement<{ variant?: string }>(node) &&
          (node.props.variant === undefined ||
            node.props.variant === 'primary' ||
            node.props.variant === 'danger'),
      ) ?? buttons.at(-1);
    const action = isValidElement<ComponentProps<typeof Button>>(primary)
      ? cloneElement(primary, {
          variant: primary.props.variant === 'danger' ? 'danger' : 'primary',
          full: true,
        })
      : primary;
    const extra = nodes.filter(
      (node) =>
        node !== primary &&
        (!isValidElement<{ children?: ReactNode; variant?: string }>(node) ||
          node.type !== Button ||
          preserveSecondary ||
          (node.props.children !== 'Cancel' && node.props.variant !== 'ghost')),
    );
    return (
      <>
        <Region
          scroll="none"
          edge="top"
          padX={4}
          padY={3}
          safeArea
          gap={2}
          data-dialog-footer=""
          data-phone-sheet-footer=""
          className="ui-dialog-footer bg-card before:top-footer-rule has-data-form-problem:min-h-0 has-data-form-problem:shrink"
        >
          {problem}
          {extra.length === 0 ? null : (
            <Inline gap={2} justify="end" wrap>
              {fullSecondary
                ? extra.map((node) =>
                    isValidElement<ComponentProps<typeof Button>>(node) &&
                    node.type === Button
                      ? cloneElement(node, { full: true })
                      : node,
                  )
                : extra}
            </Inline>
          )}
          {action}
        </Region>
      </>
    );
  }
  const pad = !ownsInset && settings ? 6 : 0;
  return (
    <Region
      scroll="none"
      edge="top"
      padX={pad}
      padY={pad === 0 ? 0 : 'edge'}
      data-dialog-footer=""
      className={`ui-dialog-footer has-data-form-problem:min-h-0 has-data-form-problem:shrink ${pad === 0 ? 'data-scroll-overflow:pt-3 has-data-above:pt-3' : ''}`}
    >
      <div
        className={`flex min-h-0 w-full flex-col gap-dialog-row ${
          (column ?? (sectionForm || ownsInset)) ? 'fine:max-w-lg' : ''
        }`}
      >
        <Inline gap={2} justify="end" wrap>
          {children}
        </Inline>
        {problem}
      </div>
    </Region>
  );
}
