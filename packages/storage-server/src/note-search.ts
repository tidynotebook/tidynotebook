/**
 * The search of the server, with the rules of the search of a device.
 *
 * The database finds the notes that hold the words of a query and chooses the
 * best of them by a simple score. The order of these notes then comes from
 * `rankMatches` of `@tidynotebook/core`, which the device also uses.
 */
import type pg from 'pg';
import {
  enoughNotes,
  excerptOf,
  foldText,
  holdsText,
  holdsWords,
  inFolder,
  insideWeightOf,
  isPreferred,
  mistypedWords,
  nameWords,
  noteTitle,
  queryParts,
  queryTerms,
  rankMatches,
  readFilters,
  wordsOf,
  wordWeights,
  type Meaning,
  type NoteFilter,
  type Postings,
  type QueryPart,
  type RankedNote,
  type SearchHit,
} from '@tidynotebook/core';
import { tagKey } from '@tidynotebook/markdown';
import { localTimeoutStatement } from './database-workloads.ts';
import {
  folderPlace,
  holdsLists,
  longestTerm,
  quoted,
  titlePlace,
} from './note-terms.ts';
import { queryBatch } from './pool.ts';
import { postgresFailure } from './workspace-store/errors.ts';

/** How many notes the database gives to the ranking. */
const mostCandidates = 200;

/** A word that this many notes hold is not looked for inside other words. */
const manyNotes = 400;

/** The most words that the database gives for the inside of a word. */
const mostInside = 200;

/** The most parts that an excerpt has in the contract. */
const mostExcerptParts = 128;

/** The longest text that an excerpt is cut from. */
const mostExcerptText = 100_000;

/** One word of a query, and the words of the notes that it can mean. */
type AskedWord = {
  readonly term: string;
  readonly notes: number;
  readonly weightOf: (word: string) => number;
  readonly starts: string | null;
  readonly words: readonly string[];
  readonly match: string;
  /** True when a note that holds the letters of the word is in `match`. */
  readonly complete: boolean;
};

type Candidate = RankedNote & {
  readonly revisionId: string;
  readonly changedAt: number;
  readonly terms: readonly TermRow[];
};

/** A term with its places and their weights, as `tsvector` keeps them. */
type TermRow = readonly [string, readonly number[], readonly string[]];

/** The filters of a query, as the database reads them. */
type Conditions = {
  readonly folders: readonly string[] | null;
  readonly from: Date | null;
  readonly to: Date | null;
  readonly holds: readonly string[] | null;
  readonly tags: readonly string[] | null;
  readonly otherTags: readonly string[] | null;
  /** Single words that a note must not hold. */
  readonly without: readonly string[];
  /** Words with a space or a sign, which need the text of the note. */
  readonly withoutText: readonly string[];
};

const noConditions: Conditions = {
  folders: null,
  from: null,
  to: null,
  holds: null,
  tags: null,
  otherTags: null,
  without: [],
  withoutText: [],
};

const listOrNull = <T>(values: readonly T[]): readonly T[] | null =>
  values.length === 0 ? null : values;

const only = <Kind extends NoteFilter['kind']>(
  filters: readonly NoteFilter[],
  kind: Kind,
) =>
  filters.filter(
    (filter): filter is Extract<NoteFilter, { kind: Kind }> =>
      filter.kind === kind,
  );

/** The sets of facts of a note that pass `has:` and `is:`. */
function holdsThat(filters: readonly NoteFilter[]): readonly string[] | null {
  const contents = only(filters, 'has');
  const states = only(filters, 'is');
  if (contents.length + states.length === 0) return null;
  return holdsLists
    .filter((list) => {
      const holds = new Set<string>(list);
      const open = holds.has('open-task');
      const done = holds.has('done-task');
      return (
        contents.every(
          ({ content, not }) =>
            (content === 'task' ? open || done : holds.has(content)) !== not,
        ) &&
        states.every(
          ({ state, not }) => (state === 'todo' ? open : done && !open) !== not,
        )
      );
    })
    .map((list) => list.join(' '));
}

