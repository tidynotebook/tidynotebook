import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router';
import { favoriteKey, type Favorite } from '@tidynotebook/core';
import {
  AnchoredMenu,
  FileTextIcon,
  FolderIcon,
  IconButton,
  IconSlot,
  Inline,
  ListRow,
  MoreIcon,
  SearchIcon,
  SectionHeading,
  Stack,
  type MenuItem,
} from '@tidynotebook/ui';
import type { FavouriteRow } from '../lib/favourites.ts';
import { favouriteLabel } from '../lib/note-menu.ts';
import { searchAddress, searchOfHash } from '../lib/search-address.ts';
import {
  rowSpacerClassName,
  treeDisclosureSlotClassName,
  treeListClassName,
  treeNameTextClassName,
  treeRowClassName,
  treeRowNameClassName,
} from '../lib/tree-row.ts';
import { preloadNoteOnFocus, preloadNoteOnPointer } from '../note-modules.ts';
import { actionIcon } from './action-icons.tsx';
import { anchorOf } from './tree-anchor.ts';
import type { TreeDrag } from './tree-drag.ts';
import type { ShellFrameModel } from './use-shell-frame.ts';
import {
  useSidebarFavourites,
  type FavouriteList,
} from './use-sidebar-favourites.ts';

const headingId = 'sidebar-favourites';

/** The space that gives a name the height of a touch target. */
const namePadding = { fine: 0, coarse: 3 } as const;

/** The notes, folders and searches that the person put above the tree. */
export function SidebarFavourites({
  frame,
  drag,
}: {
  readonly frame: ShellFrameModel;
  readonly drag: TreeDrag;
}): ReactNode {
  const list = useSidebarFavourites(frame, drag);
  const [dropping, setDropping] = useState(false);
  if (list.rows.length === 0 && list.problem === null) return null;
  return (
    <Stack
      as="section"
      gap={0.5}
      pad={0}
      ref={list.section}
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
        list.dropFromTree();
      }}
    >
      <div className="ui-sidebar-message">
        <SectionHeading id={headingId} label="Favourites" />
      </div>
      <Stack as="ul" gap={0.5} pad={0} className={treeListClassName}>
        {list.rows.map((row, at) => (
          <FavouriteItem
            key={favoriteKey(row.item)}
            list={list}
            row={row}
            at={at}
            frame={frame}
          />
        ))}
      </Stack>
      {list.problem === null ? null : (
        <p
          className="ui-sidebar-message text-secondary text-danger"
          role="alert"
        >
          {list.problem}
        </p>
      )}
      <span className="sr-only" role="status">
        {list.status}
      </span>
      <FavouriteMenu list={list} openDialog={frame.openDialog} />
    </Stack>
  );
}

/** The one menu of the favourites, for the row that opened it. */
function FavouriteMenu({
  list,
  openDialog,
}: {
  readonly list: FavouriteList;
  readonly openDialog: ShellFrameModel['openDialog'];
}): ReactNode {
  const { menu, menuPlace: at, rows } = list;
  const row = rows[at];
  if (menu === null || row === undefined) return null;
  const { item } = row;
  const items: readonly MenuItem[] = [
    ...(item.kind === 'search'
      ? [
          {
            id: 'rename',
            label: 'Rename',
            icon: actionIcon('rename'),
            onSelect: () => openDialog({ kind: 'rename-search', search: item }),
          },
        ]
      : []),
    {
      id: 'move-up',
      label: 'Move up',
      icon: actionIcon('move-up'),
      disabled: at === 0,
      onSelect: () => list.move(at, at - 1, true),
    },
    {
      id: 'move-down',
      label: 'Move down',
      icon: actionIcon('move-down'),
      disabled: at === rows.length - 1,
      onSelect: () => list.move(at, at + 1, true),
    },
    {
      id: 'favourite',
      label: favouriteLabel(true),
      icon: actionIcon('favourite'),
      onSelect: () => list.remove(at),
    },
  ];
  return (
    <AnchoredMenu
      label={`Actions for the favourite ${row.name}`}
      anchor={menu.anchor}
      keyboard={menu.keyboard}
      items={items}
      onClose={(restoreFocus) => list.closeMenu(restoreFocus)}
    />
  );
}

const kindIcons = {
  note: FileTextIcon,
  folder: FolderIcon,
  search: SearchIcon,
} as const;

