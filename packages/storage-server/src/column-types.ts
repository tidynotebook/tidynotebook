/** The column types that Drizzle does not have. */
import { customType } from 'drizzle-orm/pg-core';

/**
 * A PostgreSQL text search vector.
 *
 * The database writes it from other columns, so the application never reads
 * or writes it and the type carries no conversion.
 */
export const tsvector = customType<{ data: string }>({
  dataType: () => 'tsvector',
});
