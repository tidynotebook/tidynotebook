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
  wordWeights,
  type Meaning,
  type NoteFilter,
  type Postings,
  type QueryPart,
  type RankedNote,
  type SearchHit,
} from '@tidynotebook/core';
import { tagKey } from '@tidynotebook/markdown';
import { folderPlace, holdsLists, quoted, titlePlace } from './note-terms.ts';

/** How many notes the database gives to the ranking. */
const mostCandidates = 200;

/** A word that this many notes hold is not looked for inside other words. */
const manyNotes = 400;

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
    };
  });
}

const rarityOf = (notes: number, holding: number): number =>
  Math.log(1 + notes / Math.max(1, holding));

async function findCandidates(
  client: pg.PoolClient,
  workspaceId: string,
  parts: readonly QueryPart[],
  words: readonly AskedWord[],
  conditions: Conditions,
  together: string | null,
  size: { readonly notes: number; readonly averageLength: number },
  limit: number,
): Promise<readonly Candidate[]> {
  const texts = parts
    .filter((part) => part.exact || isPreferred(part) || words.length === 0)
    .map(({ text }) => text);
  const inName = words.map(({ term, starts }) =>
    starts === null ? `${quoted(term)}:A` : `${quoted(term)}:*A`,
  );
  const { rows } = await client.query(
    'select file_id, path, revision_id, changed_at, length, terms, held, body from public.notesapp_search_candidates($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21) /* not null: file_id, path, revision_id, changed_at, length, held, held[] */',
    [
      workspaceId,
      words.map((word) => `(${word.match})`).join(' & '),
      conditions.without.length === 0
        ? null
        : conditions.without.map((word) => `!${quoted(word)}`).join(' & '),
      inName,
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
      texts,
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
  return rows.map((row) => ({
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
export async function searchNotes(
  client: pg.PoolClient,
  workspaceId: string,
  query: string,
  limit: number,
  clock: { readonly now: number; readonly zone: string },
): Promise<readonly SearchHit[] | null> {
  const { text, filters } = readFilters(query, clock.now, clock.zone);
  const parts = queryParts(text);
  if (parts.length === 0 && filters.length === 0) return [];
  const {
    rows: [state],
  } = await client.query(
    'select notes, read, average_length from public.notesapp_search_state($1) /* not null: notes, read, average_length */',
    [workspaceId],
  );
  if (state === undefined) return [];
  if (state.read < state.notes) return null;
  const size = {
    notes: state.notes,
    averageLength: Math.max(1, state.average_length),
  };
  const conditions = await conditionsOf(client, workspaceId, filters);
  const words = await askedWords(client, workspaceId, parts, state.notes);
  const together =
    parts.length > 1 ? foldText(text).replace(/\s+/g, ' ').trim() : null;
  const find = (asked: readonly AskedWord[]) =>
    findCandidates(
      client,
      workspaceId,
      parts,
      asked,
      conditions,
      together,
      size,
      parts.length === 0 ? limit : Math.max(limit, mostCandidates),
    );
  let notes = await find(words);
  if (notes.length === 0 && words.length > 0) notes = await find([]);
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
            now: clock.now,
            passes: ({ foldedPath, body }) =>
              !conditions.withoutText.some(
                (words) =>
                  holdsWords(foldedPath, words) ||
                  (body !== null && holdsWords(body.folded, words)),
              ),
          },
          limit,
        );
  return hitsOf(client, workspaceId, found, parts);
}