async function conditionsOf(
  client: pg.PoolClient,
  workspaceId: string,
  filters: readonly NoteFilter[],
): Promise<Conditions> {
  let from = -Infinity;
  let to = Infinity;
  // Each filter is open at one end, so its opposite is the other side of it.
  for (const filter of only(filters, 'changed')) {
    const before = filter.from === -Infinity;
    const at = before ? filter.to : filter.from;
    if (before === filter.not) from = Math.max(from, at);
    else to = Math.min(to, at);
  }
  const inFilters = only(filters, 'in');
  let folders: readonly string[] | null = null;
  if (inFilters.length > 0) {
    const { rows } = await client.query(
      'select folder from public.notesapp_note_folders($1) as folder /* not null: folder */',
      [workspaceId],
    );
    folders = rows
      .map(({ folder }) => folder)
      .filter((path) => {
        const folded = foldText(path);
        return inFilters.every(
          ({ folder, not }) => inFolder(folded, folder) !== not,
        );
      });
  }
  const tags = only(filters, 'tag');
  const texts = only(filters, 'text').map(({ text }) => text);
  const single = (text: string): boolean =>
    queryTerms(queryParts(text)).size === 1 && /^[\p{L}\p{N}]+$/u.test(text);
  const named = (not: boolean): readonly string[] | null =>
    listOrNull(
      tags.filter((tag) => tag.not === not).map(({ name }) => tagKey(name)),
    );
  return {
    folders,
    from: Number.isFinite(from) ? new Date(from) : null,
    to: Number.isFinite(to) ? new Date(to) : null,
    holds: holdsThat(filters),
    tags: named(false),
    otherTags: named(true),
    without: texts.filter(single),
    withoutText: texts.filter((text) => !single(text)),
  };
}

/** The words of the notes that each word of the query can mean. */
async function askedWords(
  client: pg.PoolClient,
  workspaceId: string,
  parts: readonly QueryPart[],
  most: number,
): Promise<readonly AskedWord[]> {
  const terms = [...queryTerms(parts)];
  if (terms.length === 0) return [];
  const { rows } = await client.query(
    'select term, notes, inside, near from public.notesapp_search_words($1, $2, $3, $4, $5, $6) /* not null: term, notes, inside, inside[], near, near[] */',
    [
      workspaceId,
      terms.map(([term]) => term),
      terms.map(([, whole]) => whole),
      terms.map(([term]) => insideWeightOf(term) > 0),
      manyNotes,
      enoughNotes,
    ],
  );
  return rows.map(({ term, notes, inside, near }) => {
    const whole = terms.some(([asked, alone]) => asked === term && alone);
    const sure = wordWeights(term);
    const mistyped = new Map(
      mistypedWords(term, near).map(({ word, weight }) => [word, weight]),
    );
    const words = [...inside, ...mistyped.keys()];
    return {
      term,
      notes: Math.min(most, notes + words.length),
      weightOf: (word) =>
        whole && word !== term ? 0 : sure(word) || (mistyped.get(word) ?? 0),
      starts: whole ? null : term,
      words: whole ? [term] : words,
      match: [
        whole ? quoted(term) : `${quoted(term)}:*`,
        ...words.map(quoted),
      ].join(' | '),
      complete:
        !whole &&
        insideWeightOf(term) > 0 &&
        term.length <= longestTerm &&
        notes < manyNotes &&
        inside.length < mostInside,
    };
  });
}

const rarityOf = (notes: number, holding: number): number =>
  Math.log(1 + notes / Math.max(1, holding));

/** What the notes of one read of the database must hold. */
type Asked = {
  readonly words: readonly AskedWord[];
  readonly texts: readonly QueryPart[];
  readonly conditions: Conditions;
  /** False when the words only make the read of the texts shorter. */
  readonly byWords: boolean;
  readonly limit: number;
};

