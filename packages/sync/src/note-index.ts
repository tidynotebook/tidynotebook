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
  isPreferred,
  nameWords,
  queryParts,
  readFilters,
  wordsOf,
  type NoteSignals,
  type QueryPart,
  type SearchHit,
} from '@tidynotebook/core';
import {
  distinctTags,
  searchableLinkedNote,
  type NoteContents,
  type Tag,
} from '@tidynotebook/markdown';
import { filterTest, noContents } from './note-filters.ts';
import { rankMatches, type RankedNote } from './note-ranking.ts';
import { relatedNotes, type RelatedNote } from './note-related.ts';
import { excerptOf, excerptsOf, type NoteExcerpts } from './search-excerpt.ts';
import { tagList, type TagNotes } from './tag-list.ts';
import { createTermLists, type TermLists } from './term-lists.ts';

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
    readonly tags: readonly Tag[];
    readonly contents: NoteContents;
    /** The paths and the identifiers that the links of the note name. */
    readonly links: ReadonlySet<string>;
  } | null;
};

/**
 * A longer note waits until the others are read, and no query parses it before
 * its turn: the parse of one megabyte takes up to a second.
 */
const longText = 200_000;

/** The most notes that a query parses before their turn. */
export const maxParsesPerQuery = 64;

/** What the device knows of the use of its notes, and the zone of its days. */
export type NoteUse = {
  readonly signals: ReadonlyMap<string, NoteSignals>;
  readonly zone: string | null;
};

/** How a list of notes is sorted: the best match, the last changed, a name. */
export type NoteSort = 'match' | 'changed' | 'name';

/** One note of a list, with its places that match. */
export type ListedNote = NoteExcerpts & {
  readonly fileId: string;
  readonly path: string;
};

export type NoteList = {
  /** How many notes match, also those past the limit. */
  readonly total: number;
  readonly notes: readonly ListedNote[];
};

/** The most excerpts that a list gives for one note. */
export const mostExcerpts = 20;

export type NoteIndex = {
  /** Adds one note or replaces it. Its text waits for `readNext`. */
  readonly put: (file: LocalSearchFile) => void;
  readonly remove: (fileId: string) => void;
  /** Keeps only these notes, and keeps the parsed text of each same note. */
  readonly replace: (files: readonly LocalSearchFile[]) => void;
  /**
   * Parses the next waiting note, or clears the words of a note that is gone.
   * It answers false when nothing waits.
   */
  readonly readNext: () => boolean;
  /** True when nothing waits. An earlier answer can lack a note. */
  readonly complete: () => boolean;
  /** Takes what the device knows of the use of the notes. */
  readonly use: (
    signals: ReadonlyMap<string, NoteSignals>,
    /** The time zone of a day such as `today`, `null` for the device. */
    zone?: string | null,
  ) => void;
  /** How many notes this index parsed. */
  readonly parses: () => number;
  /**
   * The best notes for a query. A query of filters alone lists the notes that
   * pass, the last changed first.
   */
  readonly search: (query: string, limit?: number) => readonly SearchHit[];
  /** The first notes of all that match, with each place that matches. */
  readonly list: (query: string, sort: NoteSort, limit: number) => NoteList;
  /** The notes that share words, tags or links with one note. */
  readonly related: (fileId: string, limit: number) => readonly RelatedNote[];
  /** The tags of each parsed note, and the notes of each tag. */
  readonly tags: () => readonly TagNotes[];
};

/** The name of a note as a person sees it, without the `.md` suffix. */
function noteTitle(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1);
  return name.endsWith('.md') ? name.slice(0, -'.md'.length) : name;
}

const termsIn = (text: string): readonly string[] =>
  wordsOf(foldText(text)).flatMap(indexTerms);

const folderTerms = (path: string): readonly string[] =>
  termsIn(path.slice(0, path.lastIndexOf('/') + 1));

const nameTerms = (entry: Entry): ReadonlySet<string> =>
  new Set([...entry.name.terms, ...folderTerms(entry.path)]);

function bodyTerms(folded: string): ReadonlySet<string> {
  const terms = new Set<string>();
  for (const word of wordsOf(folded))
    for (const term of indexTerms(word)) terms.add(term);
  return terms;
}

/** The readable text of a note with its headings and its tags. */
function readableOf(file: LocalSearchFile): {
  readonly text: string;
  readonly headings: readonly string[];
  readonly tags: readonly Tag[];
  readonly contents: NoteContents;
  readonly links: ReadonlySet<string>;
} {
  try {
    const { links, ...note } = searchableLinkedNote(file.text, file.path, {
      title: noteTitle(file.path),
    });
    return {
      ...note,
      links: new Set(
        links.flatMap(
          ({ targetId, targetPath }) => targetPath ?? targetId ?? [],
        ),
      ),
    };
  } catch {
    // A text that the grammar refuses, by its size or its depth, is
    // searched as it is, so the device still finds it. Any other failure of
    // one note must not stop the search of all of them.
    return {
      text: file.text,
      headings: [],
      tags: [],
      contents: noContents,
      links: new Set(),
    };
  }
}

