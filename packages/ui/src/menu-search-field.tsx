import type { KeyboardEvent, ReactNode, RefObject } from 'react';
import { TextField } from './controls.tsx';
import { menuButtons } from './menu-row.tsx';
import type { MenuSearch } from './menu-search.ts';

/**
 * The keys of the field.
 *
 * Down Arrow moves to the first row and Enter runs it. Every other key,
 * Home and End too, stays with the text.
 */
export function onMenuSearchKey(
  event: KeyboardEvent<HTMLInputElement>,
  rows: RefObject<HTMLElement | null>,
  runFirst: () => void,
): void {
  if (event.key === 'ArrowDown') {
    const first = menuButtons(rows.current)[0];
    if (first === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    first.focus();
  } else if (event.key === 'Enter') {
    event.preventDefault();
    runFirst();
  }
}

export function MenuSearchField({
  id,
  search,
  query,
  inputRef,
  onQuery,
  onKeyDown,
}: {
  readonly id: string;
  readonly search: MenuSearch;
  readonly query: string;
  readonly inputRef: RefObject<HTMLInputElement | null>;
  readonly onQuery: (query: string) => void;
  readonly onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
}): ReactNode {
  return (
    <TextField
      id={`${id}-search`}
      label={search.label}
      hideLabel
      listSearch
      inputType="search"
      autoComplete="off"
      placeholder={search.placeholder ?? search.label}
      value={query}
      inputRef={inputRef}
      onChange={onQuery}
      onKeyDown={onKeyDown}
    />
  );
}

/**
 * The quiet line that says no row matches.
 *
 * The status region stays in the document while the field is open, so a
 * screen reader hears the line when it appears and not only when it is
 * already there.
 */
export function MenuSearchStatus({
  search,
  query,
  empty,
}: {
  readonly search: MenuSearch;
  readonly query: string;
  readonly empty: boolean;
}): ReactNode {
  return (
    <p
      role="status"
      className={empty ? 'm-0 px-2 py-2 text-body text-muted' : 'sr-only'}
    >
      {empty ? search.empty(query.trim()) : ''}
    </p>
  );
}
