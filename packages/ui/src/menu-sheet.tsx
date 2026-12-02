import {
  Fragment,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { Button } from './controls.tsx';
import { Dialog, DialogBody, DialogFooter } from './dialog.tsx';
import {
  menuSheetKeyIndex,
  readMenuSheet,
  startsGroup,
  type MenuSheetNavigation,
} from './menu-groups.ts';
import { menuButtons, MenuRow, type MenuItem } from './menu-row.tsx';
import { Divider, Inset, Stack } from './primitives.tsx';

export default function MenuSheet({
  id,
  label,
  items,
  pinned,
  header,
  onClose,
}: {
  readonly id: string;
  readonly label: string;
  readonly items: readonly MenuItem[];
  readonly pinned: readonly MenuItem[];
  readonly header?: ReactNode;
  readonly onClose: (restoreFocus: boolean) => void;
}): ReactNode {
  const [navigation, setNavigation] = useState<MenuSheetNavigation>({
    path: [],
    focus: null,
  });
  const [showFocus, setShowFocus] = useState(true);
  const list = useRef<HTMLDivElement>(null);
  const actions = useRef<HTMLDivElement>(null);
  const current = readMenuSheet([...items, ...pinned], navigation);
  if (current.navigation !== navigation) setNavigation(current.navigation);
  const { submenu } = current;
  const choices = submenu?.submenu ?? items;
  const leadingSlot = [...choices, ...pinned].some(
    (item) => item.icon !== undefined,
  );
  useLayoutEffect(() => {
    const id = navigation.focus;
    if (id === null || !list.current) return;
    const options = menuButtons(list.current, actions.current);
    (
      options.find((option) => option.dataset.menuRow === id) ??
      options[0] ??
      list.current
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
    const buttons = menuButtons(list.current, actions.current);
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
      title={submenu?.label ?? label}
      titleId={id + '-title'}
      panelId={id}
      onClose={() => onClose(true)}
    >
      <DialogBody>
        {submenu === undefined ? header : null}
        <Stack
          ref={list}
          role="menu"
          aria-label={submenu?.label ?? label}
          gap={0}
          tabIndex={-1}
          onPointerDown={pointer}
          onKeyDown={keys}
        >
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
        </Stack>
      </DialogBody>
      {submenu ? (
        <DialogFooter>
          <Button variant="secondary" onClick={back}>
            Back
          </Button>
        </DialogFooter>
      ) : pinned.length > 0 ? (
        <DialogFooter>
          <Stack
            ref={actions}
            gap={0}
            role="menu"
            aria-label={label + ' actions'}
            onPointerDown={pointer}
            onKeyDown={keys}
          >
            {pinned.map((item) => (
              <MenuRow
                key={item.id}
                item={item}
                leadingSlot={leadingSlot}
                showFocus={showFocus}
                tabIndex={0}
                onRun={run}
              />
            ))}
          </Stack>
        </DialogFooter>
      ) : null}
    </Dialog>
  );
}
