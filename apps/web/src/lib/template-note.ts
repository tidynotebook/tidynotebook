/**
 * The preview of a note from a template.
 *
 * The preview fills the template with the same fill that creation runs
 * (`newNoteTemplateText`). The rules are pure, so `template-note.test.ts`
 * states them without a browser.
 */
import { fillTemplate } from '@tidynotebook/core';
import { cleanNoteBaseName } from './note-name.ts';
import { templateContextAt } from './templates.ts';

/**
 * The text of a new note from a template, as its preview shows it: the same
 * fill that creation runs, with the typed name as the title.
 */
export function templatePreviewText(
  template: string,
  name: string,
  instant: Date,
): string {
  return fillTemplate(
    template,
    templateContextAt(instant, cleanNoteBaseName(name)),
  );
}

/** Values of known placeholders, including custom date formats, for preview marks. */
export function templatePreviewHighlights(
  template: string,
  name: string,
  instant: Date,
): readonly string[] {
  return Array.from(template.matchAll(/\{\{[^{}]*\}\}/g), ([placeholder]) => {
    const value = templatePreviewText(placeholder, name, instant);
    return value === placeholder ? '' : value;
  }).filter((value) => value !== '');
}
