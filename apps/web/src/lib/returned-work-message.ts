import type { ReturnedWork } from './returned-notes.ts';

const counted = (count: number, name: string): string =>
  `${String(count)} ${name}${count === 1 ? '' : 's'}`;

const keptMessage = (kept: number): string =>
  kept === 0
    ? ''
    : kept === 1
      ? '1 task is only on this device. It is in Needs attention.'
      : `${String(kept)} tasks are only on this device. They are in Needs attention.`;

export function returnedWorkMessage(work: ReturnedWork): string {
  const { notes, tasks, kept } = work;
  if (notes + tasks === 0) return keptMessage(kept);
  const names = [
    ...(notes > 0 ? [counted(notes, 'note')] : []),
    ...(tasks > 0 ? [counted(tasks, 'task')] : []),
  ].join(' and ');
  const refused =
    notes > 0
      ? ' If the server refuses a note, its text is in Needs attention.'
      : '';
  return `The server did not have the newest state of ${names}. This device sends ${notes + tasks === 1 ? 'it' : 'them'} again.${refused}${kept > 0 ? ' ' : ''}${keptMessage(kept)}`;
}
