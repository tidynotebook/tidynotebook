import { SettingsDialog } from '../accounts/settings-dialog.tsx';
/**
 * The template folder of the member, as a field of the Settings page.
 *
 * The tree selects a folder. Done applies it; Back cancels the draft.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useParams } from 'react-router';
import {
  cleanFolderPath,
  templateFolderProblem,
  type TemplateSettings,
} from '@tidynotebook/core';
import {
  Button,
  DialogBody,
  FolderIcon,
  DialogFooter,
  LoadingState,
  Notice,
} from '@tidynotebook/ui';
import { FolderTreePicker } from '../folders/folder-tree-picker.tsx';
import { knownFolderPaths } from '../../lib/folder-selection.ts';
import { useFiles } from '../../shell/files-context.ts';
import {
  templateChoices,
  templateCountLine,
  templateFolderToStore,
} from '../../lib/templates.ts';
import {
  SettingChoiceRow,
  ViewerSettingsMessage,
} from '../accounts/settings-section.tsx';
import { useWorkspaceRole } from '../../app/workspace.ts';
import { useSettingSaves } from '../accounts/use-setting-saves.ts';
import { useTemplates } from './templates-context.ts';

/** The folder choice, applied with Done. */
function FolderField({
  settings,
  readOnly,
  onSave,
}: {
  readonly settings: TemplateSettings;
  readonly readOnly: boolean;
  readonly onSave: (folder: string) => void;
}): ReactNode {
  const files = useFiles();
  const [folder, setFolder] = useState(settings.folder);
  const [changing, setChanging] = useState(false);
  // A stored folder that changes, from this section or from another device,
  // is what the field shows next.
  useEffect(() => {
    setFolder(settings.folder);
  }, [settings.folder]);

  const cleaned = cleanFolderPath(folder);
  const problem = templateFolderProblem(cleaned);
  const count = useMemo(
    () => templateChoices(files.notes, settings.folder, null).length,
    [files.notes, settings.folder],
  );
  return (
    <div>
      <SettingChoiceRow
        label="Templates folder"
        valueIcon={<FolderIcon />}
        value={settings.folder}
        stackValueOnPhone
        help={
          files.loading
            ? 'Loading templates'
            : templateCountLine(count, files.limitNotice === null)
        }
        onClick={readOnly ? undefined : () => setChanging(true)}
      />
      <SettingsDialog
        open={changing && !readOnly}
        onClose={() => {
          setFolder(settings.folder);
          setChanging(false);
        }}
        title="Save in"
        description="Choose a folder for your templates."
        titleId="template-folder-title"
        headerActions
        width="small"
        align="sheet"
      >
        <DialogBody>
          <FolderTreePicker
            includeRoot={false}
            label="Folders"
            searchPlacement="header"
            folders={Array.from(
              new Set([
                settings.folder,
                ...knownFolderPaths(
                  files.notes.map((note) => note.path),
                  files.emptyFolders,
                ),
              ]),
            )}
            selected={folder}
            onSelect={setFolder}
            autoFocus
          />
        </DialogBody>
        <DialogFooter>
          <Button
            variant="ghost"
            onClick={() => {
              setFolder(settings.folder);
              setChanging(false);
            }}
          >
            Cancel
          </Button>
          <Button
            onClick={() => {
              if (problem === null) {
                const next = templateFolderToStore(folder, settings);
                if (next !== null) onSave(next);
                setChanging(false);
              }
            }}
          >
            Done
          </Button>
        </DialogFooter>
      </SettingsDialog>
    </div>
  );
}

/** The template folder of the member in the open workspace. */
export function TemplateSettingsFields(): ReactNode {
  const { workspaceId = '' } = useParams();
  const readOnly = useWorkspaceRole(workspaceId) === 'viewer';
  const templates = useTemplates();
  const { choose, problem } = useSettingSaves(templates.save);
  const state = templates.settings;

  if (state.status === 'loading')
    return (
      <LoadingState shape="list" rows={1} label="Loading template settings" />
    );
  if (state.status === 'unavailable')
    return (
      <Notice
        tone="info"
        message="The template settings did not load. Connect to the internet to change them."
      />
    );
  return (
    <>
      {readOnly ? <ViewerSettingsMessage /> : null}
      <FolderField
        settings={state.settings}
        readOnly={readOnly}
        onSave={(folder) =>
          void choose('Templates folder', folder, () => ({ folder }))
        }
      />
      {problem === null ? null : <Notice tone="problem" message={problem} />}
    </>
  );
}
