import { useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import { Dialog, DialogBody, DialogFooter } from './dialog.tsx';
import { FieldPopover } from './field-popover.tsx';

const query = '(max-width: 767px) and (pointer: coarse)';

function subscribe(update: () => void): () => void {
  const media = window.matchMedia(query);
  media.addEventListener('change', update);
  return () => media.removeEventListener('change', update);
}

export function usePhonePicker(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  );
}

export function Picker({
  id,
  label,
  anchor,
  onClose,
  children,
  actions,
  preserveSecondary,
}: {
  readonly id: string;
  readonly label: string;
  readonly anchor: RefObject<HTMLElement | null>;
  readonly onClose: () => void;
  readonly children: ReactNode;
  readonly actions?: ReactNode;
  readonly preserveSecondary?: boolean;
}): ReactNode {
  const phone = usePhonePicker();
  const footer = actions ? (
    <DialogFooter preserveSecondary={preserveSecondary === true}>
      {actions}
    </DialogFooter>
  ) : null;
  if (!phone)
    return (
      <FieldPopover
        roomy
        id={id}
        label={label}
        anchor={anchor}
        onClose={onClose}
      >
        {children}
        {footer}
      </FieldPopover>
    );
  return (
    <Dialog
      open
      narrowSheet
      title={label}
      titleId={id + '-heading'}
      panelId={id}
      onClose={onClose}
      returnFocus={() => anchor.current?.focus()}
    >
      <DialogBody>{children}</DialogBody>
      {footer}
    </Dialog>
  );
}
