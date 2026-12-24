/**
 * Whether a workspace has tags, as this device knows it.
 *
 * The sidebar shows its row for the tags only in a workspace that has some,
 * and a start must not read each note to decide it. The device keeps the
 * answer. A "no" holds until a note changes, and for one day at most, because
 * no open page can see some changes.
 */
export type TagKnowledge = 'yes' | 'no' | 'unknown';

const dayOf = (now: number): string => new Date(now).toISOString().slice(0, 10);

export function encodeTagKnowledge(
  knowledge: TagKnowledge,
  now: number,
): string {
  return knowledge === 'no' ? `no ${dayOf(now)}` : knowledge;
}

export function decodeTagKnowledge(
  stored: string | null,
  now: number,
): TagKnowledge {
  if (stored === 'yes') return 'yes';
  return stored === `no ${dayOf(now)}` ? 'no' : 'unknown';
}
