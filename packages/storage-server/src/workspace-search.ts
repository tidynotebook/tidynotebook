/**
 * The search of one workspace: by the words of the notes, with the rules of a
 * device, or with the text index when that search cannot answer in time or when
 * many of them run.
 *
 * The text index finds no typing error, and it gives only its best notes to
 * the filters. So a search that must be complete waits a short time for its
 * place among the searches by words.
 */
import type pg from 'pg';
import {
  maxSearchLimit,
  queryParts,
  readFilters,
  type FilteredQuery,
  type SearchAnswer,
  type SearchHit,
} from '@tidynotebook/core';
import { splitExcerpt } from './excerpt.ts';
import { searchNotes } from './note-search.ts';
import { conditionsOf } from './search-conditions.ts';
import { endWords, rests, startWords } from './search-state.ts';
import { wholeWordsPattern } from './text-patterns.ts';

/** Reads the words and the filters of a query, with the days of the person. */
async function readQuery(
  client: pg.PoolClient,
  workspaceId: string,
  query: string,
  now: number,
): Promise<FilteredQuery> {
  const read = readFilters(query, now);
  if (!read.filters.some(({ kind }) => kind === 'changed')) return read;
  const { rows } = await client.query(
    'select zone from public.notesapp_search_state($1) /* not null: zone */',
    [workspaceId],
  );
  return readFilters(query, now, rows[0]?.zone ?? null);
}

/** The notes that pass the filters, the last changed first. */
async function filteredNotes(
  client: pg.PoolClient,
  workspaceId: string,
  filters: FilteredQuery['filters'],
  among: readonly string[] | null,
  limit: number,
): Promise<readonly SearchHit[]> {
  const conditions = await conditionsOf(client, workspaceId, filters);
  const { rows } = await client.query(
    `select f.id as file_id, f.path, f.head_revision_id as revision_id
     from files f
     left join search_index s
       on s.workspace_id = f.workspace_id and s.file_id = f.id
     left join note_terms t
       on t.workspace_id = f.workspace_id and t.file_id = f.id
      and t.revision_id = f.head_revision_id
     left join note_tags g
       on g.workspace_id = f.workspace_id and g.file_id = f.id
      and g.revision_id = f.head_revision_id
     where f.workspace_id = $1 and f.kind = 'note' and not f.deleted
       and f.head_revision_id is not null
       and ($2::uuid[] is null or f.id = any($2))
       and ($3::text[] is null or substring(f.path from '^(?:.*/)?') = any($3))
       and ($4::timestamptz is null or f.updated_at >= $4)
       and ($5::timestamptz is null or f.updated_at < $5)
       and ($6::text[] is null or array_to_string(t.holds, ' ') = any($6))
       and ($7::text[] is null or g.keys @> $7)
       and ($8::text[] is null or not g.keys && $8)
       and not exists (
         select from unnest($9::text[]) as refused(pattern)
         where s.body ~ refused.pattern or f.path ~ refused.pattern)
     order by f.updated_at desc, f.path
     limit $10 /* not null: file_id, path, revision_id */`,
    [
      workspaceId,
      among,
      conditions.folders,
      conditions.from,
      conditions.to,
      conditions.holds,
      conditions.tags,
      conditions.otherTags,
      [...conditions.without, ...conditions.withoutText].map(wholeWordsPattern),
      limit,
    ],
  );
  return rows.map((row) => ({
    fileId: row.file_id,
    path: row.path,
    revisionId: row.revision_id,
    excerpt: [],
  }));
}

const indexAnswer = (
  hits: readonly SearchHit[],
  limit: number,
  moreMatches = false,
): SearchAnswer => ({
  hits: hits.slice(0, limit),
  moreMatches: moreMatches || hits.length >= limit,
  searchKind: 'index',
});

/** The text index knows no filter, so the filters choose from its best notes. */
async function searchTexts(
  client: pg.PoolClient,
  workspaceId: string,
  query: string,
  limit: number,
  now: number,
): Promise<SearchAnswer> {
  const { text, filters } = await readQuery(client, workspaceId, query, now);
  if (filters.length > 0 && queryParts(text).length === 0)
    return indexAnswer(
      await filteredNotes(client, workspaceId, filters, null, limit),
      limit,
    );
  const most = filters.length === 0 ? limit : maxSearchLimit;
  const { rows } = await client.query(
    'select file_id, path, revision_id, excerpt from public.notesapp_search($1, $2, $3) /* not null: file_id, path, revision_id, excerpt */',
    [workspaceId, text, most],
  );
  const hits = rows.map((row) => ({
    fileId: row.file_id,
    path: row.path,
    revisionId: row.revision_id,
    excerpt: splitExcerpt(row.excerpt),
  }));
  if (filters.length === 0) return indexAnswer(hits, limit);
  const passing = new Set(
    (
      await filteredNotes(
        client,
        workspaceId,
        filters,
        hits.map(({ fileId }) => fileId),
        hits.length,
      )
    ).map(({ fileId }) => fileId),
  );
  return indexAnswer(
    hits.filter(({ fileId }) => passing.has(fileId)),
    limit,
    hits.length >= most,
  );
}

/**
 * Whether a caller takes the answer as complete: a search with a filter, and
 * one for the most notes, from which `search_notes` reads each of its pages.
 */
const mustBeComplete = (query: string, limit: number, now: number): boolean =>
  limit >= maxSearchLimit || readFilters(query, now).filters.length > 0;

export async function searchWorkspace(
  client: pg.PoolClient,
  workspaceId: string,
  query: string,
  limit: number,
  now = Date.now(),
): Promise<SearchAnswer> {
  let found: SearchAnswer | null = null;
  if (
    !rests(workspaceId) &&
    (await startWords(mustBeComplete(query, limit, now)))
  )
    try {
      found = await searchNotes(client, workspaceId, query, limit, now);
    } finally {
      endWords();
    }
  return found ?? searchTexts(client, workspaceId, query, limit, now);
}
