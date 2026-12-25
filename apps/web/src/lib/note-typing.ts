/**
 * The words that a person types between a command that opens a note and the
 * moment when its editor takes input.
 *
 * The old note keeps the focus in that time, so without this the words change
 * it. One hidden field takes the keys from the press of the command, and the
 * editor of the note then takes the words. The hold also ends when the person
 * goes to another address, when the note cannot open, and after a time limit.
 * A message then has the words as plain text, and the next New note in the same
 * workspace starts with them.
 */
import { holdTyping, type HeldTyping } from '@tidynotebook/ui';

const openLimitMs = 10_000;

/** After a failure, a pause of this length ends the hold. */
const pauseMs = 700;

/**
 * How long after the command a person can still start to type without a look at
 * the note. A fast device opens the note before the first key.
 */
const firstKeyMs = 1_000;

const oldNoteSelector = '.cm-editor, [data-note-header-title]';
const ownKeysSelector =
  '[role="dialog"], [role="menu"], [role="listbox"], input, textarea, select';

type Place = {
  readonly accountId: string | null;
  readonly workspaceId: string;
};

type Command = Place & {
  /** The same object for each press of one command. */
  readonly owner: object;
  /** Whether the note is new, so it can start with the lost words. */
  readonly isNew: boolean;
};

/** The words of a note that did not open. They can be empty. */
export type LostWords = Place & {
  readonly problem: string;
  readonly words: string;
};

type Hold = Command & {
  readonly typing: HeldTyping;
  readonly startedAt: number;
  /** The address at the press of the command. */
  readonly from: string;
  /** Lost words that this note starts with. */
  readonly before: string;
  /** The note that gets the words, or null while it is not made yet. */
  fileId: string | null;
  /** Why the note does not open. */
  problem: string | null;
  /** The note is open, so the person can go anywhere in it. */
  isShown: boolean;
  timer?: ReturnType<typeof setTimeout>;
};

/** What a command does with its hold. */
export type NoteTyping = {
  /** Names the note. The answer is false when another command took over. */
  readonly opens: (fileId: string) => boolean;
  readonly failed: (problem: string) => void;
};

/** What an editor does with the words that wait for it. */
export type NoteWords = {
  readonly field: HTMLElement;
  /** Waits until no input method is in the middle of a word. */
  readonly settled: () => Promise<void>;
  /** Whether the person still types there, and in no other control. */
  readonly hasFocus: () => boolean;
  /**
   * The note is open and has no words yet. The answer is how long a first key
   * can still come from a person who did not see the note.
   */
  readonly firstKeyMs: () => number;
  readonly take: () => string;
  readonly refuse: (problem: string) => void;
};

let hold: Hold | null = null;
/** The last hold that started. It can have ended. */
let latest: Hold | null = null;
let lost: readonly LostWords[] = [];
const listeners = new Set<() => void>();

const wordsOf = ({ before, typing }: Hold): string =>
  `${before}${typing.field.value}`;

const isBlank = (words: string): boolean => words.trim() === '';

const isIn = (place: Place, other: Place): boolean =>
  place.accountId === other.accountId &&
  place.workspaceId === other.workspaceId;

function changed(): void {
  for (const listener of listeners) listener();
}

function keepFocus(): void {
  if (hold === null || hold.isShown) return;
  const active = document.activeElement;
  if (
    active !== null &&
    active.closest(oldNoteSelector) === null &&
    active.closest(ownKeysSelector) !== null
  )
    return;
  hold.typing.focus();
}

/** A click on plain text gives the focus to nothing, with no `focusin`. */
function keepFocusOnClick({ relatedTarget }: FocusEvent): void {
  if (relatedTarget !== null) return;
  keepFocus();
  // Safari puts the caret at the place of the click after this event.
  setTimeout(() => {
    const field = hold?.typing.field;
    if (field === undefined || document.activeElement !== field) return;
    field.setSelectionRange(field.value.length, field.value.length);
  }, 0);
}

function warnBeforeLeaving(event: BeforeUnloadEvent): void {
  if (noteWordsWait()) event.preventDefault();
}

function endHold(): string {
  if (hold === null) return '';
  const ended = hold;
  hold = null;
  clearTimeout(ended.timer);
  document.removeEventListener('focusin', keepFocus);
  document.removeEventListener('focusout', keepFocusOnClick);
  window.removeEventListener('popstate', leaveNoteTyping);
  window.removeEventListener('beforeunload', warnBeforeLeaving);
  // Without this, the end of the hold gives the focus to the old note.
  ended.typing.field.blur();
  ended.typing.end();
  changed();
  return wordsOf(ended);
}

function lose(problem: string): void {
  if (hold === null) return;
  const { accountId, workspaceId } = hold;
  const words = endHold();
  lost = [...lost, { accountId, workspaceId, problem, words }];
  changed();
}

