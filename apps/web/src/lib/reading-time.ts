import { createViewSwitch } from './view-switch.ts';

/** The words that most people read in one minute. */
const wordsPerMinute = 230;

/** Whether the word count of a note also states how long it takes to read. */
export const readingTimeShown = createViewSwitch(
  'notesapp.reading-time',
  () => localStorage,
);

/** The end of the word count of a note, or nothing for a short note. */
export function readingTime(words: number): string {
  const minutes = Math.round(words / wordsPerMinute);
  return minutes < 1 ? '' : `, ${String(minutes)} min read`;
}
