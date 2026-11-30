import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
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
  const contents = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (wide || !contents.current) return;
    const root = contents.current;
    const selected = root.querySelector<HTMLElement>('[aria-pressed="true"]');
    (
      selected ??
      root.querySelector<HTMLElement>('input, button:not(:disabled), select')
    )?.focus();
  }, [wide]);
  return wide ? (
    <FieldPopover roomy id={id} label={label} anchor={anchor} onClose={onClose}>
      {children}
    </FieldPopover>
  ) : (
    <Dialog
      open
      narrowSheet
      title={label}
      titleId={id + '-heading'}
      panelId={id}
      onClose={onClose}
      returnFocus={() => anchor.current?.focus()}
    >
      <DialogBody>
        <div ref={contents}>{children}</div>
      </DialogBody>
    </Dialog>
  );
}
