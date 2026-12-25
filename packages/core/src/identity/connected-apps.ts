/** A consent is an account credential control. */
import { fail, ok, type Result } from '../files/model.ts';
import type { OAuthAreaScope } from './oauth.ts';
import type { Actor } from './actor.ts';
import type { WorkspaceAdminStore } from '../workspaces/ports.ts';

export type ConnectedAppRecord = {
  readonly grantId: string;
  readonly clientId: string;
  readonly clientName: string | null;
  readonly scopes: readonly OAuthAreaScope[];
  readonly lastUsedAt: string | null;
};

/** The part of a name that a person can read. Keys and apps use one rule. */
export function withoutHiddenCharacters(name: string): string {
  return name.replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, '');
}

export function listConnectedApps(
  store: WorkspaceAdminStore,
  actor: Actor,
): Promise<Result<readonly ConnectedAppRecord[]>> {
  return store.account(actor, async (tx) => ok(await tx.connectedApps()));
}

export function revokeConnectedApp(
  store: WorkspaceAdminStore,
  actor: Actor,
  grantId: string,
): Promise<Result<void>> {
  return store.account(actor, async (tx) =>
    (await tx.revokeConnectedApp(grantId)) ? ok(undefined) : fail('not_found'),
  );
}

/** One version of a file that a connected app made for this account. */
export type AppChange = {
  readonly workspaceId: string;
  readonly changesetId: string;
  readonly revisionId: string;
  readonly fileId: string;
  readonly kind: 'note' | 'attachment';
  readonly path: string;
  readonly deleted: boolean;
  readonly at: string;
  /** The version before this one, or null when the app created the file. */
  readonly before: {
    readonly revisionId: string;
    readonly path: string;
    readonly deleted: boolean;
    /** This app made that version too, so it is in this list as well. */
    readonly sameApp: boolean;
  } | null;
  /** The server made it to keep the links after the app moved another note. */
  readonly linkUpdate: boolean;
  /** The file as it is now. */
  readonly file: {
    readonly headRevisionId: string;
    readonly path: string;
    readonly deleted: boolean;
    readonly restoredFrom: string | null;
  };
};

export type AppChangePage = {
  readonly clientName: string | null;
  readonly changes: readonly AppChange[];
  readonly nextCursor: string | null;
};

export const defaultAppChangeLimit = 50;

/** Only the owner of a grant reads its changes, and only while it exists. */
export function listAppChanges(
  store: WorkspaceAdminStore,
  actor: Actor,
  grantId: string,
  page: { readonly cursor: string | null; readonly limit: number | null },
): Promise<Result<AppChangePage>> {
  return store.account(actor, async (tx) => {
    const app = (await tx.connectedApps()).find(
      (held) => held.grantId === grantId,
    );
    if (app === undefined) return fail('not_found');
    const { changes, nextCursor } = await tx.appChanges(
      grantId,
      page.cursor,
      page.limit ?? defaultAppChangeLimit,
    );
    return ok({ clientName: app.clientName, changes, nextCursor });
  });
}
