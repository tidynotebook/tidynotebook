import { useRef, useState, type ReactNode } from 'react';
import { useParams } from 'react-router';
import {
  Button,
  DialogBody,
  DialogFooter,
  ListRow,
  LoadingState,
  Notice,
  Stack,
  focusOutline,
} from '@tidynotebook/ui';
import { useWorkspaceRole } from '../../app/workspace.ts';
import { sectionOf, settingsSections } from '../../lib/page-sections.ts';
import { removeMarkText } from '../../lib/read-only-folders.ts';
import { useReadOnlyFolders } from '../folders/use-read-only-folders.ts';
import { SettingsDialog } from './settings-dialog.tsx';
import {
  SettingMessage,
  SettingRow,
  SettingsSection,
} from './settings-section.tsx';

/** The folders of the open workspace that apps can only read. */
export function ReadOnlyFolderSettings(): ReactNode {
  const { workspaceId = '' } = useParams();
  const canWrite = useWorkspaceRole(workspaceId) !== 'viewer';
  const { folders, problem, canReload, busy, reload, remove } =
    useReadOnlyFolders(workspaceId);
  const content = useRef<HTMLDivElement | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  /** The row of the open question, whose button possibly goes. */
  const askedAt = useRef(0);
  const returnFocus = (): void => {
    const left = content.current?.querySelectorAll('button') ?? [];
    (
      left[Math.min(askedAt.current, left.length - 1)] ?? content.current
    )?.focus();
  };

  return (
    <SettingsSection section={sectionOf(settingsSections, 'read-only-folders')}>
      <div
        ref={content}
        tabIndex={-1}
        aria-label="Read-only folders"
        className={focusOutline}
      >
        <SettingMessage>
          Connected apps and API keys can read these folders of the open
          workspace. They cannot change, move or delete the notes in them.
        </SettingMessage>
        {problem === '' ? null : <Notice tone="problem" message={problem} />}
        {folders === null ? (
          problem === '' ? (
            <LoadingState label="Loading read-only folders" />
          ) : !canReload ? null : (
            <SettingRow label={null}>
              <Button variant="secondary" onClick={reload}>
                Try again
              </Button>
            </SettingRow>
          )
        ) : folders.length === 0 ? (
          <SettingMessage>
            No read-only folders. To add one, open the menu of a folder and
            select Access for AI apps.
          </SettingMessage>
        ) : (
          <Stack gap={0} pad={0} as="ul">
            {folders.map(({ path }, at) => (
              <ListRow
                key={path}
                label={path}
                control={
                  canWrite ? (
                    <Button
                      variant="secondary"
                      label={`Remove ${path} from the read-only folders`}
                      onClick={() => {
                        askedAt.current = at;
                        setRemoving(path);
                      }}
                    >
                      Remove
                    </Button>
                  ) : undefined
                }
              />
            ))}
          </Stack>
        )}
      </div>
      {removing === null || folders === null ? null : (
        <SettingsDialog
          open
          title="Remove read-only?"
          titleId="remove-read-only-folder-title"
          width="small"
          onClose={() => setRemoving(null)}
          returnFocus={returnFocus}
        >
          <DialogBody>
            <p className="m-0 text-body text-strong">
              {removeMarkText(folders, removing)}
            </p>
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setRemoving(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={busy}
              onClick={() => {
                void remove(removing).then(() => setRemoving(null));
              }}
              busyText={busy ? 'Removing' : undefined}
            >
              Remove
            </Button>
          </DialogFooter>
        </SettingsDialog>
      )}
    </SettingsSection>
  );
}
