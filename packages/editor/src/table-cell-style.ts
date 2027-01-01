/**
 * The cells of a table.
 *
 * Hairlines separate the cells, and no box closes the table: the text is
 * louder than its rules. Each cell keeps a border of 1 px on all sides,
 * because the measured widths and heights count it.
 */
const cell = {
  display: 'block',
  // The pictures of hidden text (`steadyLineStyle`) scroll with their cell.
  position: 'relative',
  boxSizing: 'border-box',
  minWidth: 'var(--container-table-cell-min)',
  maxWidth: 'calc(var(--container-table-cell) + var(--spacing) * 6 + 2px)',
  minHeight: 'calc(1lh + var(--spacing) * 4 + 2px)',
  paddingInline: 'calc(var(--spacing) * 3)',
  paddingBlock: 'calc(var(--spacing) * 2)',
  verticalAlign: 'top',
  border: '1px solid transparent',
  borderBlockEndColor: 'var(--notes-border-subtle)',
  whiteSpace: 'pre-wrap',
  overflowWrap: 'anywhere',
  wordBreak: 'normal',
};

export const tableCellRules = {
  // Fixed tracks keep rows aligned while text wraps at word boundaries.
  '.cm-np-table-cell': cell,
  // The header row takes the chrome fill, the heading weight and the one
  // strong rule of the table, so the rows below it need hairlines only.
  '.cm-np-table-head': {
    ...cell,
    borderBlockEndColor: 'var(--notes-border-line)',
    backgroundColor: 'var(--notes-surface)',
    fontWeight: 'var(--font-weight-note-heading)',
    color: 'var(--notes-text-strong)',
  }, // The hidden separator between two cells: a real cell that draws nothing and
  // takes no width (`live-preview/tables.ts`).
  '.cm-np-table-gap': { display: 'none' },
  // What stands between the start of a line and the start of its row: the
  // indentation of a list item and the marks of a quote. A row is a
  // `display: table-row` box and takes no padding, so this cell is where the
  // inset of a nested table lives. `live-preview/tables.ts` marks the range.
  '.cm-np-table-lead': {
    display: 'block',
    gridColumn: '1',
    gridRow: '1',
    padding: '0',
  },
  // The editor draws only the rows near the view, and it puts this class on a
  // table whose last rows are not drawn. A scrollbar there takes height that
  // the editor does not measure, so the rows below it jump.
  '.cm-np-table.cm-wrapper-partial-bottom': { scrollbarWidth: 'none' },
};
