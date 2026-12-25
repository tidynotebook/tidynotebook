/**
 * The scope that one open transaction hands to each repository.
 *
 * A repository holds SQL only. It receives the bound driver client, the
 * Drizzle handle over the same client, the verified actor, and the workspace
 * of the transaction. Every statement it runs is therefore inside the one
 * transaction that the unit of work opened.
 */
import type pg from 'pg';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type {
  Actor,
  DocumentService,
  ReadOnlyFolder,
  Role,
} from '@tidynotebook/core';
import type { OpeningValue } from '../pool.ts';
import type { PreparedNotes } from './prepared-notes.ts';

/** The bound scope of one repository inside one open transaction. */
export type RepositoryContext = {
  readonly client: pg.PoolClient;
  readonly db: NodePgDatabase;
  readonly actor: Actor;
  readonly workspaceId: string;
  /**
   * The document service of this deployment. Storage authors text in two
   * places, the link rewrite after a move and the migration, and both edit the
   * document of the note through this port.
   */
  readonly documents: DocumentService;
  /** The notes of a move that were parsed before the transaction. */
  readonly prepared?: PreparedNotes | null;
} & Partial<OpeningReads>;

/**
 * The role of the actor, read by the last statement of the message that opened
 * the transaction. The first check of the role takes it. Any other statement of
 * the transaction discards it, and the check then reads the role again.
 */
export type OpeningRole = OpeningValue<Role | null>;

/** What the opening of a transaction read for its repositories. */
export type OpeningReads = {
  /** The role of the actor. */
  readonly openingRole: OpeningRole;
  /** The marked folders, in a writing transaction only. */
  readonly openingFolders: readonly ReadOnlyFolder[] | undefined;
};
