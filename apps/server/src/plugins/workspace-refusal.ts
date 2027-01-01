/** The refusals of a request that makes, shares or removes a workspace. */
export const workspaceTitles = {
  last_workspace: 'Keep at least one workspace in which you can write.',
  workspace_deleted: 'The workspace was deleted.',
  workspace_id_taken: 'This workspace ID cannot be used.',
  member_limit: 'The workspace member limit would be exceeded.',
} as const;

export const workspaceStatus = {
  last_workspace: { status: 409, code: 'last_workspace' },
  workspace_deleted: { status: 409, code: 'workspace_deleted' },
  workspace_id_taken: { status: 409, code: 'workspace_id_taken' },
  member_limit: { status: 403, code: 'member_limit' },
} as const;
