import { type ComponentPropsWithRef, type ReactNode } from 'react';
import { useCommandSheet } from './use-command-sheet.ts';
import { commandLayoutClasses } from './command-layout-classes.ts';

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
