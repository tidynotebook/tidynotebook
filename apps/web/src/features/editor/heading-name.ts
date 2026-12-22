/**
 * The name that the open note takes from its first heading (record 0163).
 *
 * `headingStep` of `lib/note-auto-name.ts` decides each boundary. This module
 * holds what the rule needs across versions: the heading that the note had
 * when the editor last read its name. The daily note layout of the member
 * keeps the date of a daily note (record 0099). The editor asks for a new path
 * at the boundary of a version, so one version holds the new heading and the
 * new name.
 */
import {
  headingNameOf,
  headingStep,
  type HeadingStepInput,
} from '../../lib/note-auto-name.ts';

/** What the editor tells the rule at one boundary of a version. */
export type HeadingMoment = Omit<HeadingStepInput, 'lastHeading'>;

/** What the editor asks of the heading of the open note. */
export type HeadingName = {
  /** The path the note takes at this version, or `null` to keep its path. */
  readonly next: (moment: HeadingMoment) => string | null;
  /** Reads the heading again after the editor took a name from the store. */
  readonly adopt: (text: string) => void;
};

/** The heading name rule of the note that opened with `initialText`. */
export function createHeadingName(initialText: string): HeadingName {
  let lastHeading = headingNameOf(initialText);
  return {
    next: (moment) => {
      const step = headingStep({ ...moment, lastHeading });
      lastHeading = step.lastHeading;
      return step.path;
    },
    adopt: (text) => {
      lastHeading = headingNameOf(text);
    },
  };
}
