/** The name of the screen that lists every tag of the workspace. */
export const tagsTitle = 'Tags';

export function tagsAddress(workspaceId: string): string {
  return `/w/${workspaceId}/tags`;
}
