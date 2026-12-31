/**
 * The one toast of the application.
 *
 * A toast reports what just happened and offers the one action that answers
 * it, for example Undo after a note moved to Trash. It is not a notice: a
 * notice belongs to the screen it sits on, and a toast stands over every
 * screen at the foot of the window until the person answers it or it goes.
 *
 * It is a raised surface: the card fill, the subtle edge and the overlay step.
 * It arrives with the named raise of the motion scale, so it fades in and
 * nothing moves under the pointer.
 *
 * The region is polite and it is not a dialog, so it never takes focus. A
 * person who is typing keeps typing, and the action is reachable by the
 * keyboard because it is a real button in the document order.
 *
 * The width is the reading measure of a short sentence with a gutter on both
 * sides, both from the named scale, so no screen writes a clamp of its own.
 */
import {
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentPropsWithRef,
  type ReactNode,
} from 'react';
import { createPortal } from 'react-dom';
import { IconButton } from './icon-button.tsx';
import { CloseIcon } from './icons.tsx';
import { pageGutter } from './public-layout.ts';
import { transitionRaise } from './motion.ts';
import { followToastPosition } from './toast-position.ts';
import { ToastStackContext } from './toast-stack-context.ts';

let layer: HTMLElement | null = null;
let layerUsers = 0;
let stopFollowing: (() => void) | null = null;

/**
 * The one layer of the page that holds each toast. A new toast stands above
 * the ones that are there, so none covers another one and none moves.
 */
function toastLayer(): HTMLElement {
  if (layer?.ownerDocument === document) return layer;
  layer = document.createElement('div');
  layer.dataset['toastLayer'] = '';
  layer.className = `pointer-events-none fixed inset-x-0 bottom-0 z-60 flex flex-col-reverse gap-2 pb-4 ${pageGutter}`;
  return layer;
}

function useToastLayer(): HTMLElement {
  const [host] = useState(toastLayer);
  useLayoutEffect(() => {
    layerUsers += 1;
    if (layerUsers === 1) {
      document.body.append(host);
      stopFollowing = followToastPosition(host);
    }
    return () => {
      layerUsers -= 1;
      if (layerUsers > 0) return;
      stopFollowing?.();
      host.remove();
    };
  }, [host]);
  return host;
}

function ToastLayer({
  children,
  align,
}: {
  readonly children: ReactNode;
  readonly align?: 'end' | undefined;
}): ReactNode {
  return createPortal(
    <div
      className={`flex flex-col ${align === 'end' ? 'items-end' : 'items-center'} gap-2 empty:hidden`}
    >
      {children}
    </div>,
    useToastLayer(),
  );
}

export function ToastStack({
  children,
}: {
  readonly children: ReactNode;
}): ReactNode {
  return (
    <ToastStackContext.Provider value>
      <ToastLayer>{children}</ToastLayer>
    </ToastStackContext.Provider>
  );
}

/**
 * A message at the foot of the window, with an optional action and close button.
 *
 * `message` is one sentence. `children` is the one action, usually a `sm`
 * secondary button.
 */
export function Toast({
  message,
  children,
  align,
  announce = true,
  tone = 'status',
  truncateMessage = false,
  onDismiss,
  onFocus,
  ...interaction
}: Pick<
  ComponentPropsWithRef<'div'>,
  'ref' | 'onFocus' | 'onBlur' | 'onPointerEnter' | 'onPointerLeave'
> & {
  readonly message: string;
  readonly align?: 'end';
  readonly announce?: boolean;
  /** A screen reader says a problem at once. */
  readonly tone?: 'status' | 'problem';
  readonly truncateMessage?: boolean;
  readonly onDismiss?: (() => void) | undefined;
  /** The one action of the toast, such as Undo. */
  readonly children?: ReactNode | undefined;
}): ReactNode {
  const stacked = useContext(ToastStackContext);
  const focusedCard = useRef<HTMLDivElement | null>(null);
  const previousFocus = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    return () => {
      const card = focusedCard.current;
      if (!card?.contains(card.ownerDocument.activeElement)) return;
      const previous = previousFocus.current;
      // A toast action such as Undo can move focus on the first frame.
      requestAnimationFrame(() => {
        requestAnimationFrame(() => restoreFocusAfterRemoval(card, previous));
      });
    };
  }, []);

  const card = (
    <div
      {...interaction}
      onFocus={(event) => {
        focusedCard.current = event.currentTarget;
        if (!event.currentTarget.contains(event.relatedTarget)) {
          previousFocus.current =
            event.relatedTarget instanceof HTMLElement
              ? event.relatedTarget
              : null;
        }
        onFocus?.(event);
      }}
      role={announce ? (tone === 'problem' ? 'alert' : 'status') : undefined}
      className={`pointer-events-auto flex w-full max-w-md ${truncateMessage ? 'flex-nowrap' : 'flex-wrap'} items-center gap-4 rounded-lg border border-overlay-edge bg-overlay p-3 coarse:p-4 text-body text-strong shadow-overlay ${transitionRaise}`}
    >
      <span
        className={`min-w-0 flex-1 ${truncateMessage ? 'truncate' : 'break-words coarse:basis-40'}`}
        data-toast-message=""
      >
        {message}
      </span>
      {children != null || onDismiss !== undefined ? (
        <div className="flex shrink-0 items-center gap-2">
          {children}
          {onDismiss === undefined ? null : (
            <IconButton
              glyph={<CloseIcon />}
              label="Close this notice"
              tooltip="Close this notice"
              onClick={onDismiss}
            />
          )}
        </div>
      ) : null}
    </div>
  );
  return stacked ? card : <ToastLayer align={align}>{card}</ToastLayer>;
}

function restoreFocusAfterRemoval(
  card: HTMLElement,
  previous: HTMLElement | null,
) {
  const { ownerDocument } = card;
  if (card.isConnected || ownerDocument.activeElement !== ownerDocument.body)
    return;
  if (previous?.isConnected && !previous.closest('[inert]')) {
    previous.focus({ preventScroll: true });
    if (ownerDocument.activeElement !== ownerDocument.body) return;
  }
  const target =
    Array.from(
      ownerDocument.querySelectorAll<HTMLElement>('[aria-modal="true"]'),
    ).findLast((dialog) => !dialog.closest('[inert]')) ??
    ownerDocument.querySelector<HTMLElement>('main');
  if (!target) return;
  if (!target.hasAttribute('tabindex')) {
    target.tabIndex = -1;
    target.addEventListener('blur', () => target.removeAttribute('tabindex'), {
      once: true,
    });
  }
  target.focus({ preventScroll: true });
}
