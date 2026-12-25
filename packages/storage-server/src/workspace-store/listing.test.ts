import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sql } from 'drizzle-orm';
import { getTableConfig, PgDialect } from 'drizzle-orm/pg-core';
import { files } from '../schema.ts';
import { listingBound, listingOrder } from './listing.ts';

const dialect = new PgDialect();
const fileId = '0198f1c0-0000-7000-8000-000000000001';

/** The columns of an index after the workspace and the deleted mark. */
function keysOf(name: string): string {
  const index = getTableConfig(files).indexes.find(
    ({ config }) => config.name === name,
  );
  assert.ok(index);
  return index.config.columns
    .slice(2)
    .map((column) => {
      assert.ok('indexConfig' in column);
      const { order, nulls } = column.indexConfig;
      assert.equal(nulls, 'last');
      return `"files"."${String(column.name)}" ${String(order)}${order === 'desc' ? ' nulls last' : ''}`;
    })
    .join(', ');
}

void test('each order of a file list is the order of its index', () => {
  const orderOf = (sort: 'path' | 'updated') =>
    dialect.sqlToQuery(sql.join([...listingOrder(sort)], sql`, `)).sql;
  assert.equal(orderOf('updated'), keysOf('files_recent_idx'));
  assert.equal(orderOf('path'), keysOf('files_path_idx'));
});

void test('a page starts after its cursor with one comparison of the whole key', () => {
  const boundOf = (sort: 'path' | 'updated', key: string) => {
    const bound = listingBound({ sort, key, fileId });
    assert.ok(bound);
    const { sql: text, params } = dialect.sqlToQuery(bound);
    return { text, params };
  };
  assert.deepEqual(boundOf('path', 'a.md'), {
    text: '("files"."path", "files"."id") > ($1, $2::uuid)',
    params: ['a.md', fileId],
  });
  const key = '2026-12-25T03:56:04.123456Z';
  assert.deepEqual(boundOf('updated', key), {
    text: '("files"."updated_at", "files"."id") < ($1::timestamptz, $2::uuid)',
    params: [key, fileId],
  });
});
