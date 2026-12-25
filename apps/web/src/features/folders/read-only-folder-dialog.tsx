import type { ReactNode } from 'react';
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
import { folderAppAccess, showsReadOnly } from '../../lib/read-only-folders.ts';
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
  const { folders, problem, canReload, busy, reload, add, remove } =
    useReadOnlyFolders(workspaceId);
  const access = folders === null ? null : folderAppAccess(folders, folder);
  return (
    <Dialog
      open={open}
      onClose={onClose}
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
            checked={showsReadOnly(access, busy)}
            disabled={access.kind === 'marked-above'}
            onChange={(readOnly) =>
              void (readOnly ? add(folder) : remove(folder))
            }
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
        <Button variant="primary" disabled={busy} onClick={onClose}>
          {busy ? 'Saving' : 'Done'}
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
