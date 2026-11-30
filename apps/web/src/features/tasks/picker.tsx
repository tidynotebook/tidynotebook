import { useEffect, useState, type ReactNode, type RefObject } from 'react';
import { Dialog, DialogBody, FieldPopover } from '@notesapp/ui';

export function TaskPicker({
  id,
  label,
  anchor,
  onClose,
  children,
}: {
  id: string;
  label: string;
  anchor: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  children: ReactNode;
}) {
  const [media] = useState(() => window.matchMedia('(min-width: 64rem)'));
  const [wide, setWide] = useState(media.matches);
  useEffect(() => {
    const changed = () => setWide(media.matches);
    media.addEventListener('change', changed);
    return () => media.removeEventListener('change', changed);
  }, [media]);
  return wide ? (
    <FieldPopover roomy id={id} label={label} anchor={anchor} onClose={onClose}>
      {children}
    </FieldPopover>
  ) : (
    <Dialog
      open
      narrowSheet
      title={label}
      titleId={id}
      onClose={onClose}
      returnFocus={() => anchor.current?.focus()}
    >
      <DialogBody>{children}</DialogBody>
    </Dialog>
  );
}
