/**
 * Checks that a statement looks up each row by its full key when the
 * statistics do not know the workspace that it reads.
 *
 * After autoanalyze saw only other workspaces, the planner estimates about
 * one row for a new workspace. With plain joins it then used an index on the
 * workspace alone and compared the key in a join filter, which read every
 * row of the workspace for each outer row (tasks T-139 and T-143).
 */
import assert from 'node:assert/strict';
import type pg from 'pg';

type PlanNode = {
  readonly 'Node Type'?: string;
  readonly 'Relation Name'?: string;
  readonly Alias?: string;
  readonly 'Index Cond'?: string;
  readonly 'Recheck Cond'?: string;
  readonly 'Join Filter'?: string;
  readonly Plans?: readonly PlanNode[];
};

/** Every node of an EXPLAIN (FORMAT JSON) plan tree. */
function planNodes(node: PlanNode): PlanNode[] {
  return [node, ...(node.Plans ?? []).flatMap(planNodes)];
}

/**
 * Writes statistics in which `known` holds almost every row of each table,
 * and turns autovacuum off on those tables so that autoanalyze cannot
 * replace them. The answered call turns autovacuum on again and analyzes.
 *
 * PostgreSQL plans with the real size of each table, so the tables need
 * enough rows that a key lookup is cheaper than a scan of the table.
 */
export async function skewStatistics(
  owner: pg.Pool,
  tables: readonly string[],
  known: string,
): Promise<() => Promise<void>> {
  for (const table of tables)
    await owner.query(`ALTER TABLE ${table} SET (autovacuum_enabled = false)`);
  for (const table of tables) {
    const relation = await owner.query<{ restored: boolean }>(
      `SELECT pg_restore_relation_stats('schemaname', 'public', 'relname', $1::text,
         'reltuples', 1000000::real, 'relpages', 20000::integer) AS restored`,
      [table],
    );
    assert.equal(relation.rows[0]?.restored, true, table);
    const attribute = await owner.query<{ restored: boolean }>(
      `SELECT pg_restore_attribute_stats('schemaname', 'public', 'relname', $1::text,
         'attname', 'workspace_id'::text, 'inherited', false, 'null_frac', 0::real,
         'avg_width', 16::integer, 'n_distinct', 2::real,
         'most_common_vals', $2::text, 'most_common_freqs', '{0.999999}'::real[]) AS restored`,
      [table, `{${known}}`],
    );
    assert.equal(attribute.rows[0]?.restored, true, table);
  }
  return async () => {
    for (const table of tables)
      await owner.query(`ALTER TABLE ${table} RESET (autovacuum_enabled)`);
    await owner.query(`ANALYZE ${tables.join(', ')}`);
  };
}

/**
 * A looked-up table, the key column that its index condition must name, and
 * optionally the alias that picks one of several scans of the table.
 */
export type KeyLookup = readonly [
  relation: string,
  key: RegExp,
  alias?: string,
];

/** A value of a planned statement, written as an SQL literal. */
export type PlanValue = string | number | boolean | null | readonly string[];

/**
 * Plans `text` with these values as a custom plan, and asserts that no node
 * compares rows in a join filter and that each scan of a looked-up table
 * names the workspace and the key in its index condition.
 */
export async function assertKeyLookups(
  client: pg.PoolClient,
  name: string,
  text: string,
  values: readonly PlanValue[],
  lookups: readonly KeyLookup[],
): Promise<void> {
  await client.query("SET plan_cache_mode = 'force_custom_plan'");
  await client.query(`PREPARE key_lookup_statement AS ${text}`);
  const literals = values.map((value) =>
    value === null
      ? 'NULL'
      : `'${typeof value === 'object' ? `{${value.join(',')}}` : String(value)}'`,
  );
  let plan: PlanNode | undefined;
  try {
    const { rows } = await client.query<{
      'QUERY PLAN': { Plan: PlanNode }[];
    }>(
      `EXPLAIN (FORMAT JSON) EXECUTE key_lookup_statement(${literals.join(', ')})`,
    );
    plan = rows[0]?.['QUERY PLAN'][0]?.Plan;
  } finally {
    await client.query('DEALLOCATE key_lookup_statement');
  }
  assert.ok(plan, `${name}: no plan`);
  const nodes = planNodes(plan);
  const report = JSON.stringify(plan);
  assert.deepEqual(
    nodes.filter((node) => node['Join Filter'] !== undefined),
    [],
    `${name}: ${report}`,
  );
  for (const [relation, key, alias] of lookups) {
    const scans = nodes.filter(
      (node) =>
        node['Relation Name'] === relation &&
        (alias === undefined || node.Alias === alias),
    );
    assert.ok(
      scans.length > 0,
      `${name}: no ${alias ?? relation} scan: ${report}`,
    );
    for (const scan of scans) {
      // An index scan states the key in its index condition, and a bitmap
      // heap scan in the condition that its index scan gave.
      const condition = scan['Index Cond'] ?? scan['Recheck Cond'] ?? '';
      assert.match(
        scan['Node Type'] ?? '',
        /^(?:Index Scan|Index Only Scan|Bitmap Heap Scan)$/,
        `${name}: ${report}`,
      );
      assert.match(condition, /workspace_id = /, `${name}: ${report}`);
      assert.match(condition, key, `${name}: ${report}`);
    }
  }
}
