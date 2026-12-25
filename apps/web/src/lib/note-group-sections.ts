import type { PageSection } from '@tidynotebook/ui';
import type { NoteGroup } from './note-groups.ts';

/**
 * The identifier of the heading of one group of All notes.
 *
 * The label is a phrase, for example `Earlier this week`, and an identifier
 * holds no space, so the words join with a hyphen.
 */
export function noteGroupHeadingId(label: string): string {
  return `group-${label.trim().toLowerCase().split(/\s+/).join('-')}`;
}

/** The sections of All notes: one for each group, in page order. */
export function noteGroupSections(
  groups: readonly NoteGroup[],
): readonly PageSection[] {
  return groups.map((group) => ({
    id: noteGroupHeadingId(group.label),
    title: group.label,
  }));
}
