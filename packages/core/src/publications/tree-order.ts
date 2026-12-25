/**
 * The order of the notes of a folder link, which is the order of the sidebar.
 *
 * At each level the folders come before the notes. Capital letters do not count,
 * and a number counts as a number. The language is fixed, because the server
 * does not know the language of the reader.
 */
const names = new Intl.Collator('en', { sensitivity: 'base', numeric: true });

const byCode = (left: string, right: string): number =>
  left < right ? -1 : Number(left > right);

export function byTreeOrder(left: string, right: string): number {
  const from = left.split('/');
  const to = right.split('/');
  for (const [level, name] of from.entries()) {
    const other = to[level] ?? '';
    const isNote = level === from.length - 1;
    if (isNote !== (level === to.length - 1)) return isNote ? 1 : -1;
    const order =
      names.compare(name.replace(/\.md$/, ''), other.replace(/\.md$/, '')) ||
      byCode(name, other);
    if (order !== 0) return order;
  }
  return 0;
}
