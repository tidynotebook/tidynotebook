import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { Link } from 'react-router';
import { favoriteKey, type Favorite } from '@tidynotebook/core';
import {
  AnchoredMenu,
  ArrowDownIcon,
  ArrowUpIcon,
  FileTextIcon,
  FolderIcon,
  IconButton,
  IconSlot,
  Inline,
  ListRow,
  MoreIcon,
  SectionHeading,
  Stack,
  type MenuAnchor,
  type MenuItem,
} from '@tidynotebook/ui';
import {
  favouriteRows,
  moveToPlace,
  type FavouriteRow,
} from '../lib/favourites.ts';
import type { DragItem } from '../lib/folder-moves.ts';
import { favouriteLabel } from '../lib/note-menu.ts';
import {
  rowSpacerClassName,
  treeDisclosureSlotClassName,
  treeListClassName,
  treeRowClassName,
  treeRowNameClassName,
} from '../lib/tree-row.ts';
import { preloadNoteOnFocus, preloadNoteOnPointer } from '../note-modules.ts';
import { actionIcon } from './action-icons.tsx';
import { useFavourites } from './favourites-context.ts';
import { anchorOf } from './tree-anchor.ts';
import type { TreeDrag } from './tree-drag.ts';
import type { ShellFrameModel } from './use-shell-frame.ts';

const headingId = 'sidebar-favourites';

type OpenMenu = {
  readonly key: string;
  readonly anchor: MenuAnchor;
  readonly keyboard: boolean;
};

/** A row that a pointer drags, and the place that it would take now. */
type Reorder = { readonly key: string; readonly to: number };

function favouriteOfDrag(item: DragItem): Favorite {
  return item.kind === 'note'
    ? { kind: 'note', fileId: item.fileId }
    : { kind: 'folder', path: item.folder };
}

function placed(
  rows: readonly FavouriteRow[],
  reorder: Reorder | null,
): readonly FavouriteRow[] {
  const from = rows.findIndex((row) => favoriteKey(row.item) === reorder?.key);
  const row = rows[from];
  return reorder === null || row === undefined
    ? rows
    : rows.toSpliced(from, 1).toSpliced(reorder.to, 0, row);
}

