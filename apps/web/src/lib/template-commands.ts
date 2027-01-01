import type { SlashCommand } from '@tidynotebook/editor';

const templateId = 'template:';

type TemplateCommand = Omit<SlashCommand, 'after'> & {
  readonly after: () => void;
};

/** A template belongs to one workspace, and the last choices to the device. */
export const isTemplateCommand = (id: string): boolean =>
  id.startsWith(templateId);

/**
 * The rows of the slash menu for the templates of the member. With none, one
 * row opens the step that makes the first template. No row shows in the menu
 * of a bare slash.
 */
export function templateCommands(
  templates: readonly { readonly id: string; readonly label: string }[],
  group: string,
  insert: (templateFileId: string) => void,
  openStep: () => void,
): readonly TemplateCommand[] {
  const row = {
    keywords: 'template',
    group,
    quiet: true,
    spec: null,
  } as const;
  if (templates.length === 0)
    return [
      {
        ...row,
        id: `${templateId}none`,
        label: 'Template',
        hint: null,
        after: openStep,
      },
    ];
  return templates.map(({ id, label }) => ({
    ...row,
    id: `${templateId}${id}`,
    label,
    hint: 'Template',
    after: () => insert(id),
  }));
}
