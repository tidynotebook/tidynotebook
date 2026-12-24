/**
 * Data migration that writes the search row of every live note that has none
 * or holds one of an earlier rule, and the tags of every note whose row with
 * the empty key in `note_tags` does not name its head.
 *
 * A row states in `text_rule` the version of the rule that made its body.
 * Migration 0027 empties the table, because its rows held raw Markdown, and
 * this run writes the row of each live note from the Markdown of its head:
 * the readable text, under the name of the note, and the current rule. The
 * stored vector follows the body, because the database computes it.
 *
 * The run walks the live notes by keyset, `(workspace_id, id)`, in batches of
 * `batchSize`, so each batch is one short read and no read starts from the
 * front again. Each batch reads keys only, and the Markdown of one note at a
 * time, so a batch holds one note in memory and not a batch of them. A note
 * that the grammar of this release refuses gets no row, as a save of it
 * would write none. A note that has both of the current rule is not read,
 * so a second run reads keys only, and an interrupted run completes on the
 * next start.
 *
 * A server can save notes during the run. Each write therefore holds the head
 * that it read, and a note with a newer head is read again, so no old text
 * replaces the row of a newer save.
 */
import { extractTags, MarkdownLimitError, type Tag } from '@tidynotebook/markdown';
import type pg from 'pg';
import { indexedTags, tagRows } from './note-tags.ts';
import { noteTitle, searchableNote, searchTextRule } from './search-text.ts';

/** What one run of the migration did. */
export type SearchIndexMigrationResult = {
  /** How many notes received their text or their tags in this run. */
  readonly writtenRows: number;
};

/** How many note keys one read of the run holds at a time. */
const batchSize = 500;

/**
 * The tags of one note, and its text when its row needs it, or `null` when the
 * grammar refuses the note. A read of the tags alone parses no note that can
 * hold no tag, so the first start of this release is short.
 */
function indexOf(
  markdown: string,
  { path, has_text }: NoteKey,
): { readonly body: string | null; readonly tags: readonly Tag[] } | null {
  try {
    return has_text
      ? { body: null, tags: indexedTags(extractTags(markdown)) }
      : searchableNote(markdown, path);
  } catch (error) {
    if (error instanceof MarkdownLimitError) return null;
    throw error;
  }
}

type NoteKey = {
  readonly workspace_id: string;
  readonly file_id: string;
  readonly revision_id: string;
  readonly path: string;
  /** Whether the search row holds the text of this head by the current rule. */
  readonly has_text: boolean;
};

/** Writes the tags of one head in one statement. */
async function writeTags(
  client: pg.PoolClient,
  key: NoteKey,
  tags: readonly Tag[],
): Promise<'written' | 'newer'> {
  const rows = tagRows(tags);
  const written = await client.query(
    `with head as (
       select f.workspace_id, f.id, f.head_revision_id from files f
       where f.workspace_id = $1 and f.id = $2
         and f.head_revision_id = $3 and not f.deleted
       for share
     ), gone as (
       delete from note_tags t using head
       where t.workspace_id = head.workspace_id and t.file_id = head.id
         and t.key <> all($4::text[])
     )
     insert into note_tags (workspace_id, file_id, revision_id, key, name)
     select head.workspace_id, head.id, head.head_revision_id,
            tag.key, tag.name
     from head cross join unnest($4::text[], $5::text[]) as tag(key, name)
     on conflict (workspace_id, file_id, key) do update
       set revision_id = excluded.revision_id, name = excluded.name`,
    [
      key.workspace_id,
      key.file_id,
      key.revision_id,
      rows.map((tag) => tag.key),
      rows.map((tag) => tag.name),
    ],
  );
  return (written.rowCount ?? 0) > 0 ? 'written' : 'newer';
}

/**
 * Writes the row of one head, or removes it for a note that the grammar
 * refuses. Answers `newer` and writes nothing when the note has another head.
 */
