/** The words about images that are not in their notes. */
import type { WaitingImage } from './image-jobs.ts';

/** The most file names in one message. */
const nameLimit = 3;

/** The files as the start of a sentence, for example `“a.png” and “b.png” are`. */
function filesAre(names: readonly string[]): string {
  const shown = names.slice(0, nameLimit).map((name) => `“${name}”`);
  const rest = names.length - shown.length;
  if (rest > 0) shown.push(`${String(rest)} more`);
  const last = shown.pop() ?? '';
  return shown.length === 0
    ? `${last} is`
    : `${shown.join(', ')} and ${last} are`;
}

const onlyHere =
  ' This device could not store the file, so keep this page open.';

export type MissingImages = {
  readonly ids: readonly string[];
  readonly message: string;
  readonly canRetry: boolean;
};

/** One message for the failed images of one note with one cause. */
export function missingImages(
  images: readonly WaitingImage[],
  inNote: boolean,
): readonly MissingImages[] {
  const failed = images.filter(({ state }) => state === 'failed');
  const groups = Map.groupBy(failed, ({ note, problem, canRetry, isKept }) =>
    JSON.stringify([
      note.workspaceId,
      note.fileId,
      problem,
      canRetry,
      canRetry && isKept,
    ]),
  );
  return [...groups.values()].flatMap((group) => {
    const [first] = group;
    if (first === undefined) return [];
    const where = inNote ? 'this note' : `the note “${first.note.name}”`;
    const files = filesAre(group.map(({ fileName }) => fileName));
    return {
      ids: group.map(({ id }) => id),
      message: `${files} not in ${where}. ${first.problem}${first.canRetry && !first.isKept ? onlyHere : ''}`,
      canRetry: first.canRetry,
    };
  });
}
