/**
 * The look of a note in the HTML file that leaves the application.
 *
 * The file has no reset, so the browser gives headings, lists and paragraphs
 * their weight and their space. These classes add the sizes, the colours and
 * the cards of the published page. Its own classes reach an element through
 * its place in the note, and here each element gets its own.
 */
import { noteProseClassName } from './static.ts';

export const noteFileLook = {
  body: 'm-0 bg-app font-sans text-strong antialiased',
  note: `mx-auto box-border w-full max-w-note px-6 py-12 ${noteProseClassName} text-note text-strong`,
  name: 'text-note-h1 tracking-display',
} as const;

const card = 'border border-edge-subtle bg-surface';
const block = `${card} rounded-lg px-4 font-mono text-note-mono`;
const cell = `max-w-table-cell min-w-table-cell-min border border-edge-subtle px-3 py-2 align-top`;

const tags: Readonly<Record<string, string>> = {
  h1: 'text-note-h1 tracking-display',
  h2: 'text-note-h2 tracking-heading',
  h3: 'text-note-h3 tracking-heading',
  h4: 'text-note-h4',
  h5: 'text-note-h5',
  h6: 'text-note-h6',
  a: 'text-accent',
  del: 'text-muted',
  s: 'text-muted',
  strike: 'text-muted',
  blockquote: 'm-0 text-muted',
  figure: 'relative m-0',
  code: 'rounded-sm bg-hover px-1 font-mono text-note-mono',
  kbd: `${card} rounded-sm px-1 font-mono text-note-mono`,
  sub: 'text-note-script',
  sup: 'text-note-script',
  small: 'text-note-small',
  summary: 'cursor-pointer',
  img: 'h-auto max-w-full rounded-lg',
  hr: 'border-0 border-t border-edge-line',
  table: 'border-collapse text-note-mono',
  th: `${cell} bg-surface`,
  td: cell,
  input:
    'absolute -start-note-list-indent top-note-list-marker-offset m-0 size-4 text-note',
};

const parts: Readonly<Record<string, string>> = {
  'task-list-item': 'relative list-none',
  'notes-task-mark': 'hidden',
  'notes-alert': 'm-0 text-ink',
  'notes-alert-title': 'text-strong',
  'notes-code-label':
    'absolute top-3 left-4 font-mono text-secondary text-muted',
  'notes-code-keyword': 'text-syntax-keyword',
  'notes-code-string': 'text-syntax-string',
  'notes-code-comment': 'text-syntax-comment italic',
  'notes-code-number': 'text-syntax-number',
  'notes-code-tag': 'text-syntax-tag',
  'notes-code-attribute': 'text-syntax-attribute',
  'notes-code-punctuation': 'text-syntax-punctuation',
  'notes-code-invalid': 'text-danger',
  'notes-math-display': 'block overflow-x-auto',
  footnotes: 'border-0 border-t border-edge-line text-note-small',
};

/** The classes of one element of a note. */
export function noteElementLook(
  tag: string,
  names: readonly string[],
  parent: string,
): string {
  const named = names.flatMap((name) =>
    Object.hasOwn(parts, name) ? [parts[name] ?? ''] : [],
  );
  if (named.length > 0) return named.join(' ');
  if (tag === 'code' && parent === 'pre') return 'font-mono';
  if (tag === 'th' && !names.some((name) => name.startsWith('align-')))
    return `${cell} bg-surface text-start`;
  if (tag === 'pre')
    return `${block} ${names.includes('with-label') ? 'pt-12 pb-3' : 'py-3'}`;
  return Object.hasOwn(tags, tag) ? (tags[tag] ?? '') : '';
}
