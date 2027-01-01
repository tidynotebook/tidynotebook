import { useRef, useState, type ReactNode } from 'react';
import { useParams } from 'react-router';
import {
  Button,
  DialogBody,
  DialogFooter,
  ListRow,
  Notice,
  Stack,
  focusOutline,
} from '@tidynotebook/ui';
import { useWorkspaceRole } from '../../app/workspace.ts';
import { sectionOf, settingsSections } from '../../lib/page-sections.ts';
import { removeMarkText } from '../../lib/read-only-folders.ts';
import { useReadOnlyFolders } from '../folders/use-read-only-folders.ts';
import { SettingsDialog } from './settings-dialog.tsx';
import { LoadProblem } from './load-problem.tsx';
import { ListResult } from './result-notice.tsx';
import { useWaitsForLists } from './settings-lists-context.ts';
import {
  SettingListLoading,
  SettingMessage,
  SettingsSection,
} from './settings-section.tsx';

/** The folders of the open workspace that apps can only read. */
export function ReadOnlyFolderSettings(): ReactNode {
  const { workspaceId = '' } = useParams();
  const canWrite = useWorkspaceRole(workspaceId) !== 'viewer';
  const { folders, problem, canReload, busy, dismiss, reload, remove } =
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

  const waits = useWaitsForLists(
    'read-only-folders',
    folders !== null || problem !== '',
  );
  return (
    <SettingsSection
      section={sectionOf(settingsSections, 'read-only-folders')}
      isHeld={waits}
    >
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
        {problem === '' || canReload || folders !== null ? null : (
          <Notice tone="problem" message={problem} />
        )}
        <LoadProblem
          message={canReload ? problem : ''}
          waits={folders === null && problem === ''}
          onRetry={reload}
        />
        {folders === null ? (
          problem === '' ? (
            <SettingListLoading label="Loading read-only folders" />
          ) : null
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
      <ListResult
        failure={folders === null ? '' : problem}
        isCovered={removing !== null}
        onDismiss={dismiss}
      />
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
              onClick={() => {
                void remove(removing).then(() => setRemoving(null));
              }}
              busyText={busy && 'Removing'}
            >
              Remove
            </Button>
          </DialogFooter>
        </SettingsDialog>
      )}
    </SettingsSection>
  );
}
