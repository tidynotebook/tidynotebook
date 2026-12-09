import { useContext, type ComponentPropsWithRef, type ReactNode } from 'react';
import { focusOutlineInset } from './control-classes.ts';
import { PhoneSheetContext } from './dialog.tsx';

/**
 * The layout of the command palette: a field band, one scroll area of
 * groups, and a status band.
 *
 * One horizontal inset holds every part, so the search glyph, the text of
 * the field, a group label and the text of a row start on one line. The
 * list keeps half of the inset and each row takes the other half, which is
 * the room of its fill. The bands and the groups separate by the overlay
 * edge, so a person sees each part of the dialog on the overlay plane.
 */
export const commandLayoutClasses = {
  frame: 'flex min-h-0 flex-1 flex-col overflow-hidden',
  header:
    'flex shrink-0 items-center gap-3 border-b border-overlay-edge px-4 py-2',
  results: 'min-h-0 flex-1 overflow-y-auto overscroll-contain',
  resultsDesktop: 'max-h-96',
  /** The shared focus ring, inside the edge, as the band clips outside it. */
  field: focusOutlineInset,
  list: 'flex list-none flex-col px-2 py-2 narrow-coarse:px-1 empty:hidden',
  groupLabel:
    'px-2 pb-1 pt-3 narrow-coarse:px-3 text-group text-muted select-none',
  firstGroupLabel:
    'px-2 pb-1 pt-1 narrow-coarse:px-3 text-group text-muted select-none',
  /** A later group: the space above the edge, then the label under it. */
  groupStart: 'pt-2',
  groupDivider: 'border-t border-overlay-edge',
  message: 'px-4 py-2 text-secondary text-muted',
  footer:
    'flex shrink-0 items-center justify-between gap-3 border-t border-overlay-edge px-4 py-2 text-secondary text-muted',
} as const;

/** Whether the palette shows as a phone sheet. */
export function useCommandSheet(): boolean {
  return useContext(PhoneSheetContext);
}

/** The frame of the palette, which keeps the safe area of a phone sheet. */
export function CommandFrame({
  children,
}: {
  readonly children: ReactNode;
}): ReactNode {
  const sheet = useCommandSheet();
  return (
    <>
      <div className={commandLayoutClasses.frame}>{children}</div>
      {sheet ? <div aria-hidden="true" className="h-safe shrink-0" /> : null}
    </>
  );
}

/** The band that holds the search field. */
export function CommandHeader({
  className = '',
  ...props
}: ComponentPropsWithRef<'div'>): ReactNode {
  return (
    <div {...props} className={`${commandLayoutClasses.header} ${className}`} />
  );
}

/** The one scroll area of the groups and their messages. */
export function CommandResults({
  className = '',
  ...props
}: ComponentPropsWithRef<'div'>): ReactNode {
  const sheet = useCommandSheet();
  return (
    <div
      {...props}
      className={`${commandLayoutClasses.results} ${sheet ? '' : commandLayoutClasses.resultsDesktop} ${className}`}
    />
  );
}

/** The list of every row, which is one listbox. */
export function CommandList({
  className = '',
  ...props
}: ComponentPropsWithRef<'ul'>): ReactNode {
  return (
    <ul {...props} className={`${commandLayoutClasses.list} ${className}`} />
  );
}

/** The quiet label above a group; a later group starts with an edge. */
export function CommandGroupLabel({
  first,
  children,
}: {
  readonly first: boolean;
  readonly children: ReactNode;
}): ReactNode {
  return (
    <li
      role="presentation"
      className={
        first
          ? commandLayoutClasses.firstGroupLabel
          : commandLayoutClasses.groupStart
      }
    >
      {first ? (
        children
      ) : (
        <div
          className={`${commandLayoutClasses.groupLabel} ${commandLayoutClasses.groupDivider}`}
        >
          {children}
        </div>
      )}
    </li>
  );
}

/** A quiet sentence in the scroll area, such as an empty result. */
export function CommandMessage({
  className = '',
  ...props
}: ComponentPropsWithRef<'p'>): ReactNode {
  return (
    <p {...props} className={`${commandLayoutClasses.message} ${className}`} />
  );
}

/** The band under the results: the status and the keys. */
export function CommandFooter({
  className = '',
  ...props
}: ComponentPropsWithRef<'div'>): ReactNode {
  return (
    <div {...props} className={`${commandLayoutClasses.footer} ${className}`} />
  );
}
