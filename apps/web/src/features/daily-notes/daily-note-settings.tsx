import { SettingsDialog } from '../accounts/settings-dialog.tsx';
/**
 * The daily note settings of the member, as fields of the Settings page.
 *
 * The Settings page holds every setting of the product. These belong to the
 * member in the open workspace, and the provider of `daily-notes.tsx` reads
 * and stores them, so the sidebar and this section read one value.
 *
 * Template choices and the folder apply with Done. Back cancels a draft. The
 * name format applies when the person leaves its field or presses Enter. The
 * start choice applies when the person selects it.
 */
import { useEffect, useState, type ReactNode } from 'react';
import { useParams } from 'react-router';
import {
  cleanFolderPath,
  dailyNoteLayoutProblem,
  type DailyNoteSettings,
} from '@tidynotebook/core';
import {
  SettingTextRow,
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
import { DailyTemplatePicker } from './daily-template-picker.tsx';
import {
  dailyNotePreview,
  layoutProblemSentences,
  layoutToStore,
} from '../../lib/daily-note-settings.ts';
import {
  SettingChoiceRow,
  ViewerSettingsMessage,
} from '../accounts/settings-section.tsx';
import { memberSettingsUnsent } from '../../lib/member-settings.ts';
import { formFailure } from '../../app/problem-message.ts';
import { useWorkspaceRole } from '../../app/workspace.ts';
import { today, useAccountZone } from './account-day.ts';
import { useSession } from '../../app/session.ts';
import { forgetLostSetting, loseSetting } from '../../lib/lost-setting.ts';
import { useSettingSaves } from '../accounts/use-setting-saves.ts';
import { useDailyNotes } from './daily-notes-context.ts';

/** The folder, which applies with Done, and the name format. */
function LayoutFields({
  settings,
  readOnly,
  onSaveFolder,
  onSaveFormat,
}: {
  readonly settings: DailyNoteSettings;
  readonly readOnly: boolean;
  readonly onSaveFolder: (folder: string) => void;
  /** Answers with the failure, or with an empty text. */
  readonly onSaveFormat: (format: string) => Promise<string>;
}): ReactNode {
  const zone = useAccountZone();
  const accountId = useSession().account?.accountId ?? null;
  const [folder, setFolder] = useState(settings.folder);
  const [choosing, setChoosing] = useState(false);
  const files = useFiles();
  useEffect(() => {
    setFolder(settings.folder);
  }, [settings.folder]);
  const preview = (format: string): string =>
    dailyNotePreview(today(zone), { folder: '', format });
  const layout = { folder, format: settings.format };
  const close = (): void => {
    setFolder(settings.folder);
    setChoosing(false);
  };
  const save = (): void => {
    const next = layoutToStore(layout, settings);
    if (next !== null) onSaveFolder(next.folder);
    setChoosing(false);
  };
  return (
    <>
      <SettingChoiceRow
        label="Folder"
        valueIcon={<FolderIcon />}
        help="New daily notes go here."
        value={settings.folder === '' ? 'All notes' : settings.folder}
        stackValueOnPhone
        onClick={readOnly ? undefined : () => setChoosing(true)}
      />
      {readOnly ? (
        <SettingChoiceRow
          label="Name format"
          help={`Today's note: ${preview(settings.format)}`}
          value={settings.format}
          stackValueOnPhone
          onClick={undefined}
        />
      ) : (
        <SettingTextRow
          id="daily-format"
          label="Name format"
          help="Use YYYY, MM and DD for the date."
          inputType="exact"
          value={settings.format}
          hintOf={(format) => `Today: ${preview(format)}`}
          problemOf={(format) => {
            const problem = dailyNoteLayoutProblem({ folder: '', format });
            return problem === null ? '' : layoutProblemSentences[problem];
          }}
          onSave={onSaveFormat}
          onLost={(text) => loseSetting(accountId, 'Name format', text)}
        />
      )}
      <SettingsDialog
        open={choosing && !readOnly}
        onClose={close}
        title="Save in"
        description="Choose a folder for your daily notes."
        titleId="daily-layout-title"
        headerActions
        width="small"
        align="sheet"
      >
        <DialogBody>
          <FolderTreePicker
            label="Folders"
            searchPlacement="header"
            folders={knownFolderPaths(
              files.notes.map((note) => note.path),
              files.emptyFolders,
            )}
            selected={folder}
            onSelect={setFolder}
            autoFocus
          />
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={close}>
            Cancel
          </Button>
          <Button
            disabled={
              dailyNoteLayoutProblem({
                ...layout,
                folder: cleanFolderPath(folder),
              }) !== null
            }
            onClick={save}
          >
            Done
          </Button>
        </DialogFooter>
      </SettingsDialog>
    </>
  );
}

/** The template field, the start choice, the folder and the name format. */
export function DailyNoteSettingsFields(): ReactNode {
  const { workspaceId = '' } = useParams();
  const readOnly = useWorkspaceRole(workspaceId) === 'viewer';
  const daily = useDailyNotes();
  const { choose, problem } = useSettingSaves(daily.save);
  const state = daily.settings;

  if (state.status === 'loading')
    return (
      <LoadingState shape="list" rows={2} label="Loading daily note settings" />
    );
  if (state.status === 'unavailable')
    return (
      <Notice
        tone="info"
        message="The daily note settings did not load. Connect to the internet to change them."
      />
    );
  const settings = state.settings;
  const saveFormat = async (format: string): Promise<string> => {
    forgetLostSetting('Name format');
    const failure = await daily.save((now) => ({ ...now, format }));
    if (failure === memberSettingsUnsent) return formFailure(null);
    return failure ?? '';
  };
  return (
    <>
      {readOnly ? <ViewerSettingsMessage /> : null}
      <LayoutFields
        settings={settings}
        readOnly={readOnly}
        onSaveFolder={(folder) =>
          void choose('Folder', folder || 'All notes', (now) => ({
            ...now,
            folder,
          }))
        }
        onSaveFormat={saveFormat}
      />
      <DailyTemplatePicker
        settings={settings}
        readOnly={readOnly}
        onSave={(templateFileId, name) =>
          void choose('Template', name, (now) => ({ ...now, templateFileId }))
        }
      />
      {problem === null ? null : <Notice tone="problem" message={problem} />}
    </>
  );
}
