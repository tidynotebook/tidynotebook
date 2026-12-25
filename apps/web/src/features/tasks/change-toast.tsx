import { useState } from 'react';
import { Toast } from '@tidynotebook/ui';
import { UndoToast } from './undo-toast.tsx';
import type { ChangeNotice } from './use-change-notice.ts';

/** States the last change of the list, with Undo when it can go back. */
export function ChangeToast({
  notice,
  dismiss,
}: {
  notice: ChangeNotice;
  dismiss: (notice: ChangeNotice) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const { text, undo } = notice;
  if (!undo) return <Toast message={text} onDismiss={() => dismiss(notice)} />;
  return (
    <UndoToast
      message={failed ? 'The change could not be undone. Try again.' : text}
      label={undo.label}
      busy={busy}
      task={undo.task}
      dismiss={() => dismiss(notice)}
      undo={async () => {
        setBusy(true);
        const undone = await undo.run();
        setBusy(false);
        setFailed(!undone);
        if (undone) dismiss(notice);
        return undone;
      }}
    />
  );
}
