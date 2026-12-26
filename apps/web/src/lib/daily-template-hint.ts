import { dailyNoteDate, type DailyNoteSettings } from '@tidynotebook/core';

export const dailyTemplateHint = 'daily-template';

/** With so many daily notes, a person does the same work each day. */
const enoughDays = 3;

/**
 * Whether a person has daily notes and no template for them. A template that
 * is chosen and gone counts as chosen, because the person knows the setting.
 */
export function wantsDailyTemplate(
  notes: readonly { readonly path: string }[],
  settings: DailyNoteSettings,
): boolean {
  if (settings.templateFileId !== null) return false;
  let days = 0;
  return notes.some(
    ({ path }) =>
      dailyNoteDate(path, settings) !== null && ++days === enoughDays,
  );
}
