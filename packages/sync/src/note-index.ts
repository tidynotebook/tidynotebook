/**
 * The search index of the notes that a device holds.
 *
 * It keeps the words of each note in memory, by word, so a query reads the
 * notes of its words and not every text. The name of a note is known at once.
 * Its text is known after a parse, and `readNext` parses one note at a time,
 * so the owner decides how long a step takes.
 *
 * The readable text of a note comes from the one grammar, as in the index of
 * the server, so a word matches and shows as a reader sees it.
 */
import {
  defaultSearchLimit,
  foldText,
  indexTerms,
  nameWords,
  queryParts,
  wordsOf,
  type NoteSignals,
  type QueryPart,
  type SearchHit,
} from '@tidynotebook/core';
import { MarkdownLimitError, readableNote } from '@tidynotebook/markdown';
import { rankMatches, type RankedNote } from './note-ranking.ts';
import { excerptOf } from './search-excerpt.ts';
import { createTermLists } from './term-lists.ts';

/** One accepted or draft note that is safe to search in the active partition. */
export type LocalSearchFile = {
  readonly fileId: string;
  readonly path: string;
  readonly revisionId: string;
  readonly text: string;
};

type Entry = RankedNote & {
  readonly file: LocalSearchFile;
  body: {
    /** What a reader sees, in composed form. */
    readonly text: string;
    readonly folded: string;
    readonly length: number;
  } | null;
  live: boolean;
};

/** How many removed entries stay before the index makes its lists again. */
const removedEntries = 2_000;

/** The most notes that a query parses before their turn. */
export const maxParsesPerQuery = 64;

export type NoteIndex = {
  /** Adds one note or replaces it. Its text waits for `readNext`. */
  readonly put: (file: LocalSearchFile) => void;
  readonly remove: (fileId: string) => void;
  /** Keeps only these notes, and keeps the parsed text of each same note. */
  readonly replace: (files: readonly LocalSearchFile[]) => void;
  /** Parses the next waiting note, or answers false when none waits. */
  readonly readNext: () => boolean;
  /** True when no note waits. An earlier answer can lack a note. */
  readonly complete: () => boolean;
  /** Takes what the device knows of the use of the notes. */
  readonly use: (signals: ReadonlyMap<string, NoteSignals>) => void;
  /** How many notes this index parsed. */
  readonly parses: () => number;
  readonly search: (query: string, limit?: number) => readonly SearchHit[];
};

/** The name of a note as a person sees it, without the `.md` suffix. */
function noteTitle(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1);
  return name.endsWith('.md') ? name.slice(0, -'.md'.length) : name;
}

const termsIn = (text: string): readonly string[] =>
  wordsOf(foldText(text)).flatMap(indexTerms);

/** The readable text of a note with its headings. */
function readableOf(file: LocalSearchFile): {
  readonly text: string;
  readonly headings: readonly string[];
} {
  try {
    return readableNote(file.text, { title: noteTitle(file.path) });
  } catch (failure) {
    // A text that the grammar refuses, by its size or its depth, is
    // searched as it is, so the device still finds it.
    if (failure instanceof MarkdownLimitError)
      return { text: file.text, headings: [] };
    throw failure;
  }
}

function sameFile(left: LocalSearchFile, right: LocalSearchFile): boolean {
  return (
    left.text === right.text &&
    left.path === right.path &&
    left.revisionId === right.revisionId
  );
}

