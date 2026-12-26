/** The texts of the confirmation of Sign out. */
import type { WaitingWork } from '../lib/waiting-words.ts';

/** What Sign out found waiting on this device. */
export type Waiting = Exclude<WaitingWork, 'none'>;

/** Work besides the saves of the notes. */
export type Besides = Extract<Waiting, 'shared' | 'image' | 'unkept'>;

/** The text for that work when the question is about something else. */
const alsoWaits: Record<Besides, string> = {
  shared:
    'This is also for an item from another app that is not in a note yet.',
  image: 'This is also for an image that is not in its note yet.',
  unkept:
    'An image is not in its note yet. A sign-out removes it from this device.',
};

/** The text of the confirmation for each state of the waiting saves. */
const questions: Record<Waiting, string> = {
  unsent:
    'Some changes are only on this device. Keep them here for the next sign-in, or remove them now.',
  shared:
    'An item from another app waits on this device and is not in a note yet. Keep it here for your next sign-in, or remove it now.',
  image:
    'An image is not in its note yet. Keep it here for your next sign-in, or remove it now.',
  unkept:
    'An image is not in its note yet. A sign-out removes it from this device.',
  unwritten:
    'This device did not store your last words yet. A sign-out can remove them. Copy them to a safe place first.',
  unknown:
    'This device cannot say what is still waiting to reach the server. Sign out keeps your work on this device.',
};

const signOutLabels: Record<Waiting, string> = {
  unsent: 'Sign out and keep them',
  shared: 'Sign out and keep it',
  image: 'Sign out and keep it',
  unkept: 'Sign out anyway',
  unwritten: 'Sign out anyway',
  unknown: 'Sign out',
};

/** The text after the browser refused to remove a part of the data. */
export const removalRefused =
  'You are signed out, but this browser did not remove all of your data. Try again. If you see this message again, clear the data of this site in the settings of your browser. This also deletes work of other accounts that is only in this browser.';

/** What the confirmation says and offers. */
export function signOutQuestion(
  waiting: Waiting,
  besides: readonly Besides[],
): {
  readonly lines: readonly string[];
  readonly canRemove: boolean;
  readonly losesWork: boolean;
  readonly label: string;
} {
  const canRemove =
    waiting === 'unsent' || waiting === 'shared' || waiting === 'image';
  // Without a choice to remove, only a loss changes what the person decides.
  const others = besides.filter(
    (other) => other !== waiting && (canRemove || other === 'unkept'),
  );
  return {
    lines: [questions[waiting], ...others.map((other) => alsoWaits[other])],
    canRemove,
    losesWork:
      waiting === 'unwritten' ||
      waiting === 'unkept' ||
      besides.includes('unkept'),
    label: signOutLabels[waiting],
  };
}