async function findCandidates(
  client: pg.PoolClient,
  workspaceId: string,
  parts: readonly QueryPart[],
  { words, texts, conditions, byWords, limit }: Asked,
  together: string | null,
  size: { readonly notes: number; readonly averageLength: number },
): Promise<readonly Candidate[]> {
  const inName = words.map(({ term, starts }) =>
    starts === null ? `${quoted(term)}:A` : `${quoted(term)}:*A`,
  );
  const { rows } = await client.query(
    'select file_id, path, revision_id, changed_at, length, terms, held, body from public.notesapp_search_candidates($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23) /* not null: file_id, path, revision_id, changed_at, length, held, held[] */',
    [
      workspaceId,
      words.map((word) => `(${word.match})`).join(' & '),
      conditions.without.length === 0
        ? null
        : conditions.without.map(quoted).join(' | '),
      byWords ? inName : [],
      words.map(({ term }) => `${quoted(term)}:A`),
      parts
        .filter((part) => !isPreferred(part))
        .reduce((letters, { text }) => letters + text.length, 0),
      parts[0]?.text ?? '',
      words.map((word) => word.match),
      words.map((word) => rarityOf(size.notes, word.notes)),
      size.averageLength,
      words.flatMap(({ starts }) => starts ?? []),
      words.flatMap((word) => word.words),
      texts.map(({ text }) => text),
      parts.filter(isPreferred).map(({ text }) => text),
      conditions.withoutText.map(patternOf),
      together,
      conditions.folders,
      conditions.from,
      conditions.to,
      conditions.holds,
      conditions.tags,
      conditions.otherTags,
      limit,
    ],
  );
  const notes = rows.map((row) => ({
    fileId: row.file_id,
    path: row.path,
    foldedPath: foldText(row.path),
    name: nameWords(noteTitle(row.path)),
    revisionId: row.revision_id,
    changedAt: row.changed_at.getTime(),
    terms: termRows(row.terms),
    body: {
      length: row.length,
      folded: [foldText(row.body ?? ''), ...row.held].join('\n'),
    },
  }));
  // The database reads no accent, so these notes can hold less or more.
  return notes.filter(
    (note) =>
      texts.every(({ text }) => holdsText(note, text)) &&
      !conditions.withoutText.some(
        (words) =>
          holdsWords(note.foldedPath, words) ||
          holdsWords(note.body.folded, words),
      ),
  );
}

