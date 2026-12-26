/** What the dialog says while an import runs. */
import { formatBytes } from '../../lib/byte-words.ts';
import type { ImportState } from './use-import.ts';

type Running = Extract<ImportState, { step: 'running' }>;

/**
 * The words of a running import, and how much of its step is done.
 *
 * The server confirms a whole part of the files at a time, and most imports
 * have one part. Before the first answer the amount is not known, so `percent`
 * is `null` and the words give the size.
 */
export function runningLine({
  phase,
  done,
  total,
}: Pick<Running, 'phase' | 'done' | 'total'>): {
  readonly text: string;
  readonly percent: number | null;
} {
  const percent = total === 0 ? 0 : Math.floor((done / total) * 100);
  switch (phase) {
    case 'prepare':
      return {
        text:
          total === 0
            ? 'Reading the files'
            : `Reading the files: ${String(done)} of ${String(total)}`,
        percent,
      };
    case 'send':
      return done === 0
        ? {
            text: `Sending ${formatBytes(total)}. This can take a few minutes.`,
            percent: null,
          }
        : { text: `Sending the files: ${String(percent)}%`, percent };
    case 'store':
      return {
        text: 'The server stores the notes. This can take a few minutes.',
        percent: null,
      };
    case 'tasks':
      return {
        text: `Adding the tasks: ${String(done)} of ${String(total)}`,
        percent,
      };
    case 'stop':
      return { text: 'Stopping the import', percent: null };
  }
}
