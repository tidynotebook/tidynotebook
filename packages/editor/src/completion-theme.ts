/** The look of the list of `[[` and of the slash menu, which CodeMirror draws. */
export const completionRules: Readonly<Record<string, Record<string, string>>> =
  {
    // The list fills the height that the room at the caret gives the tooltip
    // and scrolls inside it, so a short room above the keyboard of a phone
    // cuts no row out of reach.
    '.cm-tooltip.cm-tooltip-autocomplete': {
      overflow: 'hidden',
      display: 'flex',
      flexDirection: 'column',
    },
    '.cm-tooltip.cm-tooltip-autocomplete > ul': {
      minHeight: '0',
      fontFamily: 'var(--font-sans)',
      fontSize: 'var(--text-body)',
      maxHeight: 'calc(var(--spacing) * 72)',
      minWidth: 'calc(var(--spacing) * 56)',
    },
    '.cm-tooltip.cm-tooltip-autocomplete > ul > li': {
      display: 'flex',
      alignItems: 'center',
      gap: 'calc(var(--spacing) * 2)',
      minHeight: 'var(--spacing-compact-control)',
      paddingBlock: '0',
      paddingInline: 'calc(var(--spacing) * 2)',
      borderRadius: 'var(--radius-md)',
      color: 'var(--notes-text)',
      lineHeight: 'var(--text-body--line-height)',
      fontWeight: 'var(--text-body--font-weight)',
    },
    '.cm-tooltip.cm-tooltip-autocomplete > ul > completion-section': {
      display: 'block',
      border: '0',
      paddingBlock: 'calc(var(--spacing) * 2) var(--spacing)',
      paddingInline: 'calc(var(--spacing) * 2)',
      color: 'var(--notes-text-muted)',
      fontSize: 'var(--text-secondary)',
      fontWeight: 'var(--text-secondary--font-weight)',
      lineHeight: 'var(--text-secondary--line-height)',
      opacity: '1',
    },
    '.cm-tooltip.cm-tooltip-autocomplete > ul > li:hover': {
      backgroundColor: 'var(--notes-surface-hover)',
      color: 'var(--notes-text-strong)',
    },
    '.cm-tooltip.cm-tooltip-autocomplete > ul > li[aria-selected]': {
      backgroundColor: 'var(--notes-surface-active)',
      color: 'var(--notes-text-strong)',
      fontWeight: 'var(--text-label--font-weight)',
    },
    '.cm-completionLabel': { color: 'inherit' },
    '.cm-completionMatchedText': {
      textDecoration: 'none',
      fontWeight: 'var(--text-label--font-weight)',
    },
    '.cm-completionDetail': {
      color: 'var(--notes-text-muted)',
      fontSize: 'var(--text-secondary)',
      fontStyle: 'normal',
      fontWeight: 'var(--text-secondary--font-weight)',
      lineHeight: 'var(--text-secondary--line-height)',
      marginInlineStart: 'auto',
    },
    '.cm-completionIcon': { display: 'none' },
  };