/** The body of a note, and how often it holds each term. */
function bodyOf(file: LocalSearchFile): {
  readonly body: NonNullable<Entry['body']>;
  readonly counts: ReadonlyMap<string, number>;
} {
  const readable = readableOf(file);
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
  return {
    counts,
    body: {
      text,
      folded,
      length: words.length,
      tags: distinctTags(readable.tags),
      contents: readable.contents,
      links: readable.links,
    },
  };
}

function sameFile(left: LocalSearchFile, right: LocalSearchFile): boolean {
  return (
    left.text === right.text &&
    left.path === right.path &&
    left.revisionId === right.revisionId
  );
}

function hitOf({ file, body }: Entry, parts: readonly QueryPart[]): SearchHit {
  return {
    fileId: file.fileId,
    path: file.path,
    revisionId: file.revisionId,
    excerpt:
      body === null || parts.length === 0
        ? []
        : excerptOf(body.text, body.folded, parts),
  };
}

function tagsIn(entries: readonly (Entry | undefined)[]): readonly TagNotes[] {
  return tagList(
    entries.flatMap((entry) =>
      entry === undefined || entry.body === null
        ? []
        : [{ fileId: entry.fileId, tags: entry.body.tags }],
    ),
  );
}

/** The notes that pass, the last changed first. */
function lastChanged(
  entries: readonly (Entry | undefined)[],
  passes: (entry: Entry) => boolean,
  changedAt: (entry: Entry) => number | null,
): readonly Entry[] {
  return entries
    .flatMap((entry) =>
      entry !== undefined && passes(entry)
        ? [{ entry, changed: changedAt(entry) ?? 0 }]
        : [],
    )
    .sort(
      (left, right) =>
        right.changed - left.changed ||
        (left.entry.path < right.entry.path ? -1 : 1),
    )
    .map(({ entry }) => entry);
}

const byName = new Intl.Collator('en', { numeric: true });

/** The notes in the order that a person chose. */
function sorted(
  found: readonly Entry[],
  sort: NoteSort | undefined,
  changedAt: (entry: Entry) => number | null,
): readonly Entry[] {
  if (sort === undefined || sort === 'match') return found;
  return [...found].sort(
    sort === 'name'
      ? (left, right) =>
          byName.compare(noteTitle(left.path), noteTitle(right.path)) ||
          byName.compare(left.path, right.path)
      : (left, right) => (changedAt(right) ?? 0) - (changedAt(left) ?? 0),
  );
}

const sizeOf = (notes: number, bodies: number, words: number) => ({
  notes,
  averageLength: Math.max(1, words / Math.max(1, bodies)),
});

/**
 * The signals without the opens. A person opens the notes of a list one after
 * the other, and an open must not move a note in that list.
 */
const changesOnly = (
  signals: ReadonlyMap<string, NoteSignals>,
): ReadonlyMap<string, NoteSignals> =>
  new Map(
    Array.from(signals, ([fileId, { changedAt }]) => [
      fileId,
      { changedAt, openedAt: null, opens: 0 },
    ]),
  );

type Source = NoteUse & {
  readonly lists: TermLists;
  readonly entries: readonly (Entry | undefined)[];
  readonly now: number;
  /** The size of the index after `readFor`. */
  readonly size: () => ReturnType<typeof sizeOf>;
  /** Parses waiting notes that can hold the words and can pass. */
  readonly readFor: (
    parts: readonly QueryPart[],
    canPass: (entry: Entry) => boolean,
  ) => void;
};

/** The entries that answer a query, the best first, and its parts. */
function searchEntries(
  query: string,
  limit: number,
  source: Source,
  /** The order of the search page. The palette gives none. */
  sort?: NoteSort,
): { readonly found: readonly Entry[]; readonly parts: readonly QueryPart[] } {
  const { lists, entries, signals, now } = source;
  const { text, filters } = readFilters(query, now, source.zone);
  const parts = queryParts(text);
  if (parts.length === 0 && filters.length === 0) return { found: [], parts };
  const changedAt = ({ fileId }: Entry): number | null =>
    signals.get(fileId)?.changedAt ?? null;
  // These filters need no text of a note.
  const known = filters.filter(
    ({ kind }) => kind === 'in' || kind === 'changed',
  );
  if (parts.length > 0 || known.length < filters.length) {
    const canPass = filterTest(known);
    source.readFor(parts, (entry) => canPass(entry, changedAt(entry)));
  }
  const holds = filterTest(filters);
  const passes = (entry: Entry): boolean => holds(entry, changedAt(entry));
  const found =
    parts.length === 0
      ? lastChanged(entries, passes, changedAt).slice(0, limit)
      : rankMatches(
          text,
          parts,
          {
            lists,
            notes: entries,
            size: source.size(),
            signals: sort === undefined ? signals : changesOnly(signals),
            now,
            passes,
          },
          limit,
        );
  return { found: sorted(found, sort, changedAt), parts };
}

const hitsOf = ({
  found,
  parts,
}: ReturnType<typeof searchEntries>): readonly SearchHit[] =>
  found.map((entry) => hitOf(entry, parts));