/** A person who still types goes on until the first pause. */
function fail(failed: Hold, problem: string): void {
  if (hold !== failed) return;
  failed.problem = problem;
  clearTimeout(failed.timer);
  failed.timer = setTimeout(() => lose(problem), pauseMs);
}

/**
 * Ends the hold when the person went to another address. The address of the
 * browser counts, because the page of an address can show later.
 */
export function leaveNoteTyping(): void {
  if (hold === null) return;
  const { pathname } = window.location;
  const { fileId, from } = hold;
  if (fileId === null ? pathname !== from : !pathname.endsWith(fileId))
    stopNoteTyping();
}

/** Ends the hold. A message shows its words. */
export function stopNoteTyping(): void {
  if (hold === null) return;
  if (isBlank(wordsOf(hold))) endHold();
  else lose('The note is not open.');
}

/**
 * Takes the keys of the person for the note that a command opens. The answer is
 * null while the same command already opens a note: the words go on there.
 */
export function holdNoteTyping(command: Command): NoteTyping | null {
  if (hold !== null) {
    if (
      hold.owner === command.owner &&
      hold.problem === null &&
      isIn(hold, command)
    ) {
      hold.typing.focus();
      return null;
    }
    stopNoteTyping();
  }
  const mine = lost.filter(
    (words) => isIn(words, command) && (command.isNew || isBlank(words.words)),
  );
  lost = lost.filter((words) => !mine.includes(words));
  const next: Hold = {
    ...command,
    typing: holdTyping('Note text', () => {}, document.body, 'textarea'),
    startedAt: performance.now(),
    from: window.location.pathname,
    before: mine
      .filter(({ words }) => !isBlank(words))
      .map(({ words }) => `${words}\n`)
      .join(''),
    fileId: null,
    problem: null,
    isShown: false,
  };
  const startLimit = (): void => {
    clearTimeout(next.timer);
    next.timer = setTimeout(
      () => fail(next, 'The note did not open yet.'),
      openLimitMs,
    );
  };
  const field: HTMLElement = next.typing.field;
  field.addEventListener('input', () => {
    if (next.problem !== null) fail(next, next.problem);
    changed();
  });
  hold = next;
  latest = next;
  startLimit();
  document.addEventListener('focusin', keepFocus);
  document.addEventListener('focusout', keepFocusOnClick);
  window.addEventListener('popstate', leaveNoteTyping);
  window.addEventListener('beforeunload', warnBeforeLeaving);
  changed();
  return {
    opens: (fileId) => {
      if (latest !== next) return false;
      if (hold !== next) return true;
      next.fileId = fileId;
      next.problem = null;
      startLimit();
      changed();
      return true;
    },
    failed: (problem) => {
      if (next.fileId === null) fail(next, problem);
    },
  };
}

/** The words that wait for one note, or null. */
export function noteWordsFor(fileId: string): NoteWords | null {
  if (hold?.fileId !== fileId) return null;
  const waiting = hold;
  const { typing } = waiting;
  return {
    field: typing.field,
    settled: typing.settled,
    hasFocus: () => document.activeElement === typing.field,
    firstKeyMs: () => {
      waiting.isShown = true;
      return wordsOf(waiting) === ''
        ? waiting.startedAt + firstKeyMs - performance.now()
        : 0;
    },
    take: () => (hold === waiting ? endHold() : ''),
    refuse: (problem) => {
      if (hold === waiting && isBlank(wordsOf(waiting))) endHold();
      else fail(waiting, problem);
    },
  };
}

/** Whether a command opens a note now. */
export const opensNote = (): boolean => hold !== null;

/** The answer says whether no other command that opens a note came after this. */
export function noLaterNoteCommand(): () => boolean {
  const last = latest;
  return () => latest === last;
}

/** Whether words wait that no note has. */
export const noteWordsWait = (): boolean =>
  (hold !== null && !isBlank(wordsOf(hold))) ||
  lost.some(({ words }) => !isBlank(words));

/** Hears each change of the words that wait. */
export function onNoteTyping(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The lost words of this workspace, and then those of another one. */
export function lostWords(place: Place): LostWords | null {
  const own = lost.filter(({ accountId }) => accountId === place.accountId);
  return own.find((words) => isIn(words, place)) ?? own[0] ?? null;
}

export function dropLostWords(words: LostWords): void {
  lost = lost.filter((other) => other !== words);
  changed();
}

/** Drops the words of each other account of this tab. */
export function keepLostWordsOf(accountId: string | null): void {
  if (hold !== null && hold.accountId !== accountId) endHold();
  lost = lost.filter((words) => words.accountId === accountId);
  changed();
}