/** The pattern that finds what `holdsWords` finds. */
function patternOf(words: string): string {
  const text = words.replace(/[!-/:-@[-`{-~]/g, String.raw`\$&`);
  return wordsOf(words).some(({ unspaced }) => unspaced)
    ? text
    : `(?<![[:alnum:]])${text}(?![[:alnum:]])`;
}

const termRows = (json: unknown): readonly TermRow[] =>
  Array.isArray(json) ? json : [];

/** Reads the places back that `noteTerms` gave to a term. */
function addPlaces(
  postings: Postings,
  note: number,
  places: readonly number[],
  weights: readonly string[],
): void {
  const last = places.at(-1);
  if (last === titlePlace || last === folderPlace) {
    postings.names.push(note);
    postings.inTitle.push(last === titlePlace ? 1 : 0);
  }
  const count = places.findLast((place) => place < folderPlace);
  if (count === undefined) return;
  postings.bodies.push(note);
  postings.counts.push(weights[0] === 'C' ? -count : count);
}

/** The lists of the ranking, for the candidates alone. */
function listsOf(
  words: readonly AskedWord[],
  notes: readonly Candidate[],
): {
  readonly meanings: (term: string) => readonly Meaning[];
  readonly holding: (term: string) => number;
} {
  const lists = new Map<string, Postings>();
  for (const [place, { terms }] of notes.entries())
    for (const [term, places, weights] of terms) {
      let postings = lists.get(term);
      if (postings === undefined) {
        postings = { names: [], inTitle: [], bodies: [], counts: [] };
        lists.set(term, postings);
      }
      addPlaces(postings, place, places, weights);
    }
  const byTerm = new Map(words.map((word) => [word.term, word]));
  return {
    meanings: (term) => {
      const asked = byTerm.get(term);
      if (asked === undefined) return [];
      return Array.from(lists, ([word, postings]) => ({
        postings,
        weight: asked.weightOf(word),
      })).filter(({ weight }) => weight > 0);
    },
    holding: (term) => byTerm.get(term)?.notes ?? 0,
  };
}

/** The parts of the notes that a page of results shows. */
async function hitsOf(
  client: pg.PoolClient,
  workspaceId: string,
  found: readonly Candidate[],
  parts: readonly QueryPart[],
): Promise<readonly SearchHit[]> {
  const texts = new Map<string, string>();
  if (parts.length > 0 && found.length > 0) {
    // A long note gives the text around the first place of the query.
    const { rows } = await client.query(
      `select s.file_id,
              case when length(s.body) <= $4 then s.body
                   else substr(s.body, greatest(1, strpos(lower(s.body), $3) - 1000), $4)
              end as body
       from search_index s
       where s.workspace_id = $1 and s.file_id = any($2::uuid[]) /* not null: body */`,
      [
        workspaceId,
        found.map(({ fileId }) => fileId),
        parts[0]?.text ?? '',
        mostExcerptText,
      ],
    );
    for (const { file_id: fileId, body } of rows)
      texts.set(fileId, body.normalize('NFC'));
  }
  return found.map(({ fileId, path, revisionId }) => {
    const text = texts.get(fileId);
    return {
      fileId,
      path,
      revisionId,
      excerpt:
        text === undefined
          ? []
          : excerptOf(text, foldText(text), parts).slice(0, mostExcerptParts),
    };
  });
}

/**
 * The best notes for a query, or `null` while the words of a live note are not
 * read yet.
 */
async function findNotes(
  client: pg.PoolClient,
  workspaceId: string,
  query: string,
  limit: number,
  now: number,
): Promise<readonly SearchHit[] | null> {
  const {
    rows: [state],
  } = await client.query(
    'select notes, read, average_length, zone from public.notesapp_search_state($1) /* not null: notes, read, average_length, zone */',
    [workspaceId],
  );
  if (state === undefined) return [];
  if (state.read < state.notes) return null;
  const { text, filters } = readFilters(query, now, state.zone);
  const parts = queryParts(text);
  if (parts.length === 0 && filters.length === 0) return [];
  const size = {
    notes: state.notes,
    averageLength: Math.max(1, state.average_length),
  };
  const conditions = await conditionsOf(client, workspaceId, filters);
  const words = await askedWords(client, workspaceId, parts, state.notes);
  const together =
    parts.length > 1 ? foldText(text).replace(/\s+/g, ' ').trim() : null;
  const find = (asked: Partial<Asked>) =>
    findCandidates(
      client,
      workspaceId,
      parts,
      {
        words,
        texts: parts.filter((part) => part.exact || words.length === 0),
        conditions,
        byWords: words.length > 0,
        limit: parts.length === 0 ? limit : Math.max(limit, mostCandidates),
        ...asked,
      },
      together,
      size,
    );
  let notes = await find({});
  if (
    notes.length === 0 &&
    words.some(({ complete }) => !complete) &&
    (parts.some((part) => part.exact && part.terms.length === 0) ||
      (await find({ texts: [], conditions: noConditions, limit: 1 })).length ===
        0)
  )
    // A word inside another word is not in the words of a note, but its text
    // has it. As on a device, a note that holds each word and that only a
    // filter or a phrase refuses is enough to not read the other texts.
    notes = await find({
      words: words.filter(({ complete }) => complete),
      texts: parts,
      byWords: false,
    });
  const found =
    parts.length === 0
      ? notes
      : rankMatches(
          text,
          parts,
          {
            lists: listsOf(words, notes),
            notes,
            size,
            signals: new Map(
              notes.map(({ fileId, changedAt }) => [
                fileId,
                { changedAt, openedAt: null, opens: 0 },
              ]),
            ),
            now,
            passes: () => true,
          },
          limit,
        );
  return hitsOf(client, workspaceId, found, parts);
}

/** How long one statement of a search can take. */
const searchTimeMs = 600;

/**
 * How long a workspace uses the text index alone after a search that took too
 * long. A database with too much work must not do each search two times.
 */
const restMs = 10_000;

/** The workspaces that rest, each with the end of its rest. */
const resting = new Map<string, number>();

function rests(workspaceId: string): boolean {
  const end = resting.get(workspaceId);
  if (end === undefined) return false;
  if (performance.now() < end) return true;
  resting.delete(workspaceId);
  return false;
}

/**
 * The best notes for a query, with the rules of a device.
 *
 * It answers `null` when a live note has no words yet, and when the database
 * needs too much time or needed it a moment ago. The caller then uses the text
 * index. The savepoint
 * keeps the transaction open after a time limit, and brings the limit of the
 * transaction back.
 */
export async function searchNotes(
  client: pg.PoolClient,
  workspaceId: string,
  query: string,
  limit: number,
  now = Date.now(),
): Promise<readonly SearchHit[] | null> {
  if (rests(workspaceId)) return null;
  await queryBatch(client, [
    'savepoint note_search',
    localTimeoutStatement({ statementTimeoutMs: searchTimeMs }),
  ]);
  let found: readonly SearchHit[] | null = null;
  try {
    found = await findNotes(client, workspaceId, query, limit, now);
  } catch (error: unknown) {
    if (postgresFailure(error)?.code !== '57014') throw error;
    resting.set(workspaceId, performance.now() + restMs);
  }
  await client.query('rollback to savepoint note_search');
  return found;
}
