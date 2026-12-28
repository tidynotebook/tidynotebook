import { useRef, useState, type ReactNode } from 'react';
import {
  Button,
  Dialog,
  DialogBody,
  DialogFooter,
  LoadingState,
  Notice,
  Switch,
} from '@tidynotebook/ui';
import { baseNameOf } from '../../lib/note-name.ts';
import { folderAppAccess } from '../../lib/read-only-folders.ts';
import { saveLastChoice } from '../../lib/save-last-choice.ts';
import { useReadOnlyFolders } from './use-read-only-folders.ts';

/** Sets if apps can change the notes of one folder. */
export function ReadOnlyFolderDialog({
  open,
  onClose,
  workspaceId,
  folder,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly workspaceId: string;
  readonly folder: string;
}): ReactNode {
  const { folders, problem, canReload, reload, add, remove } =
    useReadOnlyFolders(workspaceId);
  const access = folders === null ? null : folderAppAccess(folders, folder);
  const [wanted, setWanted] = useState<boolean | null>(null);
  const choice = useRef(false);
  const busy = wanted !== null;

  async function change(readOnly: boolean): Promise<void> {
    choice.current = readOnly;
    setWanted(readOnly);
    if (busy) return;
    await saveLastChoice(
      () => choice.current,
      (value) => (value ? add(folder) : remove(folder)),
    );
    setWanted(null);
  }

  return (
    <Dialog
      open={open}
      onClose={() => {
        // The message of a failed save shows only here.
        if (!busy) onClose();
      }}
      title={`AI app access to ${baseNameOf(folder)}`}
      titleId="read-only-folder-title"
      width="small"
    >
      <DialogBody>
        {problem === '' ? null : <Notice tone="problem" message={problem} />}
        {access === null ? (
          problem === '' ? (
            <LoadingState label="Loading the setting of this folder" />
          ) : null
        ) : (
          <Switch
            contentEdge
            label="AI apps can only read"
            hint="Connected apps and API keys can still read these notes. They cannot change, move or delete them."
            checked={wanted ?? access.kind !== 'write'}
            disabled={access.kind === 'marked-above'}
            onChange={(readOnly) => void change(readOnly)}
          />
        )}
        {access?.kind === 'marked-above' ? (
          <p className="m-0 text-secondary text-muted">
            The folder {access.folder} has this setting. Change it there.
          </p>
        ) : null}
      </DialogBody>
      <DialogFooter>
        {canReload ? (
          <Button variant="secondary" onClick={reload}>
            Try again
          </Button>
        ) : null}
        <Button
          variant="primary"
          disabled={busy}
          onClick={onClose}
          busyText={busy ? 'Saving' : undefined}
        >
          Done
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
