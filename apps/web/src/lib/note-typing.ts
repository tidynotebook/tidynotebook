/**
 * The words that a person types between a command that opens a note and the
 * moment when its editor takes input.
 *
 * The old note keeps the focus in that time, so without this the words change
 * it. A hidden field takes the keys from the press of the command. The editor
 * of the note then takes the words. When no note opens, a message shows them,
 * and the next New note in the same workspace gets them.
 */
import { holdTyping, type HeldTyping } from '@tidynotebook/ui';

/** After this time the person gets the focus back, and a message. */
const openLimitMs = 10_000;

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
  /** Whether the note is new, so it can get the words of a failed one. */
  readonly isNew: boolean;
};

/** The words of a note that did not open. */
export type StrandedWords = {
  readonly problem: string;
  readonly words: string;
};

type Opening = Command & {
  readonly typing: HeldTyping;
  readonly startedAt: number;
  /** Words from an opening that failed before this one. */
  before: string;
  /** How many presses wait for this note. */
  presses: number;
  /** The note that gets the words, or none while it is not made yet. */
  fileId: string | null;
  stranded: StrandedWords | null;
  /** The note is open, so the person can go anywhere in it. */
  isShown: boolean;
  limit?: ReturnType<typeof setTimeout>;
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

/** The openings that hold words. The last one takes the keys. */
let openings: readonly Opening[] = [];
const listeners = new Set<() => void>();

const wordsOf = ({ before, typing }: Opening): string =>
  `${before}${typing.field.value}`;

const isBlank = (opening: Opening): boolean => wordsOf(opening).trim() === '';

const isIn = (opening: Opening, place: Place): boolean =>
  opening.accountId === place.accountId &&
  opening.workspaceId === place.workspaceId;

function changed(): void {
  for (const listener of listeners) listener();
}

function keepFocus({ target }: FocusEvent): void {
  const last = openings.at(-1);
  if (last === undefined || last.stranded !== null || last.isShown) return;
  if (!(target instanceof Element) || target === last.typing.field) return;
  if (
    target.closest(oldNoteSelector) === null &&
    target.closest(ownKeysSelector) !== null
  )
    return;
  last.typing.focus();
}

/** Whether words wait that no note has. */
export const noteWordsWait = (): boolean =>
  openings.some((opening) => !isBlank(opening));

function warnBeforeLeaving(event: BeforeUnloadEvent): void {
  if (noteWordsWait()) event.preventDefault();
}

/**
 * The person went to another page before the note opened. The note still gets
 * the words when it opens later. The address of the browser counts, because
 * the page of a slow note, or of the note before it, shows later.
 */
export function leaveNoteTyping(): void {
  for (const opening of openings)
    if (
      opening.fileId !== null &&
      !opening.stranded &&
      !window.location.pathname.endsWith(`/${opening.fileId}`)
    ) {
      if (isBlank(opening)) end(opening);
      else fail(opening, 'The note is not open.');
      opening.typing.end();
    }
}

function setOpenings(next: readonly Opening[]): void {
  if (openings.length === 0) {
    document.addEventListener('focusin', keepFocus);
    window.addEventListener('beforeunload', warnBeforeLeaving);
    window.addEventListener('popstate', leaveNoteTyping);
  }
  if (next.length === 0) {
    document.removeEventListener('focusin', keepFocus);
    window.removeEventListener('beforeunload', warnBeforeLeaving);
    window.removeEventListener('popstate', leaveNoteTyping);
  }
  openings = next;
  changed();
}

function end(opening: Opening): string {
  clearTimeout(opening.limit);
  // The field gives the focus back, and no opening must take it again then.
  setOpenings(openings.filter((other) => other !== opening));
  opening.typing.end();
  return wordsOf(opening);
}

/** Keeps the words of a note that did not open. The field still has the keys. */
function fail(opening: Opening, problem: string): void {
  const at = openings.indexOf(opening);
  if (at < 0) return;
  const next = openings.find(
    (other, index) =>
      index > at && other.isNew && !other.stranded && isIn(other, opening),
  );
  if (next === undefined) {
    opening.stranded = { problem, words: wordsOf(opening) };
    changed();
  } else if (isBlank(opening)) end(opening);
  else next.before = `${end(opening)}\n${next.before}`;
}

function start(command: Command): Opening {
  const last = openings.at(-1);
  if (last?.owner === command.owner && !last.fileId && !last.stranded) {
    last.presses += 1;
    last.typing.focus();
    return last;
  }
  let before = '';
  for (const old of openings)
    if (old.stranded && isIn(old, command))
      if (isBlank(old)) end(old);
      else if (command.isNew) before += `${end(old)}\n`;
  const typing = holdTyping(
    'Note text',
    () => {
      if (opening.stranded) typing.end();
    },
    document.body,
    'textarea',
  );
  const field: HTMLElement = typing.field;
  const opening: Opening = {
    ...command,
    typing,
    startedAt: performance.now(),
    before,
    presses: 1,
    fileId: null,
    stranded: null,
    isShown: false,
    limit: setTimeout(
      () => fail(opening, 'The note did not open yet.'),
      openLimitMs,
    ),
  };
  field.addEventListener('input', () => {
    if (opening.stranded) fail(opening, opening.stranded.problem);
    else changed();
  });
  // After a failure, Tab goes to the message and the page again.
  field.addEventListener(
    'keydown',
    (event) => {
      if (event.key === 'Tab' && opening.stranded)
        event.stopImmediatePropagation();
    },
    { capture: true },
  );
  setOpenings([...openings, opening]);
  return opening;
}

/** Takes the keys of the person for the note that a command opens. */
export function holdNoteTyping(command: Command): NoteTyping {
  const opening = start(command);
  const isEarlier = (other: Opening, index: number): boolean =>
    index < openings.indexOf(opening) && !other.stranded;
  return {
    ready: () =>
      new Promise((resolve) => {
        const look = (): void => {
          if (openings.some(isEarlier)) return;
          listeners.delete(look);
          resolve();
        };
        listeners.add(look);
        look();
      }),
    opens: (fileId) => {
      opening.fileId = fileId;
      opening.stranded = null;
      changed();
    },
    failed: (problem) => {
      opening.presses -= 1;
      if (opening.presses === 0 && opening.fileId === null)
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
    field: typing.field,
    settled: typing.settled,
    hasFocus: () => document.activeElement === typing.field,
    firstKeyMs: () => {
      opening.isShown = true;
      return wordsOf(opening) === ''
        ? opening.startedAt + firstKeyMs - performance.now()
        : 0;
    },
    take: () => (openings.includes(opening) ? end(opening) : ''),
    refuse: (problem) => {
      opening.fileId = null;
      if (isBlank(opening)) end(opening);
      else fail(opening, problem);
    },
  };
}

/** Hears each change of the words that wait. */
export function onNoteTyping(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const strandedIn = (place: Place): Opening | undefined =>
  openings.find((opening) => opening.stranded && isIn(opening, place));

export const strandedWords = (place: Place): StrandedWords | null =>
  strandedIn(place)?.stranded ?? null;

/** Drops the words that a message shows. */
export function dropStrandedWords(place: Place): void {
  const opening = strandedIn(place);
  if (opening !== undefined) end(opening);
}

/** Drops the words of each other account of this tab. */
export function keepNoteTypingOf(accountId: string | null): void {
  for (const opening of openings)
    if (opening.accountId !== accountId) end(opening);
}
