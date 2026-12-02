import {
  Fragment,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Button } from './controls.tsx';
import { Dialog, DialogBody, DialogFooter } from './dialog.tsx';
import { resolveMenuPath, startsGroup } from './menu-groups.ts';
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
  const [path, setPath] = useState<readonly string[]>([]);
  const [showFocus, setShowFocus] = useState(true);
  const list = useRef<HTMLDivElement>(null);
  const focusRow = useRef<string | null>(null);
  const current = resolveMenuPath([...items, ...pinned], path);
  if (!current) setPath([]);
  const submenu = current?.submenu;
  const choices = submenu?.submenu ?? items;
  const leadingSlot = [...choices, ...pinned].some(
    (item) => item.icon !== undefined,
  );
  useLayoutEffect(() => {
    const id = focusRow.current;
    if (id === null || !list.current) return;
    focusRow.current = null;
    const options = menuButtons(list.current);
    (
      options.find((option) => option.dataset.menuRow === id) ?? options[0]
    )?.focus({ preventScroll: true });
  });
  const back = () => {
    focusRow.current = submenu?.id ?? null;
    setPath(path.slice(0, -1));
  };
  const run = (item: MenuItem) => {
    if (item.submenu) {
      focusRow.current = '';
      setPath([...path, item.id]);
      return;
    }
    onClose(true);
    item.onSelect?.();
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
          onPointerDown={() => setShowFocus(false)}
          onKeyDown={(event) => {
            setShowFocus(true);
            const buttons = menuButtons(event.currentTarget);
            const index = buttons.findIndex(
              (button) => button === event.target,
            );
            const delta =
              event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
            const next =
              event.key === 'Home'
                ? 0
                : event.key === 'End'
                  ? buttons.length - 1
                  : delta
                    ? (index + delta + buttons.length) % buttons.length
                    : -1;
            if (next < 0) return;
            event.preventDefault();
            buttons[next]?.focus();
          }}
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
          <Stack gap={0} role="menu" aria-label={label + ' actions'}>
            {pinned.map((item) => (
              <MenuRow
                key={item.id}
                item={item}
                leadingSlot={leadingSlot}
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
