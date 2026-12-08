/**
 * The shape of the reader path repository.
 *
 * Decision 0030 states that the scope of a link lives in the SQL of this
 * repository, so no caller can forget it. A comment cannot hold that, and a
 * database test proves one query at a time. This test holds the shape of the
 * whole file instead: it reads the source and refuses a second query over the
 * note table.
 *
 * A later author who adds a read of a note therefore has two choices: narrow
 * the one scoped query, which keeps the bound, or write a second query and
 * fail this test with the reason for the rule.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const source = await readFile(
  new URL('./publications-repository.ts', import.meta.url),
  'utf8',
);

/** How many times `needle` is in the source of the repository. */
function occurrences(needle: string): number {
  return source.split(needle).length - 1;
}

/**
 * The conditions of the note query, each its own AND term. A scope term
 * holds when its value is null only because scopeBound sets exactly one of
 * the two values and throws when the record states neither.
 */
const noteConditions = `  WHERE f.workspace_id = $1 AND f.kind = 'note' AND NOT f.deleted
    AND f.head_revision_id IS NOT NULL
    AND ($2::uuid IS NULL OR f.id = $2::uuid)
    AND ($3::text IS NULL OR f.path LIKE $3::text)
    AND ($4::uuid IS NULL OR f.id = $4::uuid)
  ORDER BY f.path`;

await test('one query of this file answers a note', () => {
  assert.equal(
    occurrences('FROM files f'),
    2,
    'The repository reads the file table for a note and for an attachment, and nowhere else.',
  );
  assert.equal(
    occurrences('.from(files)'),
    0,
    'The file table is read only through the two statements of this file.',
  );
  assert.equal(
    occurrences("f.kind = 'note'"),
    1,
    'One query answers a note, and it is the one that binds the scope.',
  );
  assert.equal(
    occurrences(noteConditions),
    1,
    'The note query requires the workspace, the note kind, the live state, and both scope values as separate AND terms.',
  );
  assert.equal(
    occurrences('scopeBound(open)'),
    1,
    'The scope bound belongs to the one query that answers a note.',
  );
  assert.equal(
    occurrences(
      'if (open.scopeFileId !== null) return [open.scopeFileId, null];',
    ) +
      occurrences('return [null, `${likeEscape(open.scopePrefix)}%`];') +
      occurrences(
        "'Tidy Notebook: an opened published link states no scope.',",
      ),
    3,
    'The scope bound answers the file or the escaped folder pattern of the record, and refuses a record with neither.',
  );
});

await test('every query binds the workspace of the opened link', () => {
  assert.equal(
    occurrences('WHERE f.workspace_id = $1 AND '),
    occurrences('FROM files f'),
    'Each statement over the file table requires the workspace as its first value.',
  );
  assert.equal(
    occurrences(
      'publicationNotes,\n      [\n        open.link.workspaceId,\n        ...scopeBound(open),',
    ),
    1,
    'The note query binds the workspace of the opened link, and the scope follows it.',
  );
  assert.equal(
    occurrences('publicationAttachmentHeads, [\n      open.link.workspaceId,'),
    1,
    'The attachment query binds the workspace of the opened link.',
  );
});

await test('the scope bound is read from the opened record only', () => {
  assert.equal(
    occurrences('requireOpen(link)'),
    4,
    'Every method after the lookup reads the record that this transaction opened.',
  );
  assert.equal(
    occurrences('opened.set('),
    1,
    'The digest lookup is the one place that opens a link.',
  );
});
