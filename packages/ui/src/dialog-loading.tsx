import { type DialogWidth, Dialog, DialogBody } from './dialog.tsx';
import { type ReactNode, useId } from 'react';
import { LoadingState } from './loading.tsx';

export function DialogLoading({
  title,
  width = 'small',
  onClose,
}: {
  readonly title: string;
  readonly width?: DialogWidth;
  readonly onClose: () => void;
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
        <LoadingState
          shape="list"
          rows={3}
          label={`Loading ${title.toLowerCase()}`}
        />
      </DialogBody>
    </Dialog>
  );
}
