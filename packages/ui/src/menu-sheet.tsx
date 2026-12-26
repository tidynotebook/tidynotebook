import { flushSync } from 'react-dom';
import {
  Fragment,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { Dialog } from './dialog.tsx';
import { startsGroup } from './menu-groups.ts';
import {
  menuSheetKeyIndex,
  readMenuSheet,
  type MenuSheetNavigation,
} from './menu-sheet-navigation.ts';
import { menuButtons } from './menu-buttons.ts';
import { MenuRow, type MenuItem } from './menu-row.tsx';
import { Divider, Inset, Stack } from './primitives.tsx';
import { Region } from './scroll-region.tsx';
import { isComposingKey } from './composition.ts';
import { filterMenuItems, type MenuSearch } from './menu-search.ts';
import { MenuSearchField, MenuSearchStatus } from './menu-search-field.tsx';
import { onMenuSearchKey } from './menu-search-key.ts';

export default function MenuSheet({
  id,
  label,
  items,
  pinned,
  header,
  search,
  information,
  onClose,
}: {
  readonly id: string;
  readonly label: string;
  readonly items: readonly MenuItem[];
  readonly pinned: readonly MenuItem[];
  readonly header?: ReactNode;
  readonly search?: MenuSearch | undefined;
  readonly information?: ReactNode;
  readonly onClose: (restoreFocus: boolean) => void;
}): ReactNode {
  const [navigation, setNavigation] = useState<MenuSheetNavigation>({
    path: [],
    focus: null,
  });
  const [showFocus, setShowFocus] = useState(true);
  const menu = useRef<HTMLDivElement>(null);
  const current = readMenuSheet([...items, ...pinned], navigation);
  if (current.navigation !== navigation) setNavigation(current.navigation);
  const { submenu } = current;
  const title = submenu?.label ?? label;
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const searching = search !== undefined && submenu === undefined;
  const choices =
    submenu?.submenu ?? (searching ? filterMenuItems(items, query) : items);
  const actions = submenu ? [] : pinned;
  const leadingSlot = [...choices, ...actions].some(
    (item) => item.icon !== undefined,
  );
  useLayoutEffect(() => {
    const id = navigation.focus;
    if (id === null || !menu.current) return;
    const options = menuButtons(menu.current);
    (
      options.find((option) => option.dataset.menuRow === id) ??
      options[0] ??
      menu.current
    ).focus();
  }, [navigation]);
  const back = () => {
    setNavigation({
      path: navigation.path.slice(0, -1),
      focus: submenu?.id ?? null,
    });
  };
  const run = (item: MenuItem) => {
    if (item.submenu) {
      setNavigation({ path: [...navigation.path, item.id], focus: '' });
      return;
    }
    // The page is inert until the sheet is gone, and a phone opens its keyboard
    // only for a focus inside the tap. So the sheet closes before the action.
    flushSync(() => onClose(true));
    item.onSelect?.();
  };
  const pointer = () => setShowFocus(false);
  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    setShowFocus(true);
    if (event.target === searchRef.current) return;
    if (
      searching &&
      query !== '' &&
      event.key === 'Escape' &&
      !isComposingKey(event.nativeEvent)
    ) {
      event.preventDefault();
      setQuery('');
      searchRef.current?.focus();
      return;
    }
    const buttons = menuButtons(event.currentTarget);
    const index = buttons.findIndex((button) => button === event.target);
    if (searching && index === 0 && event.key === 'ArrowUp') {
      event.preventDefault();
      searchRef.current?.focus();
      return;
    }
    const next = menuSheetKeyIndex(event.key, index, buttons.length);
    if (next < 0) return;
    event.preventDefault();
    buttons[next]?.focus();
  };
  return (
    <Dialog
      open
      narrowSheet
      title={title}
      titleId={id + '-title'}
      panelId={id}
      onClose={() => onClose(true)}
      onBack={submenu ? back : undefined}
    >
      <Stack
        ref={menu}
        role="menu"
        aria-labelledby={id + '-title'}
        // The Dialog closes on Escape before this list reads it. A query
        // marks the list as a local popup, so the first Escape clears it.
        data-dialog-escape={searching && query !== '' ? 'local' : undefined}
        className="min-h-0"
        tabIndex={-1}
        onPointerDown={pointer}
        onKeyDown={keys}
      >
        {searching ? (
          <Inset padX={{ fine: 2, coarse: 3 }} padY={1} role="presentation">
            <MenuSearchField
              id={id}
              search={search}
              query={query}
              inputRef={searchRef}
              onQuery={setQuery}
              onKeyDown={(event) =>
                onMenuSearchKey(event, {
                  rows: menu,
                  query,
                  onQuery: setQuery,
                  runFirst: () => {
                    const first = choices.find((item) => !item.disabled);
                    if (first) run(first);
                  },
                })
              }
            />
          </Inset>
        ) : null}
        <Region pad={1}>
          {submenu === undefined && header !== undefined ? (
            <Inset padX={{ fine: 2, coarse: 3 }} padY={1}>
              {header}
            </Inset>
          ) : null}
          {choices.map((item, index) => (
            <Fragment key={item.id}>
              {startsGroup(choices, index) ? (
                <Inset padY={1}>
                  <Divider />
                </Inset>
              ) : null}
              <MenuRow
                item={item}
                leadingSlot={leadingSlot}
                showFocus={showFocus}
                tabIndex={0}
                onRun={run}
              />
            </Fragment>
          ))}
          {searching ? (
            <MenuSearchStatus
              search={search}
              query={query}
              empty={choices.length === 0}
            />
          ) : null}
        </Region>
        {actions.length === 0 ? null : (
          <Region
            scroll="none"
            edge="top"
            padX={1}
            padY={1}
            role="group"
            aria-label="Actions"
            data-edge-always={choices.length > 0 ? '' : undefined}
            data-menu-sheet-actions=""
            className="before:inset-x-1"
          >
            {actions.map((item) => (
              <MenuRow
                key={item.id}
                item={item}
                leadingSlot={leadingSlot}
                showFocus={showFocus}
                tabIndex={0}
                onRun={run}
              />
            ))}
          </Region>
        )}
        {submenu === undefined && information !== undefined ? (
          <Inset pad={1}>{information}</Inset>
        ) : null}
      </Stack>
      <div aria-hidden="true" className="h-safe shrink-0" />
    </Dialog>
  );
}
