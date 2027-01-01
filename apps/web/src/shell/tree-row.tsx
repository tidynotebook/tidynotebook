import {
  useLayoutEffect,
  useRef,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { workspacePresenceColor } from '@tidynotebook/core';
import {
  Badge,
  DisclosureIcon,
  FileTextIcon,
  FolderIcon,
  FolderOpenIcon,
  IconButton,
  IconSlot,
  Inline,
  inlineFieldClassName,
  inlineFieldPlaceClassName,
  ListRow,
  MoreIcon,
  PresenceDots,
} from '@tidynotebook/ui';
import { noteIsLocal } from '../lib/local-badge.ts';
import { treeRowControls, type TreeRowControls } from '../lib/tree-actions.ts';
import { blurLeavesRow } from '../lib/tree-navigation.ts';
import type { RenameEvent, RenameField } from '../lib/tree-rename-field.ts';
import {
  rowSpacerClassName,
  sidebarTreeIndentCount,
  treeDisclosureSlotClassName,
  treeItemClassName,
  treeNameTextClassName,
  treeRowClassName,
} from '../lib/tree-row.ts';
import type { ActionableRow, TreeRowEntry } from '../lib/tree-rows.ts';
import { isRowSelected } from '../lib/tree-selection.ts';
import type { TreeMessage } from '../lib/tree-state.ts';
import { preloadNoteOnFocus, preloadNoteOnPointer } from '../note-modules.ts';
import { anchorOf } from './tree-anchor.ts';
import type { NoteTreeModel } from './use-note-tree.ts';

function SidebarTreeIndent({ level }: { readonly level: number }): ReactNode {
  return Array.from({ length: sidebarTreeIndentCount(level) }, (_, index) => (
    <span
      key={index}
      aria-hidden="true"
      className="w-5 shrink-0 max-md:w-2 coarse:w-2 frame-drawer:w-2 coarse:max-md:w-3!"
    />
  ));
}

/**
 * The line of an empty folder. It is a row of the tree that a person cannot
 * act on, so the tree owns treeitems alone.
 */
function EmptyFolderRow({ level }: { readonly level: number }) {
  return (
    <div
      role="treeitem"
      aria-level={level}
      aria-disabled="true"
      aria-selected="false"
      className="flex"
    >
      <SidebarTreeIndent level={level} />
      <ListRow
        as="div"
        density="tree"
        className={treeRowClassName({ wrapOnPhone: true })}
      >
        <IconSlot className={rowSpacerClassName} aria-hidden="true" />
        <span className="min-w-0 wrap-anywhere text-muted">
          This folder is empty.
        </span>
      </ListRow>
    </div>
  );
}

/** The name of a row while a rename edits it. */
function NameField({
  renaming,
  message,
  label,
  local,
  send,
}: {
  readonly renaming: RenameField;
  /** What the tree says now below its rows, for example why a name stays. */
  readonly message: TreeMessage | null;
  readonly label: string;
  readonly local: boolean;
  readonly send: (event: RenameEvent) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  // The message takes height from the list, which can hide the field.
  useLayoutEffect(() => {
    if (message !== null) input.current?.scrollIntoView({ block: 'nearest' });
  }, [message]);
  return (
    <input
      ref={input}
      className={`scroll-mb-12 ${inlineFieldClassName({ badge: local })}`}
      value={renaming.value}
      readOnly={renaming.phase !== 'editing'}
      aria-label={label}
      autoComplete="off"
      spellCheck={false}
      // The field takes the focus as it opens, as the rename asked for it,
      // with the name selected so typing replaces it. The browser then shows
      // the end of a long name, and the row showed its start.
      autoFocus
      onFocus={({ currentTarget: field }) => {
        field.select();
        field.scrollLeft = 0;
      }}
      onClick={(event) => event.stopPropagation()}
      onChange={(event) => send({ kind: 'type', value: event.target.value })}
      onBlur={() => send({ kind: 'blur' })}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Enter') {
          event.preventDefault();
          send({ kind: 'enter' });
        } else if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          send({ kind: 'escape' });
        }
      }}
    />
  );
}

// A press on the chevron or the action button gives the focus to its row and
// not to the button, so the keys that follow act on the row a person pressed.
function keepFocus(event: MouseEvent<HTMLElement>): void {
  event.preventDefault();
  const item = event.currentTarget.closest('[role="treeitem"]');
  if (item instanceof HTMLElement) item.focus();
}

