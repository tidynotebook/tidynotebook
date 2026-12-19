import {
  ListRow,
  IconSlot,
  Stack,
  Inline,
  IconButton,
  Inset,
  Button,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  FolderIcon,
  fieldClassName,
  DialogHeaderAction,
  isTouchInput,
  FolderPlusIcon,
  SearchIcon,
  TextField,
  useValidationFocus,
} from '@tidynotebook/ui';

/**
 * The one folder choice of the application (issue 517, item 4).
 *
 * Every place that asks for a folder shows this tree: the template
 * destination, the parent of New folder, Move to folder and the folder fields
 * of Settings. It reads like the sidebar tree, with the same twisty, indent,
 * row recipe and keys (`lib/folder-tree.ts`), and `role="tree"`.
 *
 * New folder here names a folder inside the chosen one and chooses it. Like
 * New folder of the sidebar it writes nothing: the folder exists once the
 * caller puts a note or a folder inside it.
 *
 * `folder-tree-picker.tsx` loads this module when a folder choice first
 * shows, so the tree stays out of the first route.
 */
import { Fragment, useEffect, useId, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';

import {
  folderTreeKeyAction,
  folderTreeRows,
  initiallyExpanded,
} from '../../lib/folder-tree.ts';
import { childFolderPath } from '../../lib/folder-selection.ts';
import {
  cleanNoteBaseName,
  noteBaseNameProblem,
  noteNameProblem,
} from '../../lib/note-name.ts';
import {
  rowActionClassName,
  rowSpacerClassName,
  treeIndentClassName,
  treeItemClassName,
  treeItemsClassName,
  treeRowClassName,
} from '../../lib/tree-row.ts';

/** The filter field appears when the workspace has more folders than this. */
const filterFrom = 8;

export type FolderTreePickerProps = {
  /** Every folder that exists, as stored paths. */
  readonly folders: readonly string[];
  /** The chosen folder, or the empty path for the root. */
  readonly selected: string;
  readonly onSelect: (folder: string) => void;
  /** The accessible name of the tree. */
  readonly label: string;
  /** The name of the root row, which stands for no folder. */
  readonly rootName?: string | undefined;
  /** Leaves out the root row when no folder is no valid choice. */
  readonly includeRoot?: boolean | undefined;
  /** A row that cannot be chosen, such as a folder that moves into itself. */
  readonly isDisabled?: ((folder: string) => boolean) | undefined;
  /** The quiet words at the end of a disabled row, if any. */
  readonly disabledNote?: ((folder: string) => string | null) | undefined;
  /** Puts the focus on the chosen row when the tree appears. */
  readonly autoFocus?: boolean | undefined;
  /** A place shown with a quiet label even when another folder is selected. */
  readonly currentFolder?: string | undefined;
  readonly searchPlacement?: 'header' | 'row' | undefined;
};

/** The folder tree with its filter field and New folder here. */
export default function FolderTreeView({
  folders,
  selected,
  onSelect,
  label,
  rootName = 'All notes',
  includeRoot = true,
  isDisabled,
  disabledNote,
  autoFocus = false,
  currentFolder,
  searchPlacement = 'row',
}: FolderTreePickerProps): ReactNode {
  const id = useId();
  const searchButton = useRef<HTMLButtonElement | null>(null);
  const [expanded, setExpanded] = useState(() => initiallyExpanded(selected));
  const [searching, setSearching] = useState(false);
  const [filter, setFilter] = useState('');
  const [named, setNamed] = useState<readonly string[]>([]);
  const [focusPath, setFocusPath] = useState<string | null>(null);
  const [creating, setCreating] = useState<string | null>(null);
  const draftRow = useRef<HTMLDivElement | null>(null);
  const createButton = useRef<HTMLButtonElement | null>(null);
  const [name, setName] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const focusInvalid = useValidationFocus();
  const rowRefs = useRef(new Map<string, HTMLDivElement>());
  const moveFocus = useRef(autoFocus);
  const all = useMemo(
    // A chosen folder that only New folder here named is still a row.
    () => [...new Set([...folders, ...named, selected])],
    [folders, named, selected],
  );
  const rows = useMemo(
    () =>
      folderTreeRows({
        folders: all,
        expanded,
        filter,
        includeRoot,
        rootName,
        isDisabled,
      }),
    [all, expanded, filter, includeRoot, rootName, isDisabled],
  );
  const current =
    focusPath !== null && rows.some((row) => row.path === focusPath)
      ? focusPath
      : rows.some((row) => row.path === selected)
        ? selected
        : (rows[0]?.path ?? null);

  // A choice that the caller sets, such as the folder of the moved row when
  // a dialog opens, is shown with its parents open.
  useEffect(() => {
    setExpanded((now) => {
      const wanted = [...initiallyExpanded(selected)];
      return wanted.every((path) => now.has(path))
        ? now
        : new Set([...now, ...wanted]);
    });
  }, [selected]);
  useEffect(() => {
    if (!moveFocus.current || current === null) return;
    moveFocus.current = false;
    rowRefs.current.get(current)?.focus();
  }, [current]);

  const focusRow = (path: string): void => {
    moveFocus.current = true;
    setFocusPath(path);
    rowRefs.current.get(path)?.focus();
  };
  const toggle = (path: string, open: boolean): void => {
    setExpanded((now) => {
      const next = new Set(now);
      if (open) next.add(path);
      else next.delete(path);
      return next;
    });
  };
  const choose = (path: string): void => {
    setFocusPath(path);
    onSelect(path);
  };

  const cancelCreate = (): void => {
    setCreating(null);
    setName('');
    setProblem(null);
  };
  useEffect(() => {
    if (creating === null) return;
    const outside = (event: PointerEvent): void => {
      if (
        event.target instanceof Node &&
        !draftRow.current?.contains(event.target)
      ) {
        setCreating(null);
        setName('');
        setProblem(null);
      }
    };
    document.addEventListener('pointerdown', outside, true);
    return () => document.removeEventListener('pointerdown', outside, true);
  }, [creating]);

  const createFolder = (): void => {
    if (creating === null) return;
    const reject = (message: string): void => {
      setProblem(message);
      if (draftRow.current) focusInvalid(draftRow.current);
    };
    const child = cleanNoteBaseName(name);
    const nameProblem = noteBaseNameProblem(child);
    if (nameProblem !== null) {
      reject(
        nameProblem
          .replaceAll('note name', 'folder name')
          .replace('Use Move to folder.', 'Make one folder at a time.'),
      );
      return;
    }
    const folder = childFolderPath(creating, child);
    const pathProblem = noteNameProblem(folder);
    if (pathProblem !== null) {
      reject(pathProblem.replaceAll('note name', 'folder name'));
      return;
    }
    if (all.some((one) => one.toLowerCase() === folder.toLowerCase())) {
      reject(`A folder named ${folder} already exists.`);
      return;
    }
    setNamed((now) => [...now, folder]);
    if (creating !== '') toggle(creating, true);
    setCreating(null);
    setName('');
    setProblem(null);
    setFilter('');
    moveFocus.current = true;
    choose(folder);
  };

  /** The keys of the tree, from the row that has the focus. */
  const onRowKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (
      event.target instanceof Element &&
      event.target.closest('input, button')
    )
      return;
    if (current === null) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const action = folderTreeKeyAction(event.key, rows, current);
    if (action.kind === 'none') return;
    event.preventDefault();
    event.stopPropagation();
    if (action.kind === 'focus') focusRow(action.path);
    else if (action.kind === 'expand') toggle(action.path, true);
    else if (action.kind === 'collapse') toggle(action.path, false);
    else choose(action.path);
  };

  const parentName =
    selected === '' ? null : (selected.split('/').at(-1) ?? selected);

  const draftLevel =
    creating === ''
      ? 1
      : (rows.find((row) => row.path === creating)?.level ?? 0) + 1;
  const inlineRow =
    creating === null ? null : (
      <div
        ref={draftRow}
        className={treeIndentClassName(draftLevel)}
        role="treeitem"
        aria-level={draftLevel}
        aria-label="New folder"
        tabIndex={-1}
        data-dialog-escape="local"
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.nativeEvent.isComposing) return;
          if (event.key === 'Enter') {
            event.preventDefault();
            createFolder();
          } else if (event.key === 'Escape') {
            event.preventDefault();
            cancelCreate();
            window.requestAnimationFrame(() => createButton.current?.focus());
          }
        }}
      >
        <ListRow
          as="div"
          density="tree"
          indent={draftLevel - 1}
          className={treeRowClassName()}
        >
          <IconSlot className={rowSpacerClassName} aria-hidden="true" />
          <span className="inline-flex shrink-0" aria-hidden="true">
            <FolderIcon />
          </span>
          <input
            id={`${id}-new-folder`}
            aria-label="Folder name"
            placeholder="Folder name"
            className={fieldClassName({
              invalid: problem !== null,
              className: 'min-w-0 flex-1',
            })}
            value={name}
            autoComplete="off"
            autoFocus
            aria-invalid={problem !== null}
            aria-describedby={
              problem === null ? undefined : `${id}-new-folder-error`
            }
            onChange={(event) => {
              setName(event.target.value);
              setProblem(null);
            }}
          />
          <IconButton
            variant="ghost"
            glyph={<CheckIcon />}
            label="Create folder"
            onClick={createFolder}
          />
        </ListRow>
        {problem === null ? null : (
          <Inset
            id={`${id}-new-folder-error`}
            padX={12}
            as="p"
            className="ui-field-error text-secondary text-danger"
            role="alert"
          >
            {problem}
          </Inset>
        )}
      </div>
    );

  const canSearch = all.filter((folder) => folder !== '').length > filterFrom;
  const searchControl = canSearch ? (
    <span
      className="inline-flex shrink-0"
      role="presentation"
      data-dialog-escape={searching ? 'local' : undefined}
      onClick={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && searching) {
          event.preventDefault();
          event.stopPropagation();
          setFilter('');
          setSearching(false);
          window.requestAnimationFrame(() => searchButton.current?.focus());
        } else if (
          ['ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter', ' '].includes(
            event.key,
          )
        )
          event.stopPropagation();
      }}
    >
      <IconButton
        variant="ghost"
        size="row"
        glyph={<SearchIcon />}
        label="Search folders"
        buttonRef={searchButton}
        ariaExpanded={searching}
        ariaControls={searching ? `${id}-filter` : undefined}
        onClick={() => {
          setSearching(true);
          if (!isTouchInput())
            window.requestAnimationFrame(() =>
              document.getElementById(`${id}-filter`)?.focus(),
            );
        }}
      />
    </span>
  ) : null;
  return (
    <Stack gap={1} as="div">
      {searchPlacement === 'header' ? (
        <DialogHeaderAction>{searchControl}</DialogHeaderAction>
      ) : null}
      {canSearch && searching ? (
        <div
          role="presentation"
          data-dialog-escape="local"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault();
              event.stopPropagation();
              setFilter('');
              setSearching(false);
              window.requestAnimationFrame(() => searchButton.current?.focus());
            }
          }}
        >
          <TextField
            id={`${id}-filter`}
            listSearch
            label="Search folders"
            hideLabel
            placeholder="Filter folders"
            autoFocus
            value={filter}
            onChange={setFilter}
          />
        </div>
      ) : null}
      <Stack
        role="tree"
        aria-label={label}
        gap={0.5}
        className={`${treeItemsClassName} max-h-72 overflow-y-auto`}
      >
        {rows.length === 0 ? (
          <Inset padX={2} padY={2} as="p" className="text-secondary text-muted">
            No folder matches "{filter}".
          </Inset>
        ) : null}
        {creating === '' && !includeRoot ? inlineRow : null}
        {rows.map((row, index) => {
          const chosen = row.path === selected;
          const description =
            row.path === currentFolder
              ? 'Current folder'
              : row.disabled
                ? disabledNote?.(row.path)
                : null;
          const descriptionId = `${id}-folder-${String(index)}-description`;
          return (
            <Fragment key={row.path === '' ? '\u0000root' : row.path}>
              <div
                ref={(element) => {
                  if (element === null) rowRefs.current.delete(row.path);
                  else rowRefs.current.set(row.path, element);
                }}
                role="treeitem"
                aria-label={row.name}
                aria-describedby={description ? descriptionId : undefined}
                aria-level={row.level}
                aria-selected={chosen}
                aria-expanded={row.hasChildren ? row.expanded : undefined}
                aria-disabled={row.disabled ? true : undefined}
                tabIndex={row.path === current ? 0 : -1}
                className={`${treeIndentClassName(row.level)} ${treeItemClassName}`}
                onFocus={() => setFocusPath(row.path)}
                onKeyDown={onRowKeyDown}
                onClick={() => {
                  if (!row.disabled) choose(row.path);
                }}
              >
                <ListRow
                  as="div"
                  density="tree"
                  indent={row.level - 1}
                  className={treeRowClassName({ open: chosen })}
                >
                  <Inline gap={1} className="min-w-0 flex-1">
                    {row.hasChildren ? (
                      <IconButton
                        type="button"
                        tabIndex={-1}
                        label={`${row.expanded ? 'Close' : 'Open'} ${row.name}`}
                        size="row"
                        glyph={
                          <>
                            <span
                              className="inline-flex text-muted"
                              aria-hidden="true"
                            >
                              {row.expanded ? (
                                <ChevronDownIcon />
                              ) : (
                                <ChevronRightIcon />
                              )}
                            </span>
                          </>
                        }
                        className={rowActionClassName}
                        onMouseDown={(event) => event.preventDefault()}
                        onClick={(event) => {
                          event.stopPropagation();
                          toggle(row.path, !row.expanded);
                          focusRow(row.path);
                        }}
                      ></IconButton>
                    ) : (
                      <IconSlot
                        className={rowSpacerClassName}
                        aria-hidden="true"
                      />
                    )}
                    <Inline
                      gap={2}
                      gapY={0}
                      className="min-w-0 flex-1 coarse:flex-wrap"
                    >
                      <span className="inline-flex shrink-0" aria-hidden="true">
                        <FolderIcon />
                      </span>
                      <span
                        className={`min-w-0 flex-1 truncate ${row.path === currentFolder || row.disabled ? 'pointer-coarse:line-clamp-2 pointer-coarse:whitespace-normal pointer-coarse:break-words' : ''}`}
                      >
                        {row.name}
                      </span>
                      {description ? (
                        <Inset
                          id={descriptionId}
                          padX={{ fine: 0, coarse: 6 }}
                          as="span"
                          className="shrink-0 text-secondary text-muted pointer-coarse:basis-full"
                        >
                          {description}
                        </Inset>
                      ) : null}
                    </Inline>
                  </Inline>
                  {searchPlacement === 'row' && row === rows[0]
                    ? searchControl
                    : null}
                  {chosen ? (
                    <Inset
                      padX={1}
                      as="span"
                      className="inline-flex shrink-0 items-center"
                      aria-hidden="true"
                    >
                      <CheckIcon />
                    </Inset>
                  ) : searchPlacement === 'row' &&
                    row === rows[0] &&
                    canSearch ? (
                    <span className="w-5 shrink-0" aria-hidden="true" />
                  ) : null}
                </ListRow>
              </div>
              {creating === row.path ? inlineRow : null}
            </Fragment>
          );
        })}
      </Stack>
      {creating === null ? (
        <Inset padY={1} as="div" className="border-0">
          <Button
            variant="ghost"
            icon={
              <>
                <IconSlot aria-hidden="true" />
                <FolderPlusIcon />
              </>
            }
            buttonRef={createButton}
            className="w-full justify-start"
            onClick={() => {
              setFilter('');
              if (selected !== '') toggle(selected, true);
              setCreating(selected);
            }}
          >
            {parentName === null
              ? 'New folder here'
              : `New folder in ${parentName}`}
          </Button>
        </Inset>
      ) : null}
    </Stack>
  );
}
