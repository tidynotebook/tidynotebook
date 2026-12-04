import {
  Fragment,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { Dialog } from './dialog.tsx';
import {
  menuSheetKeyIndex,
  readMenuSheet,
  startsGroup,
  type MenuSheetNavigation,
} from './menu-groups.ts';
import { menuButtons, MenuRow, type MenuItem } from './menu-row.tsx';
import { Divider, Inset, Stack } from './primitives.tsx';
import { Region } from './scroll-region.tsx';

export default function MenuSheet({
  id,
  label,
  items,
  pinned,
  header,
  information,
  onClose,
}: {
  readonly id: string;
  readonly label: string;
  readonly items: readonly MenuItem[];
  readonly pinned: readonly MenuItem[];
  readonly header?: ReactNode;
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
  const choices = submenu?.submenu ?? items;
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
    onClose(true);
    item.onSelect?.();
  };
  const pointer = () => setShowFocus(false);
  const keys = (event: KeyboardEvent<HTMLDivElement>) => {
    setShowFocus(true);
    const buttons = menuButtons(event.currentTarget);
    const index = buttons.findIndex((button) => button === event.target);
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
        className="min-h-0"
        tabIndex={-1}
        onPointerDown={pointer}
        onKeyDown={keys}
      >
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
