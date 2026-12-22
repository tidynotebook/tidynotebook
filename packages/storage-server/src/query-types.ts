/**
 * Gives each static statement its generated types in the `pg` driver.
 *
 * The text of a statement selects its values and its row, so a call needs no
 * row type. A statement that is built at run time still states its row, and so
 * does a statement with a JSON column.
 */
import type pg from 'pg';
import type { Queries } from './generated/queries.ts';

export type StaticQuery = keyof Queries;
export type QueryRow<Text extends StaticQuery> = Queries[Text]['row'];
export type QueryValues<Text extends StaticQuery> = Queries[Text]['values'];

type QueryWithoutValues = {
  [Text in StaticQuery]: QueryValues<Text> extends readonly [] ? Text : never;
}[StaticQuery];

/**
 * The answer to a call with incorrect values. The compiler refuses to await a
 * `then` that takes no callback, also when the caller ignores the result.
 */
type IncorrectValues<Text extends StaticQuery> = {
  readonly then: (expected: QueryValues<Text>) => void;
};

declare module 'pg' {
  // An interface that extends another one hides the inherited overloads.
  interface ClientBase {
    query<Text extends StaticQuery>(
      text: Text,
      values: QueryValues<Text>,
    ): Promise<pg.QueryResult<QueryRow<Text>>>;
    query<Text extends QueryWithoutValues>(
      text: Text,
    ): Promise<pg.QueryResult<QueryRow<Text>>>;
    query<Text extends StaticQuery>(
      text: Text,
      values?: unknown,
    ): IncorrectValues<Text>;
  }
  interface Pool {
    query<Text extends StaticQuery>(
      text: Text,
      values: QueryValues<Text>,
    ): Promise<pg.QueryResult<QueryRow<Text>>>;
    query<Text extends QueryWithoutValues>(
      text: Text,
    ): Promise<pg.QueryResult<QueryRow<Text>>>;
    query<Text extends StaticQuery>(
      text: Text,
      values?: unknown,
    ): IncorrectValues<Text>;
  }
}
