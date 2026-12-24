/**
 * Whether a workspace has tags, as this device knows it.
 *
 * The sidebar shows its row for the tags only in a workspace that has some,
 * and a start must not read each note to decide it. The device keeps the
 * answer. A "no" holds for one day: a change that no open page saw, such as
 * one before a crash, then shows on the next day.
 */
export type TagKnowledge = 'yes' | 'no' | 'unknown';

const dayOf = (now: number): string => new Date(now).toISOString().slice(0, 10);

export function encodeTagKnowledge(hasTags: boolean, now: number): string {
  return hasTags ? 'yes' : `no ${dayOf(now)}`;
}

export function decodeTagKnowledge(
  stored: string | null,
  now: number,
): TagKnowledge {
  if (stored === 'yes') return 'yes';
  return stored === `no ${dayOf(now)}` ? 'no' : 'unknown';
}
