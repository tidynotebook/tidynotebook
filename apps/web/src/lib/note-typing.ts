/**
 * The words that a person types between a command that opens a note and the
 * moment when its editor takes input.
 *
 * The old note keeps the focus in that time, so without this the words change
 * it. A hidden field takes the keys from the press of the command. The editor
 * of the note then takes the words. When no note opens, a message shows them,
 * and the next note that a command opens gets them.
 */
import { holdTyping, type HeldTyping } from '@tidynotebook/ui';

/** How long the words wait for the editor of a note that is made. */
const openLimitMs = 30_000;

/**
 * How long after the command a person can still start to type without a look at
 * the note. A fast device opens the note before the first key.
 */
const firstKeyMs = 1_000;

const oldNoteSelector = '.cm-editor, [data-note-header-title]';
const ownKeysSelector =
  '[role="dialog"], [role="menu"], [role="listbox"], input, textarea, select';

type Opening = {
  readonly accountId: string | null;
  readonly typing: HeldTyping;
  readonly startedAt: number;
  /** Words from an opening that failed before this one. */
  before: string;
  /** How many commands wait for this note. */
  commands: number;
  /** The note that gets the words, or none while it is not made yet. */
  fileId: string | null;
  problem: string | null;
  /** The note is open, so the person can go anywhere in it. */
  isShown: boolean;
  limit: ReturnType<typeof setTimeout> | undefined;
};

/** The words of a note that did not open. */
export type StrandedWords = {
  readonly problem: string;
  readonly words: string;
};

/** What a command does with its opening. */
export type NoteTyping = {
  /** Settles when no earlier note waits for its words. */
  readonly ready: () => Promise<void>;
  readonly opens: (fileId: string) => void;
  readonly failed: (problem: string) => void;
};

/** What an editor does with the words that wait for it. */
export type NoteWords = {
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

/** The openings that hold words. The last one takes the keys. */
let openings: readonly Opening[] = [];
let stranded: StrandedWords | null = null;
const listeners = new Set<() => void>();

const wordsOf = ({ before, typing }: Opening): string =>
  `${before}${typing.field.value}`;

function changed(): void {
  const last = openings.at(-1);
  const words = last === undefined ? '' : wordsOf(last);
  stranded =
    last == null || last.problem === null || words.trim() === ''
      ? null
      : { problem: last.problem, words };
  for (const listener of listeners) listener();
}

function keepFocus({ target }: FocusEvent): void {
  const last = openings.at(-1);
  if (last === undefined || last.problem !== null || last.isShown) return;
  if (!(target instanceof Element) || target === last.typing.field) return;
  if (
    target.closest(oldNoteSelector) === null &&
    target.closest(ownKeysSelector)
  )
    return;
  last.typing.focus();
}

function warnBeforeLeaving(event: BeforeUnloadEvent): void {
  if (openings.some((opening) => wordsOf(opening).trim() !== ''))
    event.preventDefault();
}

function setOpenings(next: readonly Opening[]): void {
  if (openings.length === 0 && next.length > 0) {
    document.addEventListener('focusin', keepFocus);
    window.addEventListener('beforeunload', warnBeforeLeaving);
  }
  if (openings.length > 0 && next.length === 0) {
    document.removeEventListener('focusin', keepFocus);
    window.removeEventListener('beforeunload', warnBeforeLeaving);
  }
  openings = next;
  changed();
}

function end(opening: Opening): string {
  // The field gives the focus back, and no opening must take it again then.
  clearTimeout(opening.limit);
  setOpenings(openings.filter((other) => other !== opening));
  opening.typing.end();
  return wordsOf(opening);
}

/** Keeps the words of a note that did not open. The field still has the keys. */
function fail(opening: Opening, problem: string): void {
  if (!openings.includes(opening)) return;
  const last = openings.at(-1);
  if (last !== undefined && last !== opening) {
    const words = end(opening);
    if (words.trim() !== '') last.before = `${words}\n${last.before}`;
    return;
  }
  clearTimeout(opening.limit);
  opening.fileId = null;
  opening.problem = problem;
  changed();
}

/** The note is made and its editor does not take the words. */
function refuse(opening: Opening, problem: string): void {
  if (wordsOf(opening).trim() === '') end(opening);
  else fail(opening, problem);
}

function start(accountId: string | null): Opening {
  const last = openings.at(-1);
  if (
    last?.accountId === accountId &&
    last.fileId === null &&
    last.problem === null
  ) {
    last.commands += 1;
    last.typing.focus();
    return last;
  }
  let before = '';
  if (last !== undefined && last.problem !== null) {
    const words = end(last);
    if (last.accountId === accountId && words.trim() !== '')
      before = `${words}\n`;
  }
  const opening: Opening = {
    accountId,
    typing: holdTyping(
      'Note text',
      () => {
        if (opening.problem !== null) opening.typing.end();
      },
      document.body,
      'textarea',
    ),
    startedAt: performance.now(),
    before,
    commands: 1,
    fileId: null,
    problem: null,
    isShown: false,
    limit: undefined,
  };
  opening.typing.field.addEventListener('input', changed);
  setOpenings([...openings, opening]);
  return opening;
}

/** Takes the keys of the person for the note that a command opens. */
export function holdNoteTyping(accountId: string | null): NoteTyping {
  const opening = start(accountId);
  const waits = openings.filter((other) => other !== opening);
  return {
    ready: () =>
      new Promise((resolve) => {
        const look = (): void => {
          if (waits.some((other) => openings.includes(other))) return;
          listeners.delete(look);
          resolve();
        };
        listeners.add(look);
        look();
      }),
    opens: (fileId) => {
      opening.fileId = fileId;
      opening.problem = null;
      clearTimeout(opening.limit);
      if (openings.includes(opening))
        opening.limit = setTimeout(
          () => refuse(opening, 'The note did not open.'),
          openLimitMs,
        );
      changed();
    },
    failed: (problem) => {
      opening.commands -= 1;
      if (opening.commands === 0 && opening.fileId === null)
        fail(opening, problem);
    },
  };
}

/** The words that wait for one note, or null. */
export function noteWordsFor(fileId: string): NoteWords | null {
  const opening = openings.find((waiting) => waiting.fileId === fileId);
  if (opening === undefined) return null;
  const { typing } = opening;
  return {
    settled: typing.settled,
    hasFocus: () => document.activeElement === typing.field,
    firstKeyMs: () => {
      opening.isShown = true;
      return wordsOf(opening) === ''
        ? opening.startedAt + firstKeyMs - performance.now()
        : 0;
    },
    take: () => (openings.includes(opening) ? end(opening) : ''),
    refuse: (problem) => refuse(opening, problem),
  };
}

/** The person went to another page before the note opened. */
export function leaveNoteTyping(pathname: string): void {
  for (const opening of openings)
    if (opening.fileId !== null && !pathname.endsWith(`/${opening.fileId}`)) {
      refuse(opening, 'The note is not open.');
      opening.typing.end();
    }
}

/** Hears each change of the words that wait. */
export function onNoteTyping(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const strandedWords = (): StrandedWords | null => stranded;

/** Drops the words that a message shows. */
export function dropStrandedWords(): void {
  const last = openings.at(-1);
  if (last !== undefined && last.problem !== null) end(last);
}
