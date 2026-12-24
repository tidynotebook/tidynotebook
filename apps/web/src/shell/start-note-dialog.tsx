/**
 * The question before a shortcut of the icon makes a note.
 *
 * Any page on the web can link to the address of a shortcut, so the address
 * alone must not write to the workspace. On a phone, the press also lets the
 * browser open the keyboard in the new note.
 */
import { useId, type ReactNode } from 'react';
import { Button, Dialog, DialogBody, DialogFooter } from '@tidynotebook/ui';

export function StartNoteDialog({
  onClose,
  onStart,
}: {
  readonly onClose: () => void;
  readonly onStart: () => void;
}): ReactNode {
  return (
    <Dialog
      open
      onClose={onClose}
      title="Start a new note?"
      titleId={useId()}
      width="small"
    >
      <DialogBody>
        <p className="m-0 text-body text-strong">
          A shortcut or a link asks for a new note in this workspace.
        </p>
      </DialogBody>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button
          autoFocus
          onClick={() => {
            onClose();
            onStart();
          }}
        >
          New note
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
