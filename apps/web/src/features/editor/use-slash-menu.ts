import { useMemo, useRef, type RefObject } from 'react';
import { fillTemplate } from '@tidynotebook/core';
import {
  codeCommands,
  insertCommands,
  insertText,
  type SlashCommand,
  type SlashMenu,
} from '@tidynotebook/editor';
import { readStored, writeStored } from '../../app/stored-value.ts';
import {
  parseSlashRecent,
  slashRecentStorageKey,
  withSlashChoice,
} from '../../lib/slash-recent.ts';
import { templateChoices, templateContextAt } from '../../lib/templates.ts';
import type { FilesValue } from '../../shell/files-context.ts';
import { useTemplates } from '../templates/templates-context.ts';
import { toolSlashCommands } from './tool-slash-commands.ts';
import type { NoteCommands } from './use-note-commands.ts';

/** The group of the rows that insert something of the application. */
const group = 'Insert';

const templateId = 'template:';

/** A row that writes the date or the time of now at the caret. */
function clockCommand(
  id: string,
  label: string,
  keywords: string,
  placeholder: string,
): SlashCommand {
  return {
    id,
    label,
    keywords,
    hint: null,
    group,
    inline: true,
    spec: null,
    after: (view) =>
      insertText(
        view,
        fillTemplate(placeholder, templateContextAt(new Date(), '')),
      ),
  };
}

/**
 * The slash menu of the open note: the tools, the blocks of the editor, and
 * what only the application can insert. The menu reads its rows when it
 * opens, so a new template or a new note renders nothing.
 */
export function useSlashMenu({
  fileId,
  filesRef,
  commandsRef,
}: {
  readonly fileId: string;
  readonly filesRef: { readonly current: FilesValue };
  readonly commandsRef: RefObject<NoteCommands | null>;
}): SlashMenu {
  const { settings } = useTemplates();
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  return useMemo(() => {
    const image: SlashCommand = {
      id: 'image',
      label: 'Image',
      keywords: 'picture photo upload attach',
      hint: null,
      group,
      spec: null,
      after: () => commandsRef.current?.attachImage(),
    };
    const templates = (): readonly SlashCommand[] => {
      const state = settingsRef.current;
      if (state.status !== 'ready') return [];
      return templateChoices(
        filesRef.current.notes,
        state.settings.folder,
        fileId,
      ).map((template) => ({
        id: `${templateId}${template.id}`,
        label: template.label,
        keywords: 'template',
        hint: 'Template',
        group,
        quiet: true,
        spec: null,
        after: () => commandsRef.current?.insertTemplate?.(template.id),
      }));
    };
    const fixed = [
      ...toolSlashCommands,
      image,
      ...insertCommands,
      clockCommand('today', 'Date of today', 'now calendar day', '{{date}}'),
      clockCommand('time', 'Time of now', 'clock hour', '{{time}}'),
    ];
    return {
      commands: () => [...fixed, ...templates(), ...codeCommands],
      recent: () => parseSlashRecent(readStored(slashRecentStorageKey)),
      onChoose: ({ id }) => {
        // A template belongs to one workspace, and the list to the device.
        if (id.startsWith(templateId)) return;
        writeStored(
          slashRecentStorageKey,
          withSlashChoice(readStored(slashRecentStorageKey), id),
        );
      },
    };
  }, [fileId, filesRef, commandsRef]);
}