/** The chevron of a folder, or its place before a note. */
function Disclosure({
  row,
  label,
  onToggle,
}: {
  readonly row: ActionableRow;
  readonly label: string | null;
  readonly onToggle: () => void;
}) {
  // Right and Left control expansion from the row. The caret is available to
  // a touch screen reader without another keyboard stop.
  return row.kind === 'folder' ? (
    <IconButton
      size="row"
      compact
      slotClassName={treeDisclosureSlotClassName}
      tabIndex={-1}
      label={label ?? 'Toggle folder'}
      onMouseDown={keepFocus}
      onClick={(event) => {
        event.stopPropagation();
        onToggle();
      }}
      glyph={<DisclosureIcon open={row.expanded} className="text-muted" />}
    />
  ) : (
    <IconSlot
      className={`${rowSpacerClassName} ${treeDisclosureSlotClassName}`}
      aria-hidden="true"
    />
  );
}

/**
 * The action button opens the menu that a right click, Shift + F10 and the
 * Menu key open. It is no stop of the keys, and a screen reader on a touch
 * screen, which has neither key, reaches it by a swipe, by its name.
 */
function RowActions({
  label,
  occupied,
  onMenu,
}: {
  readonly label: string;
  readonly occupied: readonly number[] | undefined;
  readonly onMenu: (element: HTMLElement, keyboard: boolean) => void;
}) {
  return (
    <IconButton
      size="row"
      slotClassName="ui-sidebar-slot"
      tabIndex={-1}
      label={label}
      aria-haspopup="menu"
      reveal
      className="ui-sidebar-row-menu"
      slotContent={
        occupied === undefined ? null : (
          <span className="pointer-events-none absolute inset-0 flex items-center justify-center group-focus-within/item:hidden fine:group-hover/item:hidden">
            <PresenceDots colors={occupied.map(workspacePresenceColor)} />
          </span>
        )
      }
      onMouseDown={keepFocus}
      onClick={(event) => {
        event.stopPropagation();
        onMenu(event.currentTarget, event.detail === 0);
      }}
      glyph={
        <MoreIcon
          className={
            occupied === undefined
              ? 'text-muted'
              : 'text-muted coarse:invisible coarse:group-focus-within/item:visible'
          }
        />
      }
    />
  );
}

/** The glyph, the name and the badge of a row. */
function RowName({
  row,
  local,
  renaming,
  message,
  send,
}: {
  readonly row: ActionableRow;
  readonly local: boolean;
  readonly renaming: RenameField | null;
  readonly message: TreeMessage | null;
  readonly send: (event: RenameEvent) => void;
}) {
  const icon = (
    <span className="inline-flex shrink-0 items-center" aria-hidden="true">
      {row.kind === 'note' ? (
        <FileTextIcon />
      ) : row.expanded ? (
        <FolderOpenIcon />
      ) : (
        <FolderIcon />
      )}
    </span>
  );
  const name =
    renaming === null ? (
      <span
        data-tree-name
        className={treeNameTextClassName}
        data-tooltip={row.name}
      >
        {row.name}
      </span>
    ) : (
      <span className={inlineFieldPlaceClassName}>
        <span
          aria-hidden="true"
          className={`invisible block ${treeNameTextClassName}`}
        >
          {row.name}
        </span>
        <NameField
          renaming={renaming}
          message={message}
          local={local}
          label={
            row.kind === 'folder' ? 'Name of the folder' : 'Name of the note'
          }
          send={send}
        />
      </span>
    );
  return (
    <Inline gap={2} className="ui-sidebar-name min-w-0 flex-1">
      {icon}
      {!local ? (
        name
      ) : (
        <Inline
          gap={2}
          className="min-w-0 flex-1 max-md:flex-col max-md:items-start coarse:flex-col coarse:items-start frame-drawer:flex-col frame-drawer:items-start"
        >
          {name}
          <span className="shrink-0" data-tooltip="On this device only">
            <Badge>Local</Badge>
          </span>
        </Inline>
      )}
    </Inline>
  );
}

