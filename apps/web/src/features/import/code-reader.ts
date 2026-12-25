/** Answers for each line, in order, whether it is in a block of code. */
export function codeReader(): (line: string) => boolean {
  let open = '';
  return (line) => {
    const [, marks = '', rest = ''] =
      /^[\s>]*(`{3,}|~{3,})(.*)$/.exec(line) ?? [];
    if (open === '') {
      open = marks;
      return marks !== '';
    }
    if (marks.startsWith(open) && rest.trim() === '') open = '';
    return true;
  };
}
