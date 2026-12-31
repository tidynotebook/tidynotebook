import { type DialogWidth, Dialog, DialogBody } from './dialog.tsx';
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { fieldSelector } from './dialog-focus.ts';
import { holdTyping, type HeldTyping } from './held-typing.ts';
import { typeInFocusedField } from './input-focus.ts';
import { LoadingState } from './loading.tsx';

export function DialogLoading({
  title,
  width = 'small',
  onClose,
  onHold,
  returnFocus,
}: {
  readonly title: string;
  readonly width?: DialogWidth;
  readonly onClose: () => void;
  /**
   * Gets the keys of the person for the first field of the dialog. Without it,
   * the close control has the focus, and a space closes the dialog.
   */
  readonly onHold?: ((typing: HeldTyping) => () => void) | undefined;
  /** Runs when this state goes away, also when the dialog takes its place. */
  readonly returnFocus?: (() => void) | undefined;
}): ReactNode {
  const id = useId();
  const closeRef = useRef(onClose);
  useEffect(() => {
    closeRef.current = onClose;
  }, [onClose]);
  const place = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (place.current === null || onHold === undefined) return;
    return onHold(holdTyping(title, () => closeRef.current(), place.current));
  }, [onHold, title]);
  return (
    <Dialog
      open
      title={title}
      titleId={id}
      width={width}
      onClose={onClose}
      returnFocus={returnFocus}
    >
      <DialogBody>
        <div ref={place} />
        <LoadingState
          shape="list"
          rows={3}
          label={`Loading ${title.toLowerCase()}`}
        />
      </DialogBody>
    </Dialog>
  );
}

/** Gives the text of the loading frame to the first field of its dialog. */
export function HeldText({
  text,
  open,
}: {
  readonly text: RefObject<string>;
  readonly open: boolean;
}): ReactNode {
  // A dialog can empty its fields in an effect when it opens. React runs that
  // effect before it renders this state, and no key comes between the two.
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => setReady(true), []);
  useLayoutEffect(() => {
    if (!ready) return;
    if (open && text.current !== '') {
      // On a touch screen the close control has the focus. A person who typed
      // has a keyboard, so the field can take the focus from it.
      const active = document.activeElement;
      if (!active?.matches(fieldSelector))
        active
          ?.closest('[role="dialog"]')
          ?.querySelector<HTMLElement>(fieldSelector)
          ?.focus();
      typeInFocusedField(text.current);
    }
    text.current = '';
  }, [open, ready, text]);
  return null;
}
