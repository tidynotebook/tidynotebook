import { type DialogWidth, Dialog, DialogBody } from './dialog.tsx';
import { type ReactNode, type RefObject, useId, useLayoutEffect } from 'react';
import { isTouchInput, typeInFocusedField } from './input-focus.ts';
import { LoadingState } from './loading.tsx';

export function DialogLoading({
  title,
  width = 'small',
  onClose,
  onTyped,
}: {
  readonly title: string;
  readonly width?: DialogWidth;
  readonly onClose: () => void;
  /** The text that a person already types for the first field of the dialog. */
  readonly onTyped: (text: string) => void;
}): ReactNode {
  const id = useId();
  return (
    <Dialog
      open
      title={title}
      titleId={id}
      width={width}
      onClose={onClose}
      returnFocus={() => {}}
    >
      <DialogBody>
        {/* Without this field, the focus is on the close control, and a space
            closes the dialog. The keyboard of a touch screen stays closed. */}
        {isTouchInput() ? null : (
          <input
            type="text"
            autoFocus
            autoComplete="off"
            className="sr-only"
            aria-label={title}
            onChange={(event) => onTyped(event.target.value)}
          />
        )}
        <LoadingState
          shape="list"
          rows={3}
          label={`Loading ${title.toLowerCase()}`}
        />
      </DialogBody>
    </Dialog>
  );
}

/** Gives the text of the loading frame to the field that has the focus now. */
export function TypedText({
  text,
}: {
  readonly text: RefObject<string>;
}): ReactNode {
  // Not a layout effect: a dialog can empty its fields in an effect when it
  // opens, and this one runs after it.
  useEffect(() => {
    typeInFocusedField(text.current);
    text.current = '';
  }, [text]);
  return null;
}
