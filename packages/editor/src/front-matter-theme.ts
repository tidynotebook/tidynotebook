/** The look of the properties of a note: one quiet card at its start. */
export const frontMatterStyle = {
  '.cm-np-front-matter': {
    fontFamily: 'var(--font-mono)',
    fontSize: 'var(--text-note-mono)',
    color: 'var(--notes-text-muted)',
    backgroundColor: 'var(--notes-surface-hover)',
    paddingInline: 'calc(var(--spacing) * 3)',
  },
  '.cm-np-front-matter.cm-np-code-fence': {
    fontSize: 'var(--text-note-reference)',
  },
  '.cm-np-front-matter-open': {
    borderStartStartRadius: 'var(--radius-lg)',
    borderStartEndRadius: 'var(--radius-lg)',
    paddingBlockStart: 'calc(var(--spacing) * 1)',
  },
  '.cm-np-front-matter-close': {
    borderEndStartRadius: 'var(--radius-lg)',
    borderEndEndRadius: 'var(--radius-lg)',
    paddingBlockEnd: 'calc(var(--spacing) * 1)',
  },
};