/** One row of the tree: a note or a folder, its actions and its marks. */
function ActionRow({
  tree,
  row,
}: {
  readonly tree: NoteTreeModel;
  readonly row: ActionableRow;
}): ReactNode {
  const { workspaceId, drag, rename, selecting } = tree;
  const { readOnly } = tree.access;
  const isFolder = row.kind === 'folder';
  const isTarget = isFolder && drag.over === row.path;
  const renaming = rename.field?.key === row.key ? rename.field : null;
  const open = row.key === tree.openKey;
  const picked = isRowSelected(tree.selection, row.key);
  const occupied = isFolder ? undefined : tree.presence.get(row.note.fileId);
  const local =
    !isFolder && noteIsLocal(row.note) && tree.localBadges.has(row.note.fileId);
  const controls: TreeRowControls = treeRowControls(
    isFolder
      ? {
          kind: 'folder',
          name: row.name,
          expanded: row.expanded,
          notes: row.notes,
        }
      : { kind: 'note', name: row.name, local },
  );
  return (
    <div
      ref={(element) => tree.register(row.key, element)}
      role="treeitem"
      data-row-key={row.key}
      aria-level={row.level}
      aria-posinset={row.posInSet}
      aria-setsize={row.setSize}
      aria-selected={picked || (!selecting && open)}
      aria-expanded={isFolder ? row.expanded : undefined}
      aria-current={open ? 'page' : undefined}
      aria-label={
        occupied
          ? `${controls.label}. Someone else has this note open.`
          : controls.label
      }
      aria-haspopup="menu"
      tabIndex={row.key === tree.tabStop ? 0 : -1}
      className={`flex ${treeItemClassName}`}

      draggable={!readOnly && renaming === null}
      onFocus={(event) => {
        tree.entered(row.key, event.currentTarget);
        if (row.kind === 'note' && event.target === event.currentTarget)
          preloadNoteOnFocus(event);
      }}
      onKeyDown={tree.onKeyDown}
      onPointerEnter={row.kind === 'note' ? preloadNoteOnPointer : undefined}
      onBlur={(event) => {
        const next = event.relatedTarget;
        const to =
          next instanceof Node
            ? event.currentTarget.contains(next)
              ? 'row'
              : 'element'
            : 'none';
        if (blurLeavesRow({ to, documentFocused: document.hasFocus() }))
          tree.left(event.currentTarget);
      }}
      onClick={(event) => {
        if (renaming === null) tree.click(event, row);
      }}
      // A middle click opens a note in a new tab, as a link of the page does.
      onAuxClick={(event) => {
        if (event.button !== 1 || row.kind !== 'note') return;
        event.preventDefault();
        window.open(
          `/w/${workspaceId}/notes/${row.note.fileId}`,
          '_blank',
          'noopener',
        );
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        tree.openMenu(row.key, {
          top: event.clientY,
          left: event.clientX,
          width: 0,
          height: 0,
        });
      }}
      onDragStart={(event) => tree.beginDrag(event, row.key)}
      onDragEnd={() => drag.end()}
      onDragOver={(event) => {
        if (readOnly || !isFolder || !drag.accepts(row.path)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        drag.hover(row.path);
      }}
      onDragLeave={() => {
        if (isTarget) drag.hover(null);
      }}
      onDrop={(event) => {
        if (readOnly || !isFolder) return;
        event.preventDefault();
        drag.drop(row.path);
      }}
    >
      <SidebarTreeIndent level={row.level} />
      <ListRow
        as="div"
        density="tree"
        className={treeRowClassName({
          wrapOnPhone: true,
          open,
          selected: isFolder && row.path === tree.selectedFolder,
          picked,
          selecting,
          dropTarget: isTarget,
        })}
      >
        <Inline gap={1} className="ui-sidebar-leading min-w-0 flex-1">
          <Disclosure
            row={row}
            label={controls.toggle}
            onToggle={() => {
              if (isFolder) tree.toggleFolder(row.path);
            }}
          />
          <RowName
            row={row}
            local={local}
            renaming={renaming}
            message={tree.message}
            send={rename.send}
          />
        </Inline>
        {isFolder && row.notes !== null && renaming === null ? (
          <span
            className="shrink-0 text-secondary text-muted tabular-nums fine:translate-x-6 fine:group-focus-within/item:invisible fine:group-hover/item:invisible"
            aria-hidden="true"
          >
            {row.notes.toLocaleString('en')}
          </span>
        ) : null}
        <RowActions
          label={controls.actions}
          occupied={occupied}
          onMenu={(element, keyboard) =>
            tree.openMenu(row.key, anchorOf(element), keyboard)
          }
        />
      </ListRow>
    </div>
  );
}

export function TreeRow({
  tree,
  row,
}: {
  readonly tree: NoteTreeModel;
  readonly row: TreeRowEntry;
}): ReactNode {
  return row.kind === 'empty' ? (
    <EmptyFolderRow level={row.level} />
  ) : (
    <ActionRow tree={tree} row={row} />
  );
}
