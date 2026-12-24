/** The properties at the start of a note that comes from another app. */
import { readTag } from '@tidynotebook/markdown';

/** The day in the time zone of the person, as the other app showed it. */
export function localDay(milliseconds: number): string {
  const date = new Date(milliseconds);
  if (!(milliseconds > 0) || Number.isNaN(date.getTime())) return '';
  const two = (value: number) => String(value).padStart(2, '0');
  return `${String(date.getFullYear())}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
}

/** The YAML of the facts of a note, or an empty text for none. */
export function noteProperties({
  labels,
  created,
  edited = '',
  pinned = false,
  source = '',
}: {
  readonly labels: readonly string[];
  readonly created: string;
  readonly edited?: string;
  readonly pinned?: boolean;
  /** The address of the page that the note shows. */
  readonly source?: string;
}): string {
  const tags = labels
    .map((label) => label.trim())
    .filter((label) => label !== '')
    .map(
      (label) =>
        readTag(label.replace(/\s+/g, '-'))?.name ?? JSON.stringify(label),
    );
  const lines = [
    ...(tags.length === 0 ? [] : ['tags:', ...tags.map((tag) => `  - ${tag}`)]),
    ...(created === '' ? [] : [`created: ${created}`]),
    ...(edited === '' ? [] : [`edited: ${edited}`]),
    ...(pinned ? ['pinned: true'] : []),
    ...(source === '' ? [] : [`source: ${JSON.stringify(source)}`]),
  ];
  return lines.length === 0 ? '' : `---\n${lines.join('\n')}\n---\n\n`;
}
