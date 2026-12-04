import type { ReactNode, RefObject } from 'react';
import { Dialog, DialogBody, DialogFooter } from './dialog.tsx';
import { FieldPopover } from './field-popover.tsx';
import { usePhonePicker } from './use-phone-picker.ts';

export function Picker({
  id,
  label,
  anchor,
  onClose,
  children,
  actions,
  preserveSecondary,
  compact = false,
  headerActions = false,
}: {
  readonly id: string;
  readonly label: string;
  readonly anchor: RefObject<HTMLElement | null>;
  readonly onClose: () => void;
  readonly children: ReactNode;
  readonly actions?: ReactNode;
  readonly preserveSecondary?: boolean;
  readonly compact?: boolean;
  readonly headerActions?: boolean;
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
        roomy={!compact}
        id={id}
        label={compact ? undefined : label}
        anchor={anchor}
        onClose={onClose}
        footer={footer}
      >
        {children}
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
      headerActions={headerActions}
      returnFocus={() => anchor.current?.focus()}
    >
      <DialogBody className="[&_[data-menu-row]]:px-0">{children}</DialogBody>
      {footer ?? <div aria-hidden="true" className="h-safe shrink-0" />}
    </Dialog>
  );
}
