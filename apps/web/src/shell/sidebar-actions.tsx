import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AnchoredMenu,
  IconButton,
  Menu,
  MoreIcon,
  Toolbar,
  useToolbarOverflow,
  type MenuAnchor,
} from '@tidynotebook/ui';
import { NewFolderDialog } from '../features/folders/folders.tsx';
import {
  expandedFolders,
  folderExpansion,
  folderExpansionLabels,
} from '../lib/folder-expansion.ts';
import { noteOrderLabel, noteOrders } from '../lib/note-order.ts';
import { whenIdle } from '../lib/when-idle.ts';
import { actionIcon } from './action-icons.tsx';
import type { ShellFrameModel } from './use-shell-frame.ts';
import type { SidebarTree } from './use-sidebar-tree.ts';

/** The row of icon actions above the note tree. */
export function SidebarActions({
  frame: { readOnly, folders, newNote, newFolder },
  noteOrder,
}: {
  readonly frame: ShellFrameModel;
  readonly noteOrder: SidebarTree['noteOrder'];
}): ReactNode {
  const overflowActions = useRef<HTMLDivElement | null>(null);
  const [sortAnchor, setSortAnchor] = useState<MenuAnchor | null>(null);
  const actionLayout = useToolbarOverflow(5);
  // A finger does not rest on a button before it presses.
  useEffect(() => whenIdle(() => void NewFolderDialog.preload()), []);
  const sortItems = noteOrders.map((order) => ({
    id: order,
    ...noteOrderLabel(order),
    selected: order === noteOrder.order,
    onSelect: () => noteOrder.setOrder(order),
  }));
  const expansion = folderExpansion(folders.openFolders, folders.known);
  const expand = () =>
    folders.setOpenFolders(expandedFolders(expansion, folders.known));
  return (
    <div ref={actionLayout.ref} className="ui-drawer-actions">
      <Toolbar className="ui-drawer-actions-row ui-sidebar-actions">
        {readOnly ? null : (
          <>
            <IconButton
              size="toolbar"
              variant="ghost"

              className="ui-sidebar-action"
              label={
                folders.selected === ''
                  ? 'New note'
                  : `New note in ${folders.selected}`
              }
              tooltip="New note"
              glyph={actionIcon('new-note')}
              onClick={() => newNote.create(folders.selected)}
            />
            <IconButton
              size="toolbar"
              variant="ghost"

              className="ui-sidebar-action"
              onPointerEnter={() => {
                void NewFolderDialog.preload();
              }}
              onFocus={() => {
                void NewFolderDialog.preload();
              }}
              label="New folder"
              tooltip="New folder"
              glyph={actionIcon('new-folder')}
              onClick={() => newFolder('')}
            />
          </>
        )}
        <div className={actionLayout.compact ? 'hidden' : 'contents'}>
          <Menu
            label="Sort notes"
            tooltip="Sort notes"
            trigger="toolbar"
            icon={actionIcon('sort')}
            triggerClassName="ui-sidebar-action"
            align="start"
            items={sortItems}
          />
          <IconButton
            size="toolbar"
            variant="ghost"

            className="ui-sidebar-action"
            label={folderExpansionLabels[expansion]}
            tooltip={folderExpansionLabels[expansion]}
            glyph={actionIcon(
              expansion === 'expand' ? 'expand-all' : 'collapse-all',
            )}
            disabled={folders.known.length === 0}
            onClick={expand}
          />
        </div>
        <div
          ref={overflowActions}
          className={actionLayout.compact ? 'contents' : 'hidden'}
        >
          <Menu
            label="More drawer actions"
            trigger="toolbar"
            icon={<MoreIcon />}
            triggerClassName="ui-sidebar-action"
            items={[
              {
                id: 'sort',
                label: 'Sort notes',
                icon: actionIcon('sort'),
                onSelect: () => {
                  const trigger =
                    overflowActions.current?.querySelector('button');
                  if (trigger) setSortAnchor(trigger.getBoundingClientRect());
                },
              },
              {
                id: 'expansion',
                label: folderExpansionLabels[expansion],
                icon: actionIcon(
                  expansion === 'expand' ? 'expand-all' : 'collapse-all',
                ),
                disabled: folders.known.length === 0,
                onSelect: expand,
              },
            ]}
          />
        </div>
        {sortAnchor === null ? null : (
          <AnchoredMenu
            label="Sort notes"
            items={sortItems}
            anchor={sortAnchor}
            onClose={(restore) => {
              setSortAnchor(null);
              if (restore)
                overflowActions.current?.querySelector('button')?.focus();
            }}
          />
        )}
      </Toolbar>
      {newNote.error === null ? null : (
        <p
          className="ui-sidebar-message text-secondary text-danger"
          role="alert"
        >
          {newNote.error}
        </p>
      )}
    </div>
  );
}
