import type { KeyboardEvent, ReactNode, RefObject } from 'react';
import { TextField } from './controls.tsx';
import { menuButtons } from './menu-row.tsx';
import type { MenuSearch } from './menu-search.ts';

/**
 * The keys of the field.
 *
 * Down Arrow moves to the first row, Enter runs it, and Escape clears a
 * query before it closes the menu. Every other key, Home and End too, stays
 * with the text. While an input method composes a word, every key belongs to
 * the composition, so Enter that confirms a candidate does not run a row.
 */
export function onMenuSearchKey(
  event: KeyboardEvent<HTMLInputElement>,
  {
    rows,
    runFirst,
    query,
    onQuery,
  }: {
    readonly rows: RefObject<HTMLElement | null>;
    readonly runFirst: () => void;
    readonly query: string;
    readonly onQuery: (query: string) => void;
  },
): void {
  if (event.nativeEvent.isComposing) return;
  if (event.key === 'Escape' && query !== '') {
    event.preventDefault();
    event.stopPropagation();
    onQuery('');
  } else if (event.key === 'ArrowDown') {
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
  // A dialog closes on Escape before the field sees it. A query marks the
  // field as a local popup, so the first Escape clears the query.
  return (
    <div data-dialog-escape={query === '' ? undefined : 'local'}>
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
    </div>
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
