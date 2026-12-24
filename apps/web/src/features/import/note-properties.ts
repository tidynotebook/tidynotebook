/** The properties at the start of a note that comes from another app. */
import { readTag } from '@tidynotebook/markdown';

/** The YAML of the labels and of the day, or an empty text for none. */
export function noteProperties(labels: readonly string[], day: string): string {
  const tags = labels
    .map((label) => label.trim())
    .filter((label) => label !== '')
    .map(
      (label) =>
        readTag(label.replace(/\s+/g, '-'))?.name ?? JSON.stringify(label),
    );
  const lines = [
    ...(tags.length === 0 ? [] : ['tags:', ...tags.map((tag) => `  - ${tag}`)]),
    ...(day === '' ? [] : [`created: ${day}`]),
  ];
  return lines.length === 0 ? '' : `---\n${lines.join('\n')}\n---\n\n`;
}
