/**
 * The types of the static SQL statements, for `src/generated/queries.ts`.
 *
 *     pnpm db:types
 *
 * The command finds each whole statement in the source of this package, asks a
 * migrated PGlite for its values and its columns, and writes them by the text
 * of the statement. `src/query-types.ts` gives them to the `pg` driver.
 *
 * PostgreSQL knows only for the column of a table that it is never null. A
 * statement states the other ones: `select f($1) as held /* not null: held *\/`.
 * `/* not null: ids[] *\/` states that no element of the array `ids` is null.
 */
import { glob, readFile, writeFile } from 'node:fs/promises';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { parseSync, Visitor, type Expression } from 'oxc-parser';
import type pg from 'pg';
import { openTestDatabase } from './database.ts';

const sourceFolder = fileURLToPath(new URL('../src/', import.meta.url));
export const generatedFile = `${sourceFolder}generated/queries.ts`;

type Statement = {
  readonly text: string;
  readonly place: string;
  /** Whether the call states its own row type. */
  readonly typed: boolean;
};

function staticText(node: Expression): string | undefined {
  if (node.type === 'Literal')
    return typeof node.value === 'string' ? node.value : undefined;
  return node.type === 'TemplateLiteral' && node.expressions.length === 0
    ? (node.quasis[0]?.value.cooked ?? undefined)
    : undefined;
}

async function readStatements(): Promise<Statement[]> {
  const statements: (Omit<Statement, 'typed'> & {
    readonly name: string | undefined;
    readonly node: Expression;
  })[] = [];
  const typed = new Set<Expression | string>();
  for await (const file of glob('**/*.ts', { cwd: sourceFolder })) {
    if (file.endsWith('.test.ts') || file.startsWith('generated/')) continue;
    const source = await readFile(sourceFolder + file, 'utf8');
    const names = new Map<Expression, string>();
    const add = (node: Expression) => {
      const text = staticText(node);
      if (
        text === undefined ||
        !/^\s*(?:select|insert|update|delete|with)\s/i.test(text)
      )
        return;
      const line = source.slice(0, node.start).split('\n').length;
      statements.push({
        text,
        place: `src/${file}:${String(line)}`,
        name: names.get(node),
        node,
      });
    };
    new Visitor({
      CallExpression({ arguments: [first], typeArguments }) {
        if (typeArguments && first && first.type !== 'SpreadElement')
          typed.add(first.type === 'Identifier' ? first.name : first);
      },
      VariableDeclarator({ id, init }) {
        if (id.type === 'Identifier' && init) names.set(init, id.name);
      },
      Literal: add,
      TemplateLiteral: add,
    }).visit(parseSync(file, source).program);
  }
  return statements.map(({ name, node, ...statement }) => ({
    ...statement,
    typed: typed.has(node) || (name !== undefined && typed.has(name)),
  }));
}

type Column = {
  readonly name: string;
  readonly dataTypeID: number;
  readonly tableID: number;
  readonly columnID: number;
};
type Description = {
  readonly values: readonly number[];
  readonly columns: readonly Column[];
};

/** Asks PostgreSQL for the types of one statement, and does not run it. */
class Describe implements pg.Submittable {
  readonly #answer = Promise.withResolvers<Description>();
  readonly answer = this.#answer.promise;
  readonly #text: string;
  #values: readonly number[] = [];
  #columns: readonly Column[] = [];

  constructor(text: string) {
    this.#text = text;
  }

