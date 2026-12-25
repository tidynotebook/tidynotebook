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
  type Postings,
  type QueryPart,
  type RankedNote,
  type SearchAnswer,
  type SearchHit,
} from '@tidynotebook/core';
import { localTimeoutStatement } from './database-workloads.ts';
import { folderPlace, longestTerm, quoted, titlePlace } from './note-terms.ts';
import { queryBatch } from './pool.ts';
import {
  conditionsOf,
  noConditions,
  type Conditions,
} from './search-conditions.ts';
import { markStale, markStopped, rests } from './search-state.ts';
import {
  textPattern,
  wholeWordsPattern,
  wordPattern,
} from './text-patterns.ts';
import { postgresFailure } from './workspace-store/errors.ts';

/** How many notes the database gives to the ranking. */
const mostCandidates = 200;

/** The most words that the database gives for the inside of a word. */
const mostInside = 200;

/** With more words than this, only the starts of a word count for the choice. */
const mostRanked = 24;

/** The most parts that an excerpt has in the contract. */
const mostExcerptParts = 128;

/** A longer body gives only the part around its best place. */
const longBody = 2_000;

/** One word of a query, and the words of the notes that it can mean. */
type AskedWord = {
  readonly term: string;
  readonly weightOf: (word: string) => number;
  readonly starts: string | null;
  readonly words: readonly string[];
  /** The words that a typing error can mean. */
  readonly mistyped: readonly string[];
  readonly match: string;
  /** The words of `match` that count for the choice of the notes. */
  readonly ranked: string;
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

/** The words of the notes that each word of the query can mean. */
async function askedWords(
  client: pg.PoolClient,
  workspaceId: string,
  parts: readonly QueryPart[],
): Promise<readonly AskedWord[]> {
  const terms = [...queryTerms(parts)];
  if (terms.length === 0) return [];
  const { rows } = await client.query(
    'select term, inside, near from public.notesapp_search_words($1, $2, $3, $4, $5) /* not null: term, inside, inside[], near, near[] */',
    [
      workspaceId,
      terms.map(([term]) => term),
      terms.map(([, whole]) => whole),
      terms.map(([term]) => insideWeightOf(term) > 0),
      enoughNotes,
    ],
  );
  return rows.map(({ term, inside, near }) => {
    const whole = terms.some(([asked, alone]) => asked === term && alone);
    const sure = wordWeights(term);
    const mistyped = new Map(
      mistypedWords(term, near).map(({ word, weight }) => [word, weight]),
    );
    const words = [...inside, ...mistyped.keys()];
    const start = whole ? quoted(term) : `${quoted(term)}:*`;
    const match = [start, ...words.map(quoted)].join(' | ');
    return {
      term,
      weightOf: (word) =>
        whole && word !== term ? 0 : sure(word) || (mistyped.get(word) ?? 0),
      starts: whole ? null : term,
      words: whole ? [term] : words,
      mistyped: [...mistyped.keys()],
      match,
      ranked: words.length > mostRanked ? start : match,
      complete:
        !whole &&
        insideWeightOf(term) > 0 &&
        term.length <= longestTerm &&
        inside.length < mostInside,
    };
  });
}

/** What the notes of one read of the database must hold. */
type Asked = {
  readonly words: readonly AskedWord[];
  readonly texts: readonly QueryPart[];
  readonly conditions: Conditions;
  /** False when the words only make the read of the texts shorter. */
  readonly byWords: boolean;
  readonly limit: number;
};

/** The notes of one read of the database, and how many hold each word. */
type Found = {
  readonly notes: readonly Candidate[];
  readonly holding: readonly number[];
};

async function findCandidates(
  client: pg.PoolClient,
  workspaceId: string,
  parts: readonly QueryPart[],
  { words, texts, conditions, byWords, limit }: Asked,
  together: string | null,
  size: { readonly notes: number; readonly averageLength: number },
): Promise<Found> {
  const inName = words.map(({ term, starts }) =>
    starts === null ? `${quoted(term)}:A` : `${quoted(term)}:*A`,
  );
  const preferred = parts.filter(isPreferred);
  const { rows } = await client.query(
    'select file_id, path, revision_id, changed_at, length, terms, typed, together, holding from public.notesapp_search_candidates($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23) /* not null: file_id, path, revision_id, changed_at, length, typed, together, holding[] */',
    [
      workspaceId,
      words.map((word) => word.match),
      conditions.without.length === 0
        ? null
        : conditions.without.map(quoted).join(' | '),
      byWords ? inName : [],
      words.map(({ term }) => `${quoted(term)}:A`),
      parts
        .filter((part) => !isPreferred(part))
        .reduce((letters, { text }) => letters + text.length, 0),
      parts[0]?.text ?? '',
      words.map((word) => word.ranked),
      size.notes,
      size.averageLength,
      words.flatMap(({ starts }) => starts ?? []),
      words.flatMap((word) => word.words),
      texts.map(({ text }) => textPattern(text)),
      preferred.map(({ text }) => textPattern(text)),
      conditions.withoutText.map(wholeWordsPattern),
      together === null ? null : textPattern(together),
      conditions.folders,
      conditions.from,
      conditions.to,
      conditions.holds,
      conditions.tags,
      conditions.otherTags,
      limit,
    ],
  );
  const held = texts.map(({ text }) => text);
  const typed = preferred.map(({ text }) => text);
  return {
    holding: rows[0]?.holding ?? [],
    notes: rows.map((row) => ({
      fileId: row.file_id,
      path: row.path,
      foldedPath: foldText(row.path),
      name: nameWords(noteTitle(row.path)),
      revisionId: row.revision_id,
      changedAt: row.changed_at.getTime(),
      terms: termRows(row.terms),
      body: {
        length: row.length,
        // The ranking only asks for these texts, and the database looked.
        folded: [
          ...held,
          ...(row.typed ? typed : []),
          ...(row.together && together !== null ? [together] : []),
        ].join('\n'),
      },
    })),
  };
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
  { notes, holding }: Found,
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
  const byTerm = new Map(words.map((word, at) => [word.term, { ...word, at }]));
  return {
    meanings: (term) => {
      const asked = byTerm.get(term);
      if (asked === undefined) return [];
      return Array.from(lists, ([word, postings]) => ({
        postings,
        weight: asked.weightOf(word),
      })).filter(({ weight }) => weight > 0);
    },
    holding: (term) => holding[byTerm.get(term)?.at ?? -1] ?? 1,
  };
}

/** What an excerpt marks for one part of a query, as a pattern. */
function excerptPattern(part: QueryPart, words: readonly AskedWord[]): string {
  if (part.exact || part.terms.length !== 1) return textPattern(part.text);
  const mistyped = words.find(({ term }) => term === part.text)?.mistyped ?? [];
  return [part.text, ...mistyped].map(wordPattern).join('|');
}

/**
 * The parts of the notes that a page of results shows.
 *
 * The database cuts a long body into pieces, and gives the pieces around the
 * first one with the most parts of the query. So the server reads a short text
 * for each note, and a long note does not hold up the other requests. Of a very
 * long body it only looks in the chunks that hold the most parts.
 */
async function hitsOf(
  client: pg.PoolClient,
  workspaceId: string,
  found: readonly Candidate[],
  parts: readonly QueryPart[],
  words: readonly AskedWord[],
): Promise<readonly SearchHit[]> {
  const texts = new Map<string, string>();
  if (parts.length > 0 && found.length > 0) {
    const { rows } = await client.query(
      `select s.file_id, coalesce(part.body, s.body) as body
       from search_index s
       left join lateral (
         with pieces as materialized (
           select cut.at, cut.piece[1] as piece,
                  cut.piece[1] || lead(cut.piece[1], 1, '') over (order by cut.at) as seen
           from regexp_matches(s.body, '.{1,120}', 'g')
             with ordinality as cut(piece, at)
         ), chunks as (
           select pieces.at / 16 as at
           from pieces
           group by 1
           order by (
             select count(*) from unnest($3::text[]) as asked(pattern)
             where string_agg(pieces.piece, '' order by pieces.at)
               ~ (asked.pattern collate "C")
           ) desc, 1
           limit 8
         ), best as (
           select pieces.at
           from pieces join chunks on chunks.at = pieces.at / 16
           order by (
             select sum(case
               when pieces.seen !~ (asked.pattern collate "C") then 0
               when pieces.seen ~ ('(?<![[:alnum:]])(?:' || asked.pattern || ')' collate "C") then 1
               else 0.1 end)
             from unnest($3::text[]) as asked(pattern)
           ) desc, pieces.at
           limit 1
         )
         select string_agg(pieces.piece, '' order by pieces.at) as body
         from pieces, best
         where pieces.at between best.at - 1 and best.at + 4
       ) part on length(s.body) > $4
       where s.workspace_id = $1 and s.file_id = any($2::uuid[]) /* not null: file_id, body */`,
      [
        workspaceId,
        found.map(({ fileId }) => fileId),
        parts.map((part) => excerptPattern(part, words)),
        longBody,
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

const noNotes: SearchAnswer = {
  hits: [],
  moreMatches: false,
  searchKind: 'words',
};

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
): Promise<SearchAnswer | null> {
  const {
    rows: [state],
  } = await client.query(
    'select notes, read, average_length, zone from public.notesapp_search_state($1) /* not null: notes, read, average_length, zone */',
    [workspaceId],
  );
  if (state === undefined) return noNotes;
  if (state.read < state.notes) {
    markStale(workspaceId);
    return null;
  }
  const { text, filters } = readFilters(query, now, state.zone);
  const parts = queryParts(text);
  if (parts.length === 0 && filters.length === 0) return noNotes;
  const size = {
    notes: state.notes,
    averageLength: Math.max(1, state.average_length),
  };
  const conditions = await conditionsOf(client, workspaceId, filters);
  const words = await askedWords(client, workspaceId, parts);
  const together =
    parts.length > 1 ? foldText(text).replace(/\s+/g, ' ').trim() : null;
  const most = parts.length === 0 ? limit : Math.max(limit, mostCandidates);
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
        limit: most,
        ...asked,
      },
      together,
      size,
    );
  let answer = await find({});
  if (
    answer.notes.length === 0 &&
    words.some(({ complete }) => !complete) &&
    (parts.some((part) => part.exact && part.terms.length === 0) ||
      (await find({ texts: [], conditions: noConditions, limit: 1 })).notes
        .length === 0)
  )
    // A word inside another word is not in the words of a note, but its text
    // has it. As on a device, a note that holds each word and that only a
    // filter or a phrase refuses is enough to not read the other texts.
    answer = await find({
      words: words.filter(({ complete }) => complete),
      texts: parts,
      byWords: false,
    });
  const { notes } = answer;
  const found =
    parts.length === 0
      ? notes
      : rankMatches(
          text,
          parts,
          {
            lists: listsOf(words, answer),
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
  return {
    hits: await hitsOf(client, workspaceId, found, parts, words),
    moreMatches: found.length >= limit || notes.length >= most,
    searchKind: 'words',
  };
}

/** How long one statement of a search can take. */
const searchTimeMs = 600;

/**
 * The best notes for a query, with the rules of a device.
 *
 * It answers `null` when a live note has no words yet, and when the database
 * needs too much time or needed it a moment ago. The caller then uses the text
 * index. The savepoint keeps the transaction open after a time limit, and brings
 * the limit of the transaction back.
 */
export async function searchNotes(
  client: pg.PoolClient,
  workspaceId: string,
  query: string,
  limit: number,
  now = Date.now(),
): Promise<SearchAnswer | null> {
  if (rests(workspaceId)) return null;
  await queryBatch(client, [
    'savepoint note_search',
    localTimeoutStatement({ statementTimeoutMs: searchTimeMs }),
  ]);
  let found: SearchAnswer | null = null;
  try {
    found = await findNotes(client, workspaceId, query, limit, now);
  } catch (error: unknown) {
    if (postgresFailure(error)?.code !== '57014') throw error;
    markStopped(workspaceId);
  }
  await client.query('rollback to savepoint note_search');
  return found;
}