/** A new index with no note. */
export function createNoteIndex(now: () => number = Date.now): NoteIndex {
  const lists = createTermLists();
  let entries: Entry[] = [];
  let places = new Map<string, number>();
  let waiting = new Set<number>();
  let removed = 0;
  let parses = 0;
  let bodies = 0;
  let bodyWords = 0;
  let signals: ReadonlyMap<string, NoteSignals> = new Map();

  const drop = (place: number): void => {
    const entry = entries[place];
    if (entry === undefined || !entry.live) return;
    waiting.delete(place);
    if (entry.body !== null) {
      bodies -= 1;
      bodyWords -= entry.body.length;
    }
    entry.live = false;
    entry.body = null;
    removed += 1;
  };

  /** Writes the lists again without the entries that are gone. */
  const compact = (): void => {
    const moved = new Map<number, number>();
    const kept: Entry[] = [];
    for (const [place, entry] of entries.entries()) {
      if (!entry.live) continue;
      moved.set(place, kept.length);
      kept.push(entry);
    }
    lists.move(moved);
    entries = kept;
    places = new Map(kept.map((entry, place) => [entry.fileId, place]));
    waiting = new Set([...waiting].flatMap((place) => moved.get(place) ?? []));
    removed = 0;
  };

  const remove = (fileId: string): void => {
    const place = places.get(fileId);
    if (place === undefined) return;
    drop(place);
    places.delete(fileId);
  };

  const put = (file: LocalSearchFile): void => {
    const known = entries[places.get(file.fileId) ?? -1];
    if (known !== undefined && sameFile(known.file, file)) return;
    remove(file.fileId);
    const name = nameWords(noteTitle(file.path));
    const place = entries.length;
    entries.push({
      file,
      fileId: file.fileId,
      path: file.path,
      name,
      body: null,
      live: true,
    });
    places.set(file.fileId, place);
    waiting.add(place);
    const folder = file.path.slice(0, file.path.lastIndexOf('/') + 1);
    lists.addName(place, new Set(name.terms), new Set(termsIn(folder)));
    if (removed > removedEntries && removed > places.size / 2) compact();
  };

  const read = (place: number): void => {
    waiting.delete(place);
    const entry = entries[place];
    if (entry === undefined || !entry.live || entry.body !== null) return;
    parses += 1;
    const readable = readableOf(entry.file);
    const text = readable.text.normalize('NFC');
    const folded = foldText(text);
    const words = wordsOf(folded);
    const counts = new Map<string, number>();
    for (const word of words)
      for (const term of indexTerms(word))
        counts.set(term, (counts.get(term) ?? 0) + 1);
    for (const term of new Set(readable.headings.flatMap(termsIn))) {
      const count = counts.get(term);
      if (count !== undefined) counts.set(term, -count);
    }
    lists.addBody(place, counts);
    entry.body = { text, folded, length: words.length };
    bodies += 1;
    bodyWords += words.length;
  };

  /**
   * Parses the waiting notes that hold the words of a query first, so an
   * answer before the end of the warm up holds what a person asks for.
   */
  const readFor = (parts: readonly QueryPart[]): void => {
    let left = maxParsesPerQuery;
    for (const place of [...waiting]) {
      if (left === 0) return;
      const entry = entries[place];
      if (entry === undefined) continue;
      const folded = foldText(entry.file.text);
      const holds = parts.every(
        ({ text }) => folded.includes(text) || entry.name.text.includes(text),
      );
      if (!holds) continue;
      read(place);
      left -= 1;
    }
  };

  return {
    put,
    remove,
    replace: (files) => {
      const kept = new Set(files.map((file) => file.fileId));
      for (const fileId of [...places.keys()])
        if (!kept.has(fileId)) remove(fileId);
      for (const file of files) put(file);
    },
    readNext: () => {
      const next = waiting.values().next();
      if (next.done === true) return false;
      read(next.value);
      return true;
    },
    complete: () => waiting.size === 0,
    use: (known) => {
      signals = known;
    },
    parses: () => parses,
    search: (query, limit = defaultSearchLimit) => {
      const parts = queryParts(query);
      if (parts.length === 0) return [];
      if (waiting.size > 0) readFor(parts);
      const size = {
        notes: places.size,
        averageLength: Math.max(1, bodyWords / Math.max(1, bodies)),
      };
      return rankMatches(
        query,
        parts,
        { lists, notes: entries, size, signals, now: now() },
        limit,
      ).map(({ file, body }) => ({
        fileId: file.fileId,
        path: file.path,
        revisionId: file.revisionId,
        excerpt: body === null ? [] : excerptOf(body.text, body.folded, parts),
      }));
    },
  };
}
