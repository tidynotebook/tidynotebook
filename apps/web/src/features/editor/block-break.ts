/** What goes between the end of a note and a new block. */
export function blockBreakAfter(text: string): string {
  if (text.trim() === '') return '';
  return text.endsWith('\n\n') ? '' : text.endsWith('\n') ? '\n' : '\n\n';
}
