import type { OutlineHeading } from '@tidynotebook/editor';
import { headingLinkPrefix, headingLinks } from '@tidynotebook/markdown';

export function headingLinkPosition(
  fragment: string,
  headings: readonly OutlineHeading[],
): number | null {
  if (!fragment.startsWith(headingLinkPrefix)) return null;
  return (
    headingLinks(headings).find((entry) => entry.fragment === fragment)?.heading
      .from ?? 0
  );
}
