import type { OutlineHeading } from '@tidynotebook/editor';

const prefix = '#heading-';

function headingKey(heading: OutlineHeading): string {
  const text = heading.text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\p{P}\p{Z}\s]+/gu, ' ')
    .trim();
  let hash = 2166136261;
  for (let index = 0; index < text.length; index++)
    hash = Math.imul(hash ^ text.charCodeAt(index), 16777619);
  return String(heading.level) + '-' + (hash >>> 0).toString(36);
}

export function headingLinks(headings: readonly OutlineHeading[]) {
  const occurrences = new Map<string, number>();
  return headings.map((heading) => {
    const key = headingKey(heading);
    const occurrence = (occurrences.get(key) ?? 0) + 1;
    occurrences.set(key, occurrence);
    return { heading, fragment: prefix + key + '-' + String(occurrence) };
  });
}

export function headingLinkPosition(
  fragment: string,
  headings: readonly OutlineHeading[],
): number | null {
  if (!fragment.startsWith(prefix)) return null;
  return (
    headingLinks(headings).find((entry) => entry.fragment === fragment)?.heading
      .from ?? 0
  );
}
