/** Opens the share window of the system. Only a press of a person can do it. */
export async function shareContent(
  data: ShareData,
): Promise<'shared' | 'closed' | 'failed'> {
  try {
    await navigator.share(data);
    return 'shared';
  } catch (error) {
    return error instanceof DOMException && error.name === 'AbortError'
      ? 'closed'
      : 'failed';
  }
}
