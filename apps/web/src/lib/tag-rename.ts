/**
 * The rename of a tag: its words, the sum of its preview and its steps.
 *
 * The server changes the notes in steps, and a step starts only when a client
 * asks for it. So an open page must send the steps, and a page that closes
 * leaves a rename that any page can complete or undo.
 */
import { readTag, tagKey } from '@tidynotebook/markdown';
import type {
  TagRename,
  TagRenameExample,
  TagRenameNote,
  TagRenamePreview,
  TagRenameReason,
} from '@tidynotebook/api-client';
import { noteCount } from './tags.ts';

export type RenameAction = 'rename' | 'undo';

const reasons: Readonly<Record<TagRenameReason, string>> = {
  'too-long': 'A tag in this note would be too long.',
  unclear: 'The new name does not work as a tag at its place in this note.',
  'front-matter':
    'The properties of this note have a form that the app cannot change.',
  'too-many': 'This note has the tag in too many places.',
  'in-trash': 'This note is in Trash.',
  edited: 'Somebody changed the tag in this note after the rename.',
  busy: 'Somebody changed this note at the same time.',
  refused: 'The workspace did not accept the changed note.',
};

const isOneCharacter = (name: string): boolean => /^.$/u.test(name);

/** Why a note, or a part of it, stays as it is in a rename of these names. */
export const reasonText = (
  reason: TagRenameReason,
  { from, to }: Pick<TagRename, 'from' | 'to'>,
): string =>
  reason === 'front-matter' && (isOneCharacter(from) || isOneCharacter(to))
    ? 'This note has the tag in its properties. The app cannot change a tag there from or to a name of one character. Open the note and change the tag there.'
    : reasons[reason];

/** Whether a rename has notes left. A workspace has one such rename at most. */
export const isOpen = ({ state }: TagRename): boolean =>
  state === 'renaming' || state === 'undoing';

export const actionOf = ({ state }: TagRename): RenameAction =>
  state === 'undoing' || state === 'undone' ? 'undo' : 'rename';

/** Whether the rename is about this tag, by its old or its new name. */
export const namesTag = (rename: TagRename, key: string): boolean =>
  tagKey(rename.from) === key || tagKey(rename.to) === key;

/** The notes that are done, and all notes, of the action that runs. */
export function progressOf(rename: TagRename): {
  readonly done: number;
  readonly all: number;
} {
  const { waiting, renamed, kept, undone, notUndone } = rename;
  return actionOf(rename) === 'undo'
    ? { done: undone + notUndone, all: renamed + undone + notUndone }
    : { done: renamed + kept, all: waiting + renamed + kept };
}

export function progressText(rename: TagRename): string {
  const { done, all } = progressOf(rename);
  return `${done.toLocaleString('en')} of ${noteCount(all)}`;
}

/** The day and the time until which the undo works, on the clock here. */
export function undoUntilText(undoUntil: string, timeZone?: string): string {
  const part = (options: Intl.DateTimeFormatOptions): string =>
    new Intl.DateTimeFormat('en-GB', {
      ...options,
      ...(timeZone === undefined ? {} : { timeZone }),
    }).format(new Date(undoUntil));
  return `${part({ day: 'numeric', month: 'long' })}, ${part({ hour: '2-digit', minute: '2-digit' })}`;
}

const haveText = (count: number): string =>
  count === 1 ? '1 note has' : `${count.toLocaleString('en')} notes have`;

/** What happened, or what happens now, in one or two sentences. */
export function renameText(rename: TagRename, working: boolean): string {
  const { from, to, renamed, undone, notUndone } = rename;
  switch (rename.state) {
    case 'renaming':
      return working
        ? `Renaming #${from} to #${to}. Keep the app open until this is complete.`
        : `The rename of #${from} to #${to} is not complete.`;
    case 'undoing':
      return working
        ? `Changing #${to} back to #${from}. Keep the app open until this is complete.`
        : `The undo of the rename of #${from} to #${to} is not complete.`;
    case 'renamed':
      return `${haveText(renamed)} #${to} in place of #${from}.`;
    case 'undone':
      return notUndone === 0
        ? `${haveText(undone)} #${from} again.`
        : `${haveText(undone)} #${from} again. ${noteCount(notUndone)} ${notUndone === 1 ? 'was' : 'were'} not changed back.`;
  }
}

/** What is wrong with a new name, or `null` for a name that can be used. */
export function newNameProblem(from: string, text: string): string | null {
  const name = readTag(text);
  if (name === null)
    return 'Use letters, digits, - and _. Put / between two levels.';
  return name.name === from ? 'Write a different name.' : null;
}

export type PreviewSum = {
  /** The notes that the rename reads, known from the first page. */
  readonly all: number;
  readonly read: number;
  readonly notes: number;
  readonly places: number;
  readonly exists: boolean;
  readonly notesToRead: number;
  /** The storage that the rename and its undo need, when there is no room. */
  readonly missingBytes: number | null;
  readonly examples: readonly TagRenameExample[];
  readonly exceptions: readonly TagRenameNote[];
  readonly complete: boolean;
};

const mostExamples = 3;

export function addPreview(
  sum: PreviewSum | null,
  page: TagRenamePreview,
): PreviewSum {
  const read = (sum?.read ?? 0) + page.read;
  return {
    all: read + page.left,
    read,
    notes: (sum?.notes ?? 0) + page.notes,
    places: (sum?.places ?? 0) + page.places,
    exists: (sum?.exists ?? false) || page.exists,
    notesToRead: page.notesToRead,
    missingBytes:
      page.enoughStorage === false
        ? page.storageBytes
        : (sum?.missingBytes ?? null),
    examples: [...(sum?.examples ?? []), ...page.examples].slice(
      0,
      mostExamples,
    ),
    exceptions: [...(sum?.exceptions ?? []), ...page.exceptions],
    complete: page.nextCursor === null,
  };
}

export type StepAnswer =
  | { readonly kind: 'rename'; readonly rename: TagRename }
  /** A failure that can go away, such as a lost connection. */
  | { readonly kind: 'later' }
  | { readonly kind: 'refused'; readonly message: string };

export type StepPorts = {
  readonly step: (action: RenameAction) => Promise<StepAnswer>;
  /** What the person wants now. An undo can come while a rename runs. */
  readonly wanted: () => RenameAction;
  readonly show: (rename: TagRename) => void;
  readonly wait: (ms: number) => Promise<void>;
};

const firstWaitMs = 1000;
const mostFailures = 6;

/**
 * Sends steps until no note is left, and gives the sentence of a failure or
 * `null`. After a failure that can go away it waits, two times longer each
 * time, and then stops: the rename stays where it is.
 */
export async function runSteps({
  step,
  wanted,
  show,
  wait,
}: StepPorts): Promise<string | null> {
  let failures = 0;
  for (;;) {
    const action = wanted();
    const answer = await step(action);
    if (answer.kind === 'refused') return answer.message;
    if (answer.kind === 'later') {
      failures += 1;
      if (failures === mostFailures)
        return 'The connection stopped. The notes that are done stay as they are.';
      await wait(firstWaitMs * 2 ** (failures - 1));
      continue;
    }
    failures = 0;
    show(answer.rename);
    if (!isOpen(answer.rename) && wanted() === action) return null;
  }
}