async function writeRow(
  client: pg.PoolClient,
  key: NoteKey,
): Promise<'written' | 'refused' | 'newer'> {
  const content = await client.query(
    `select c.markdown
     from revisions r
     join contents c
       on c.workspace_id = r.workspace_id and c.digest = r.content_digest
     where r.workspace_id = $1 and r.id = $2`,
    [key.workspace_id, key.revision_id],
  );
  const note = indexOf(content.rows[0]?.markdown ?? '', key);
  if (note === null) {
    const current = await client.query(
      `with head as (
         select f.workspace_id, f.id from files f
         where f.workspace_id = $1 and f.id = $2
           and f.head_revision_id = $3 and not f.deleted
         for share
       ), gone as (
         delete from search_index s using head
         where s.workspace_id = head.workspace_id and s.file_id = head.id
       ), untagged as (
         delete from note_tags t using head
         where t.workspace_id = head.workspace_id and t.file_id = head.id
       )
       select 1 from head`,
      [key.workspace_id, key.file_id, key.revision_id],
    );
    return current.rows.length > 0 ? 'refused' : 'newer';
  }
  if (note.body === null) return writeTags(client, key, note.tags);
  const written = await client.query(
    `insert into search_index
       (workspace_id, file_id, revision_id, path, title, body, text_rule)
     select f.workspace_id, f.id, f.head_revision_id, f.path, $4, $5, $6
     from files f
     where f.workspace_id = $1 and f.id = $2
       and f.head_revision_id = $3 and not f.deleted
     for share
     on conflict (workspace_id, file_id) do update
       set revision_id = excluded.revision_id, path = excluded.path,
           title = excluded.title, body = excluded.body,
           text_rule = excluded.text_rule`,
    [
      key.workspace_id,
      key.file_id,
      key.revision_id,
      noteTitle(key.path),
      note.body,
      searchTextRule,
    ],
  );
  return (written.rowCount ?? 0) > 0
    ? writeTags(client, key, note.tags)
    : 'newer';
}

/** The key of a live note as it is now, or `null` for a deleted one. */
async function readKey(
  client: pg.PoolClient,
  key: NoteKey,
): Promise<NoteKey | null> {
  const found = await client.query(
    `select f.workspace_id, f.id as file_id,
            f.head_revision_id as revision_id, f.path, false as has_text
     from files f
     where f.workspace_id = $1 and f.id = $2
       and not f.deleted and f.head_revision_id is not null
     /* not null: workspace_id, file_id, revision_id, path, has_text */`,
    [key.workspace_id, key.file_id],
  );
  return found.rows[0] ?? null;
}

/** Writes the text and the tags of every live note that lacks one of them. */
export async function migrateSearchIndex(
  client: pg.PoolClient,
): Promise<SearchIndexMigrationResult> {
  let writtenRows = 0;
  // A run that stops before the migration of the tags, as an upgrade test
  // does, has no place for them. The run after it writes them.
  const ruled = await client.query(
    `select 1 from information_schema.tables
     where table_schema = 'public' and table_name = 'note_tags'`,
  );
  if (ruled.rows.length === 0) return { writtenRows };
  let after: readonly [string, string] = [
    '00000000-0000-0000-0000-000000000000',
    '00000000-0000-0000-0000-000000000000',
  ];
  for (;;) {
    const keys = await client.query(
      `select f.workspace_id, f.id as file_id,
              f.head_revision_id as revision_id, f.path,
              coalesce(s.text_rule >= $1
                       and s.revision_id = f.head_revision_id, false) as has_text
       from files f
       left join search_index s
         on s.workspace_id = f.workspace_id and s.file_id = f.id
       left join note_tags t
         on t.workspace_id = f.workspace_id and t.file_id = f.id and t.key = ''
       where f.kind = 'note' and not f.deleted
         and f.head_revision_id is not null
         and (f.workspace_id, f.id) > ($2::uuid, $3::uuid)
         and (s.file_id is null or s.text_rule < $1
              or s.revision_id <> f.head_revision_id
              or t.revision_id is distinct from f.head_revision_id)
       order by f.workspace_id, f.id
       limit $4
       /* not null: workspace_id, file_id, revision_id, path, has_text */`,
      [searchTextRule, after[0], after[1], batchSize],
    );
    const last = keys.rows.at(-1);
    if (last === undefined) break;
    after = [last.workspace_id, last.file_id];
    for (const read of keys.rows) {
      let key: NoteKey | null = read;
      while (key !== null) {
        const outcome = await writeRow(client, key);
        if (outcome === 'written') writtenRows += 1;
        key = outcome === 'newer' ? await readKey(client, key) : null;
      }
    }
  }
  return { writtenRows };
}
