import { useState, type ReactNode } from 'react';
import { DialogFrameContext, newDialogPlace } from './dialog-layout-context.ts';

/** Shows the dialogs of its children as one dialog that gets its content. */
export function DialogSequence({
  children,
}: {
  readonly children: ReactNode;
}): ReactNode {
  const [frame] = useState(() => ({ opener: null, place: newDialogPlace() }));
  return <DialogFrameContext value={frame}>{children}</DialogFrameContext>;
}
