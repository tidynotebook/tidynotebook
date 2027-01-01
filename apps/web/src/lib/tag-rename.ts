/**
 * The rename of a tag: its words, the sum of its preview and its steps.
 *
 * The server changes the notes in steps, and a step starts only when a client
 * asks for it. So an open page must send the steps, and a page that closes
 * leaves a rename that any page can complete or undo.
 */
import {
  readTag,
  tagKey,
  tagMaxLength,
  tagWithin,
} from '@tidynotebook/markdown';
import type {
  TagRename,
  TagRenameExample,
  TagRenameNote,
  TagRenamePreview,
  TagRenameReason,
} from '@tidynotebook/api-client';
import { noteCount } from './note-count.ts';

export type RenameAction = 'rename' | 'undo';

const reasons: Readonly<Record<TagRenameReason, string>> = {
  'too-long': 'A tag in this note would be too long.',
  unclear: 'The new name does not work as a tag at its place in this note.',
  'front-matter':
    'The properties of this note have a form that the app cannot change.',
  'too-many': 'This note has the tag in too many places.',
  'in-trash': 'This note is in Trash.',
  changed:
    'This note changed after the rename, so the app cannot put the old tag back.',
  busy: 'Somebody changed this note at the same time.',
  'read-only':
    'An app did this rename, and apps can only read the folder of this note.',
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

/** Who sends the steps now: this page, another device, or nobody. */
export type RenameWorker = 'here' | 'other' | 'nobody';

const keepOpen = (worker: RenameWorker): string =>
  worker === 'here' ? ' Keep the app open until this is complete.' : '';

/** What happened, or what happens now, in one or two sentences. */
export function renameText(rename: TagRename, worker: RenameWorker): string {
  const { from, to, renamed, undone, notUndone } = rename;
  switch (rename.state) {
    case 'renaming':
      return worker !== 'nobody'
        ? `Renaming #${from} to #${to}.${keepOpen(worker)}`
        : `The rename of #${from} to #${to} is not complete.`;
    case 'undoing':
      return worker !== 'nobody'
        ? `Changing #${to} back to #${from}.${keepOpen(worker)}`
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
  const tag = readTag(text);
  if (tag !== null) return tag.name === from ? 'Write a different name.' : null;
  const name = text.trim().replace(/^#/, '').normalize('NFC');
  if (name.length > tagMaxLength)
    return `A tag can have ${tagMaxLength} characters at most.`;
  return /^[\p{N}_/-]+$/u.test(name) || /^[\da-f]+$/i.test(name)
    ? 'A tag needs a letter, and it cannot be a colour code.'
    : 'Use letters, digits, - and _. Put / between two levels.';
}

export type PreviewSum = {
  /** The notes that the rename reads, known from the first page. */
  readonly all: number;
  readonly read: number;
  readonly notes: number;
  readonly places: number;
  readonly exists: boolean;
  readonly notesToRead: number;
  /** Whether the storage has room for the rename and its undo. */
  readonly enoughStorage: boolean;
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
    enoughStorage: page.enoughStorage ?? sum?.enoughStorage ?? true,
    examples: [...(sum?.examples ?? []), ...page.examples].slice(
      0,
      mostExamples,
    ),
    exceptions: [...(sum?.exceptions ?? []), ...page.exceptions],
    complete: page.nextCursor === null,
  };
}

/**
 * What a person must know when notes have the new tag already. The same tag in
 * another spelling, or a tag below the old one, needs no sentence. A tag above
 * the old one always exists, so the server cannot tell whether a note has it.
 */
export function joinText(
  sum: PreviewSum,
  from: string,
  to: string,
): string | null {
  if (!sum.exists || tagWithin(tagKey(to), tagKey(from))) return null;
  return tagWithin(tagKey(from), tagKey(to))
    ? `Some notes can have #${to} already. An undo changes only the tags of this rename.`
    : `#${to} exists already. The two tags become one, and an undo separates them again.`;
}

const moreStorage =
  'The owner of this workspace can delete items from Trash permanently, or get more storage.';

export const noRoomText = `There is not enough storage for this rename and its undo. ${moreStorage}`;

const storageCodes: ReadonlySet<string> = new Set([
  'quota_exceeded',
  'managed_quota_exceeded',
  'tag_rename_storage',
]);

/** The sentences that a rename needs in place of the general ones. */
export function renameProblemText(
  code: string | null,
  status: number | null,
  started: boolean,
): string | null {
  if (code === 'route_not_found')
    return 'The server cannot do this yet. Try again later.';
  if (code !== null && storageCodes.has(code))
    return started
      ? `There is not enough storage to go on. ${moreStorage} Then select Continue.`
      : noRoomText;
  return status === null || status === 0
    ? 'The server could not be reached. Try again.'
    : null;
}

const readAgainMs = 5000;
const mostReadAgainMs = 60_000;

/** The time to the next read of a rename that did not move in `still` reads. */
export const readAgainIn = (still: number): number =>
  Math.min(readAgainMs * 2 ** still, mostReadAgainMs);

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

/** The rest after a step that changed no note. */
const stillMs = 1000;
const firstWaitMs = 1000;
const mostFailures = 6;

/**
 * Sends steps until no note is left, and gives the sentence of a failure or
 * `null`. After a failure that can go away it waits, two times longer each
 * time, and then stops: the rename stays where it is. When another device undoes
 * the rename, the steps end here, because they do not fit any more.
 */
export async function runSteps({
  step,
  wanted,
  show,
  wait,
}: StepPorts): Promise<string | null> {
  let failures = 0;
  let last = '';
  let before = wanted();
  for (;;) {
    const action = wanted();
    if (action !== before) failures = 0;
    before = action;
    const answer = await step(action);
    const changed = wanted() !== action;
    if (answer.kind === 'rename') show(answer.rename);
    if (changed) continue;
    if (answer.kind === 'refused') return answer.message;
    if (answer.kind === 'later') {
      failures += 1;
      if (failures === mostFailures)
        return 'The connection stopped. The notes that are done stay as they are.';
      await wait(firstWaitMs * 2 ** (failures - 1));
      continue;
    }
    failures = 0;
    const { rename } = answer;
    if (!isOpen(rename) || actionOf(rename) !== action) return null;
    const progress = progressText(rename);
    if (progress === last) await wait(stillMs);
    last = progress;
  }
}
