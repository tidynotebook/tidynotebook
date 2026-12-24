import {
  isOAuthAreaScope,
  type AppChange,
  type ConnectedAppRecord,
} from '@tidynotebook/core';

export type ConnectedAppRow = {
  grant_id: string;
  client_id: string;
  client_name: string | null;
  scopes: string[];
  last_used_at: Date | null;
};

/** The narrow function returns metadata only. An unknown scope is a fault. */
export function connectedAppOf(row: ConnectedAppRow): ConnectedAppRecord {
  return {
    grantId: row.grant_id,
    clientId: row.client_id,
    clientName: row.client_name,
    scopes: row.scopes.map((scope) => {
      if (!isOAuthAreaScope(scope))
        throw new Error('The connected app has unknown access.');
      return scope;
    }),
    lastUsedAt: row.last_used_at?.toISOString() ?? null,
  };
}

export type AppChangeRow = {
  micros: string;
  at: Date;
  workspace_id: string;
  changeset_id: string;
  revision_id: string;
  file_id: string;
  kind: string;
  path: string;
  deleted: boolean;
  before_revision_id: string | null;
  before_path: string | null;
  before_deleted: boolean | null;
  before_same_app: boolean;
  link_update: boolean;
  head_revision_id: string;
  head_path: string;
  head_deleted: boolean;
  head_restored_from: string | null;
};

export function appChangeOf(row: AppChangeRow): AppChange {
  return {
    workspaceId: row.workspace_id,
    changesetId: row.changeset_id,
    revisionId: row.revision_id,
    fileId: row.file_id,
    kind: row.kind === 'note' ? 'note' : 'attachment',
    path: row.path,
    deleted: row.deleted,
    at: row.at.toISOString(),
    before:
      row.before_revision_id === null || row.before_path === null
        ? null
        : {
            revisionId: row.before_revision_id,
            path: row.before_path,
            deleted: row.before_deleted === true,
            sameApp: row.before_same_app,
          },
    linkUpdate: row.link_update,
    file: {
      headRevisionId: row.head_revision_id,
      path: row.head_path,
      deleted: row.head_deleted,
      restoredFrom: row.head_restored_from,
    },
  };
}

/**
 * The place of one row in the order of the list. The time keeps its
 * microseconds, which an ISO time of JavaScript loses.
 */
export function appChangeCursor(
  row: Pick<AppChangeRow, 'micros' | 'changeset_id' | 'revision_id'>,
): string {
  return `${row.micros}.${row.changeset_id}.${row.revision_id}`;
}