/** Whether the page shows this note or this search now. */
function useIsOpen(
  item: Favorite,
  { workspaceId, fileId }: ShellFrameModel,
): boolean {
  const { pathname, hash } = useLocation();
  if (item.kind === 'note') return item.fileId === fileId;
  return (
    item.kind === 'search' &&
    pathname === `/w/${workspaceId}/search` &&
    searchOfHash(hash).query === item.query
  );
}

/**
 * The link of a note or of a search, or the button that shows a folder in the
 * tree.
 */
function FavouriteName({
  list,
  row,
  at,
  open,
  frame: { workspaceId, sidebar },
}: {
  readonly list: FavouriteList;
  readonly row: FavouriteRow;
  readonly at: number;
  readonly open: boolean;
  readonly frame: ShellFrameModel;
}): ReactNode {
  const { item, name, path } = row;
  const Icon = kindIcons[item.kind];
  const shared = {
    ref: (element: HTMLElement | null) =>
      list.register(favoriteKey(item), element),
    className: `${treeRowNameClassName} min-w-0 flex-1`,
    onKeyDown(event: KeyboardEvent): void {
      if (!event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
      event.preventDefault();
      list.move(at, event.key === 'ArrowUp' ? at - 1 : at + 1, true);
    },
  };
  const content = (
    <>
      <span className="inline-flex shrink-0 items-center" aria-hidden="true">
        <Icon />
      </span>
      <span className={treeNameTextClassName} data-tooltip={path}>
        {name}
      </span>
    </>
  );
  return item.kind !== 'folder' ? (
    <Inline
      as={Link}
      gap={2}
      padY={namePadding}
      {...shared}
      draggable={false}
      to={
        item.kind === 'note'
          ? `/w/${workspaceId}/notes/${item.fileId}`
          : searchAddress(workspaceId, { query: item.query, sort: 'match' })
      }
      aria-current={open ? 'page' : undefined}
      onFocus={item.kind === 'note' ? preloadNoteOnFocus : undefined}
      onPointerEnter={item.kind === 'note' ? preloadNoteOnPointer : undefined}
      onClick={sidebar.closeDrawer}
    >
      {content}
    </Inline>
  ) : (
    <Inline
      as="button"
      gap={2}
      padY={namePadding}
      {...shared}
      type="button"
      onClick={() => list.showFolder(item.path)}
    >
      {content}
    </Inline>
  );
}

function FavouriteItem({
  list,
  row,
  at,
  frame,
}: {
  readonly list: FavouriteList;
  readonly row: FavouriteRow;
  readonly at: number;
  readonly frame: ShellFrameModel;
}): ReactNode {
  const { item, name } = row;
  const key = favoriteKey(item);
  const open = useIsOpen(item, frame);
  return (
    <li>
      <ListRow
        as="div"
        density="tree"
        ownsTouchTarget
        className={treeRowClassName({
          wrapOnPhone: true,
          ownsTouchTarget: true,
          open,
          selected: list.dragged === key,
        })}
        draggable
        onContextMenu={(event) => {
          event.preventDefault();
          const { clientX: left, clientY: top } = event;
          list.openMenu({
            key,
            anchor: { top, left, width: 0, height: 0 },
            keyboard: false,
          });
        }}
        onDragStart={(event) => {
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData(
            'application/x-tidynotebook-favourite',
            '',
          );
          list.dragStart(key, at);
        }}
        onDragOver={(event) => {
          if (list.dragged === null) return;
          event.preventDefault();
          list.dragOver(at);
        }}
        onDrop={(event) => {
          if (list.dragged !== null) event.preventDefault();
        }}
        onDragEnd={(event) =>
          list.dragEnd(event.dataTransfer.dropEffect !== 'none')
        }
      >
        <Inline gap={1} className="ui-sidebar-leading min-w-0 flex-1">
          <IconSlot
            className={`${rowSpacerClassName} ${treeDisclosureSlotClassName}`}
            aria-hidden="true"
          />
          <FavouriteName
            list={list}
            row={row}
            at={at}
            open={open}
            frame={frame}
          />
        </Inline>
        <IconButton
          size="row"
          slotClassName="ui-sidebar-slot"
          label={`Actions for the favourite ${name}`}
          aria-haspopup="menu"
          reveal
          className="ui-sidebar-row-menu"
          onClick={(event) =>
            list.openMenu({
              key,
              anchor: anchorOf(event.currentTarget),
              keyboard: event.detail === 0,
            })
          }
          glyph={<MoreIcon className="text-muted" />}
        />
      </ListRow>
    </li>
  );
}