/** The notes and folders that the person put above the tree. */
export function SidebarFavourites({
  frame,
  drag,
}: {
  readonly frame: ShellFrameModel;
  readonly drag: TreeDrag;
}): ReactNode {
  const { workspaceId, fileId, files, folders, folderCreation, sidebar } =
    frame;
  const favourites = useFavourites();
  const rows = useMemo(
    () => favouriteRows(favourites.list, files.notes, folders.known),
    [favourites.list, files.notes, folders.known],
  );
  const [menu, setMenu] = useState<OpenMenu | null>(null);
  const [reorder, setReorder] = useState<Reorder | null>(null);
  const [dropping, setDropping] = useState(false);
  const [status, setStatus] = useState('');
  const section = useRef<HTMLElement>(null);
  const controls = useRef(new Map<string, HTMLElement>());
  const focusNext = useRef<string | null>(null);

  // A row that changes its place loses the focus in the document.
  useEffect(() => {
    if (focusNext.current === null) return;
    controls.current.get(focusNext.current)?.focus();
    focusNext.current = null;
  }, [rows]);

  if (rows.length === 0 && favourites.problem === null) return null;

  function move(from: number, to: number, keepFocus: boolean): void {
    const row = rows[from];
    const change = moveToPlace(rows, from, to);
    if (row === undefined || change === null) return;
    if (keepFocus) focusNext.current = favoriteKey(row.item);
    favourites.change([change]);
    setStatus(`${row.name}, ${String(to + 1)} of ${String(rows.length)}`);
  }

  function remove(at: number): void {
    const row = rows[at];
    if (row === undefined) return;
    const next = rows[at + 1] ?? rows[at - 1];
    if (next === undefined)
      section.current?.nextElementSibling?.querySelector('a')?.focus();
    else focusNext.current = favoriteKey(next.item);
    favourites.change([{ type: 'remove', item: row.item }]);
    setStatus(`${row.name} is not a favourite now.`);
  }

  function showFolder(path: string): void {
    void import('../features/folders/created-folder-reveal.ts').then(
      (module) => folderCreation.reveal(path, module.createFolderReveal),
      () => folders.select(path),
    );
  }

  function onKeyDown(event: KeyboardEvent, at: number): void {
    if (!event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
    event.preventDefault();
    move(at, event.key === 'ArrowUp' ? at - 1 : at + 1, true);
  }

  function menuItems(at: number): readonly MenuItem[] {
    return [
      {
        id: 'move-up',
        label: 'Move up',
        icon: <ArrowUpIcon />,
        disabled: at === 0,
        onSelect: () => move(at, at - 1, true),
      },
      {
        id: 'move-down',
        label: 'Move down',
        icon: <ArrowDownIcon />,
        disabled: at === rows.length - 1,
        onSelect: () => move(at, at + 1, true),
      },
      {
        id: 'favourite',
        label: favouriteLabel(true),
        icon: actionIcon('favourite'),
        onSelect: () => remove(at),
      },
    ];
  }

  const menuAt = rows.findIndex((row) => favoriteKey(row.item) === menu?.key);
  const menuRow = rows[menuAt];
  return (
    <Stack
      as="section"
      gap={0.5}
      pad={0}
      ref={section}
      className={`ui-sidebar-tree-items rounded-md ${dropping ? 'ring-2 ring-inset ring-focus' : ''}`}
      aria-labelledby={headingId}
      onDragOver={(event) => {
        if (drag.items === null) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        setDropping(true);
      }}
      onDragLeave={() => setDropping(false)}
      onDrop={(event) => {
        setDropping(false);
        if (drag.items === null) return;
        event.preventDefault();
        const added = drag.items.map(favouriteOfDrag);
        if (!favourites.holds(added)) favourites.toggle(added);
        drag.end();
      }}
    >
      <div className="ui-sidebar-message">
        <SectionHeading id={headingId} label="Favourites" />
      </div>
      <Stack as="ul" gap={0.5} pad={0} className={treeListClassName}>
        {placed(rows, reorder).map((row, at) => {
          const key = favoriteKey(row.item);
          return (
            <FavouriteItem
              key={key}
              row={row}
              workspaceId={workspaceId}
              open={row.item.kind === 'note' && row.item.fileId === fileId}
              dragging={reorder?.key === key}
              register={(element) => {
                if (element === null) controls.current.delete(key);
                else controls.current.set(key, element);
              }}
              onNavigate={sidebar.closeDrawer}
              onShowFolder={showFolder}
              onKeyDown={(event) => onKeyDown(event, at)}
              onMenu={(anchor, keyboard) => setMenu({ key, anchor, keyboard })}
              onDragStart={() => setReorder({ key, to: at })}
              onDragOver={() => {
                if (reorder !== null && reorder.to !== at)
                  setReorder({ ...reorder, to: at });
              }}
              onDragEnd={(dropped) => {
                const from = rows.findIndex(
                  (entry) => favoriteKey(entry.item) === reorder?.key,
                );
                if (dropped && reorder !== null) move(from, reorder.to, false);
                setReorder(null);
              }}
              reordering={reorder !== null}
            />
          );
        })}
      </Stack>
      {favourites.problem === null ? null : (
        <p
          className="ui-sidebar-message text-secondary text-danger"
          role="alert"
        >
          {favourites.problem}
        </p>
      )}
      <span className="sr-only" role="status">
        {status}
      </span>
      {menu === null || menuRow === undefined ? null : (
        <AnchoredMenu
          label={`Actions for the favourite ${menuRow.name}`}
          anchor={menu.anchor}
          keyboard={menu.keyboard}
          items={menuItems(menuAt)}
          onClose={(restoreFocus) => {
            setMenu(null);
            if (restoreFocus) controls.current.get(menu.key)?.focus();
          }}
        />
      )}
    </Stack>
  );
}

function FavouriteItem({
  row,
  workspaceId,
  open,
  dragging,
  reordering,
  register,
  onNavigate,
  onShowFolder,
  onKeyDown,
  onMenu,
  onDragStart,
  onDragOver,
  onDragEnd,
}: {
  readonly row: FavouriteRow;
  readonly workspaceId: string;
  readonly open: boolean;
  readonly dragging: boolean;
  readonly reordering: boolean;
  readonly register: (element: HTMLElement | null) => void;
  readonly onNavigate: () => void;
  readonly onShowFolder: (path: string) => void;
  readonly onKeyDown: (event: KeyboardEvent) => void;
  readonly onMenu: (anchor: MenuAnchor, keyboard: boolean) => void;
  readonly onDragStart: () => void;
  readonly onDragOver: () => void;
  readonly onDragEnd: (dropped: boolean) => void;
}): ReactNode {
  const { item, name, path } = row;
  const nameClassName = `${treeRowNameClassName} flex items-center gap-2 min-w-0 flex-1 coarse:h-touch-target`;
  const content = (
    <>
      <span className="inline-flex shrink-0 items-center" aria-hidden="true">
        {item.kind === 'note' ? <FileTextIcon /> : <FolderIcon />}
      </span>
      <span className="min-w-0 flex-1 truncate" data-tooltip={path}>
        {name}
      </span>
    </>
  );
  return (
    <li
      draggable
      onKeyDown={onKeyDown}
      onContextMenu={(event) => {
        event.preventDefault();
        onMenu(
          { top: event.clientY, left: event.clientX, width: 0, height: 0 },
          false,
        );
      }}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('application/x-tidynotebook-favourite', '');
        onDragStart();
      }}
      onDragOver={(event) => {
        if (!reordering) return;
        event.preventDefault();
        onDragOver();
      }}
      onDrop={(event) => {
        if (reordering) event.preventDefault();
      }}
      onDragEnd={(event) => onDragEnd(event.dataTransfer.dropEffect !== 'none')}
    >
      <ListRow
        as="div"
        density="tree"
        ownsTouchTarget
        className={`${treeRowClassName({ wrapOnPhone: true, ownsTouchTarget: true, open })} ${dragging ? 'opacity-50' : ''}`}
      >
        <Inline gap={1} className="ui-sidebar-leading min-w-0 flex-1">
          <IconSlot
            className={`${rowSpacerClassName} ${treeDisclosureSlotClassName}`}
            aria-hidden="true"
          />
          {item.kind === 'note' ? (
            <Link
              ref={register}
              draggable={false}
              className={nameClassName}
              to={`/w/${workspaceId}/notes/${item.fileId}`}
              aria-current={open ? 'page' : undefined}
              onFocus={preloadNoteOnFocus}
              onPointerEnter={preloadNoteOnPointer}
              onClick={onNavigate}
            >
              {content}
            </Link>
          ) : (
            <button
              ref={register}
              type="button"
              className={nameClassName}
              onClick={() => onShowFolder(item.path)}
            >
              {content}
            </button>
          )}
        </Inline>
        <IconButton
          size="row"
          slotClassName="ui-sidebar-slot"
          label={`Actions for the favourite ${name}`}
          aria-haspopup="menu"
          reveal
          className="ui-sidebar-row-menu"
          onClick={(event) =>
            onMenu(anchorOf(event.currentTarget), event.detail === 0)
          }
          glyph={<MoreIcon className="text-muted" />}
        />
      </ListRow>
    </li>
  );
}