/** The first notes of all that match, with their excerpts. */
function listEntries(
  query: string,
  sort: NoteSort,
  limit: number,
  source: Source,
): NoteList {
  const { found, parts } = searchEntries(query, Infinity, source, sort);
  return {
    total: found.length,
    notes: found.slice(0, limit).map(({ fileId, path, body }) => ({
      fileId,
      path,
      ...(body === null
        ? { excerpts: [], more: false }
        : excerptsOf(body.text, body.folded, parts, mostExcerpts)),
    })),
  };
}

/** A new index with no note. */
export function createNoteIndex(now: () => number = Date.now): NoteIndex {
  const lists = createTermLists();
  const entries: (Entry | undefined)[] = [];
  const places = new Map<string, number>();
  const freePlaces: number[] = [];
  const waiting = new Set<number>();
  const waitingLong = new Set<number>();
  /** The notes that are gone and still have a place in the lists. */
  const leaving: { readonly place: number; readonly entry: Entry }[] = [];
  let parses = 0;
  let bodies = 0;
  let bodyWords = 0;
  let known: NoteUse = { signals: new Map(), zone: null };

  const remove = (fileId: string): void => {
    const place = places.get(fileId);
    if (place === undefined) return;
    places.delete(fileId);
    waiting.delete(place);
    waitingLong.delete(place);
    const entry = entries[place];
    if (entry === undefined) return;
    entries[place] = undefined;
    leaving.push({ place, entry });
    if (entry.body === null) return;
    bodies -= 1;
    bodyWords -= entry.body.length;
  };

  /** Takes a note that is gone out of the lists, so its place is free. */
  const clear = (place: number, entry: Entry): void => {
    lists.removeName(place, nameTerms(entry));
    if (entry.body !== null)
      lists.removeBody(place, bodyTerms(entry.body.folded));
    freePlaces.push(place);
  };

  const put = (file: LocalSearchFile): void => {
    const at = places.get(file.fileId) ?? -1;
    const known = entries[at];
    if (known !== undefined && sameFile(known.file, file)) return;
    if (
      known !== undefined &&
      known.file.text === file.text &&
      noteTitle(known.path) === noteTitle(file.path) &&
      // A folder decides where the relative links of a note lead.
      (known.body === null || known.body.links.size === 0)
    ) {
      lists.removeName(at, nameTerms(known));
      const { path } = file;
      entries[at] = { ...known, file, path, foldedPath: foldText(path) };
      lists.addName(at, new Set(known.name.terms), new Set(folderTerms(path)));
      return;
    }
    remove(file.fileId);
    const name = nameWords(noteTitle(file.path));
    const place = freePlaces.pop() ?? entries.length;
    entries[place] = {
      file,
      fileId: file.fileId,
      path: file.path,
      foldedPath: foldText(file.path),
      name,
      body: null,
    };
    places.set(file.fileId, place);
    (file.text.length > longText ? waitingLong : waiting).add(place);
    lists.addName(place, new Set(name.terms), new Set(folderTerms(file.path)));
  };

  const read = (place: number): void => {
    waiting.delete(place);
    waitingLong.delete(place);
    const entry = entries[place];
    if (entry === undefined || entry.body !== null) return;
    parses += 1;
    const { body, counts } = bodyOf(entry.file);
    lists.addBody(place, counts);
    entry.body = body;
    bodies += 1;
    bodyWords += body.length;
  };

  /**
   * Parses the waiting notes that hold the words of a query first, so an
   * answer before the end of the warm up holds what a person asks for.
   */
  const readFor = (
    parts: readonly QueryPart[],
    canPass: (entry: Entry) => boolean,
  ): void => {
    const needed = parts.filter((part) => !isPreferred(part));
    let left = maxParsesPerQuery;
    for (const place of [...waiting]) {
      if (left === 0) return;
      const entry = entries[place];
      if (entry === undefined || !canPass(entry)) continue;
      const folded = foldText(entry.file.text);
      const holds = needed.every(
        ({ text }) => folded.includes(text) || entry.foldedPath.includes(text),
      );
      if (!holds) continue;
      read(place);
      left -= 1;
    }
  };

  const source = (): Source => ({
    lists,
    entries,
    ...known,
    now: now(),
    size: () => sizeOf(places.size, bodies, bodyWords),
    readFor: waiting.size === 0 ? () => {} : readFor,
  });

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
      const gone = leaving.pop();
      if (gone !== undefined) {
        clear(gone.place, gone.entry);
        return true;
      }
      const [next] = waiting.size > 0 ? waiting : waitingLong;
      if (next === undefined) return false;
      read(next);
      return true;
    },
    complete: () =>
      leaving.length === 0 && waiting.size === 0 && waitingLong.size === 0,
    use: (signals, zone = null) => {
      known = { signals, zone };
    },
    parses: () => parses,
    search: (query, limit = defaultSearchLimit) =>
      hitsOf(searchEntries(query, limit, source())),
    list: (query, sort, limit) => listEntries(query, sort, limit, source()),
    related: (fileId, limit) => {
      const place = places.get(fileId) ?? -1;
      read(place);
      return relatedNotes(place, source(), limit);
    },
    tags: () => tagsIn(entries),
  };
}
