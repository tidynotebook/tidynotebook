import { useRef, useState } from 'react';

/** A dialog, or the page itself with the kind `none`. */
type Asker = { readonly kind: string };

/**
 * The result of the last action of a page with dialogs. A failure shows where
 * the person started the action. When that dialog is closed, the page shows it,
 * and it waits there while another dialog is open.
 */
export function useActionResult(dialog: Asker) {
  const [notice, setNotice] = useState('');
  const [pageFailure, setPageFailure] = useState('');
  const [dialogFailure, setDialogFailure] = useState('');
  const openRef = useRef(dialog);
  openRef.current = dialog;
  const isOpen = (asker: Asker): boolean =>
    asker.kind !== 'none' && openRef.current === asker;
  return {
    page: { notice, failure: pageFailure },
    dialogFailure,
    isOpen,
    succeed: setNotice,
    fail: (message: string, asker?: Asker): void =>
      asker !== undefined && isOpen(asker)
        ? setDialogFailure(message)
        : setPageFailure(message),
    leaveDialog: (): void => setDialogFailure(''),
    clear: (): void => {
      setNotice('');
      setPageFailure('');
      setDialogFailure('');
    },
  };
}