  submit(connection: pg.Connection): void {
    connection.once(
      'parameterDescription',
      ({ dataTypeIDs }: { readonly dataTypeIDs: readonly number[] }) => {
        this.#values = dataTypeIDs;
      },
    );
    connection.parse({ name: '', text: this.#text, types: [] }, true);
    connection.describe({ type: 'S' }, true);
    connection.sync();
  }

  handleRowDescription({ fields }: { readonly fields: readonly Column[] }) {
    this.#columns = fields;
  }

  handleError(error: Error): void {
    this.#answer.reject(error);
  }

  handleReadyForQuery(): void {
    this.#answer.resolve({ values: this.#values, columns: this.#columns });
  }
}

const literal = (value: string): string => JSON.stringify(value);
/** `unknown` includes `null` already. */
const nullable = (type: string): string =>
  type === 'unknown' ? type : `${type} | null`;

/** The type that the driver gives for a type, and the one that it takes. */
function driverTypes(name: string): readonly [read: string, sent: string] {
  switch (name) {
    case 'bool':
      return ['boolean', 'boolean'];
    case 'int2':
    case 'int4':
    case 'float8':
      return ['number', 'number'];
    case 'int8':
    case 'numeric':
      return ['string', 'string | number | bigint'];
    case 'date':
    case 'timestamptz':
      return ['Date', 'Date | string'];
    case 'bytea':
      return ['Buffer', 'Uint8Array'];
    case 'json':
    case 'jsonb':
      return ['unknown', 'unknown'];
    case 'text':
    case 'uuid':
    case 'name':
    case 'varchar':
    case 'void':
      return ['string', 'string'];
    default:
      throw new Error(`The type ${name} has no TypeScript type.`);
  }
}

type SqlType = {
  readonly id: number;
  readonly name: string;
  /** The type of the elements of an array. */
  readonly element: string | null;
  readonly labels: readonly string[] | null;
};

function typeNames(types: readonly SqlType[]) {
  const byId = new Map(types.map((type) => [type.id, type]));
  const byName = new Map(types.map((type) => [type.name, type]));
  const pair = (type: SqlType): readonly [read: string, sent: string] => {
    if (type.labels !== null) {
      const union = type.labels.map(literal).join(' | ');
      return [union, union];
    }
    const element =
      type.element === null ? undefined : byName.get(type.element);
    if (element === undefined) return driverTypes(type.name);
    const [read, sent] = pair(element);
    return [`(${nullable(read)})[]`, `readonly (${nullable(sent)})[]`];
  };
  return (id: number) => {
    const type = byId.get(id);
    if (type === undefined) throw new Error(`The type ${String(id)} is new.`);
    return pair(type);
  };
}

/** The columns of a statement that its comment states as never null. */
function statedColumns(text: string): Set<string> {
  const list = /\/\* not null: ([\w, [\]]+) \*\//.exec(text)?.[1];
  return new Set(list?.split(', '));
}

/** Writes the types of the statements in the source of this package. */
export async function queryTypes(database: pg.Pool): Promise<string> {
  const client = await database.connect();
  try {
    const { rows: types } = await client.query<SqlType>(
      `select t.oid::int as id, t.typname as name, e.typname as element,
              (select array_agg(enumlabel::text order by enumsortorder)
                 from pg_enum where enumtypid = t.oid) as labels
         from pg_type t left join pg_type e on e.typarray = t.oid`,
    );
    const { rows: present } = await client.query<{ key: string }>(
      `select attrelid::int || '.' || attnum as key from pg_attribute
        where attnotnull`,
    );
    const neverNull = new Set(present.map(({ key }) => key));
    const typesOf = typeNames(types);
    const entries = new Map<string, string>();
    const failures: string[] = [];
    for (const { text, place, typed } of await readStatements()) {
      const describe = new Describe(text);
      client.query(describe);
      try {
        const { values, columns } = await describe.answer;
        const stated = statedColumns(text);
        // The table of an outer join can give no row.
        const outer = /\b(?:left|right|full)\s+(?:outer\s+)?join\b/i.test(text);
        // The driver keeps the last of two columns with one name.
        const row = new Map<string, string>();
        for (const { name, dataTypeID, tableID, columnID } of columns) {
          const [given] = typesOf(dataTypeID);
          const read = stated.delete(`${name}[]`)
            ? given.replace(' | null)[]', ')[]')
            : given;
          const present =
            stated.delete(name) ||
            (!outer && neverNull.has(`${String(tableID)}.${String(columnID)}`));
          row.set(
            /^\w+$/.test(name) ? name : literal(name),
            present ? read : nullable(read),
          );
        }
        if (stated.size > 0)
          throw new Error(`There is no column ${[...stated].join(', ')}.`);
        if (typed && ![...row.values()].includes('unknown'))
          throw new Error('Remove the row type. The statement has its own.');
        const sent = values.map((id) => nullable(typesOf(id)[1]));
        entries.set(
          text,
          `  ${literal(text)}: {\n    values: readonly [${sent.join(', ')}];\n    row: { ${[...row].map((column) => `${column.join(': ')};`).join(' ')} };\n  };\n`,
        );
      } catch (error) {
        failures.push(`${place}: ${String(error)}`);
      }
    }
    if (failures.length > 0) throw new Error(failures.join('\n'));
    const sorted = [...entries.keys()].sort().map((text) => entries.get(text));
    return `// Written by \`pnpm db:types\`.\nexport type Queries = {\n${sorted.join('')}};\n`;
  } finally {
    client.release();
  }
}

if (import.meta.main) {
  await using database = await openTestDatabase();
  await writeFile(generatedFile, await queryTypes(database.admin));
  process.stdout.write(
    'Wrote packages/storage-server/src/generated/queries.ts.\n',
  );
}
