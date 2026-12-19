/** The id of the message that states why a name cannot be kept. */
export function noteNameErrorId(fileId: string): string {
  return `notes-path-error-${fileId}`;
}
