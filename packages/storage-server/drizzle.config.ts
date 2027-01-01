/**
 * Drizzle Kit configuration for schema generation.
 *
 * `pnpm db:generate` compares the schema files with the journal in
 * `migrations/` and writes the next SQL file. It never connects to a database,
 * so no credential belongs here. Migration file names come from Drizzle; this
 * repository assigns no numbers by hand.
 */
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: [
    './src/schema.ts',
    './src/api-keys-schema.ts',
    './src/favorites-schema.ts',
    './src/read-only-folders-schema.ts',
    './src/publications-schema.ts',
    './src/account-audit-schema.ts',
    './src/note-tags-schema.ts',
    './src/tag-renames-schema.ts',
    './src/task-completions-schema.ts',
    './src/note-terms-schema.ts',
    './src/mail-schema.ts',
    './src/app-changes-schema.ts',
  ],
  out: './migrations',
  strict: true,
  verbose: true,
});
