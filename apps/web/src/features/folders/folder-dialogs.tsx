import {
  Form,
  Button,
  Dialog,
  DialogBody,
  WrapText,
  DialogFooter,
  TextField,
  FormProblem,
} from '@tidynotebook/ui';
/**
 * The folder dialogs: new folder and move to folder.
 *
 * A folder renames in place in the tree, so it has no dialog of its own.
 *
 * Every dialog states the outcome before it writes and reports one cause
 * when it cannot run. The rules of a rewrite live in `lib/folder-moves.ts`
 * and the write itself lives in `apply-moves.ts`.
 *
 * A folder holds no state of its own: it exists because notes carry a path
 * with a separator in it. New folder therefore writes nothing. It names a
 * folder that this device remembers until a note is made or moved into it,
 * so making a folder never makes a note.
 *
 * Every field here is the one `TextField` of `@tidynotebook/ui` and every folder
 * choice is the one tree of `folder-tree-picker.tsx`, so no dialog of this
 * feature writes
 * the classes of a control. Each dialog is a form, so Enter confirms it the way
 * the platform confirms a form.
 */
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { LocalStore } from '@tidynotebook/sync';

import { FolderField, FolderTreePicker } from './folder-tree-picker.tsx';
import { applyMoves } from './apply-moves.ts';
import { onFolderMoved as hearFolderMoves } from './move-signal.ts';
import { RecentTargets } from './recent-targets.tsx';
import { useRecentTargets } from './use-recent-targets.ts';
import {
  createFolderReveal,
  type CreateFolderReveal,
} from './created-folder-reveal.ts';
import {
  followFolder,
  planMove,
  presentPath,
  type DragItem,
  type MoveArea,
} from '../../lib/folder-moves.ts';
import { childFolderPath, isInsideFolder } from '../../lib/folder-selection.ts';
import {
  baseNameOf,
  cleanNoteBaseName,
  displayNoteName,
  folderOf,
  noteNameProblem,
  noteBaseNameProblem,
} from '../../lib/note-name.ts';

/**
 * Names a folder. It writes nothing and it creates no note.
 *
 * The folder appears in the tree at once and stays there until a note is
 * made or moved into it. The context menu of the folder row holds New note
 * in this folder and New folder in this folder.
 *
 * The dialog states the parent it will use, so a person reads where the
 * folder lands before they make it and never has to guess. `parent` comes
 * from the row that started the action, or from the selected folder for the
 * main action and the command palette.
 */
export function NewFolderDialog({
  open,
  onClose,
  folders,
  parent,
  onCreated,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  /** Every folder that already exists, so a repeated name is refused. */
  readonly folders: readonly string[];
  /** The selected folder, or an empty string for the root. */
  readonly parent: string;
  /** The already-loaded creation action needs no extra request after submit. */
  readonly onCreated: (
    folder: string,
    createReveal: CreateFolderReveal,
  ) => void;
}): ReactNode {
  const [name, setName] = useState('');
  const [inside, setInside] = useState(parent);
  const [error, setError] = useState<string | null>(null);
  const nameRef = useRef('');

  useEffect(() => {
    if (!open) return;
    setInside(parent);
    nameRef.current = '';
    setName('');
    setError(null);
  }, [open, parent]);

  /** Check the typed name and create the folder under the current parent. */
  const create = (): void => {
    const reject = (message: string): void => {
      setError(message);
    };
    const child = cleanNoteBaseName(nameRef.current);
    if (child.includes('/')) {
      reject('A folder name cannot contain a slash.');
      return;
    }
    const problem = noteBaseNameProblem(child);
    if (problem !== null) {
      reject(problem.replaceAll('note name', 'folder name'));
      return;
    }
    const folder = childFolderPath(inside, child);
    const pathProblem = noteNameProblem(folder);
    if (pathProblem !== null) {
      reject(pathProblem.replaceAll('note name', 'folder name'));
      return;
    }
    if (folders.some((one) => one.toLowerCase() === folder.toLowerCase())) {
      reject('This folder exists already.');
      return;
    }
    onClose();
    onCreated(folder, createFolderReveal);
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="New folder"
      titleId="new-folder-title"
      width="small"
    >
      <Form
        regions
        onSubmit={(event): void => {
          event.preventDefault();
          create();
        }}
      >
        <DialogBody>
          <TextField
            id="new-folder-name"
            label="Name"
            value={name}
            error={error ?? ''}
            autoFocus
            onChange={(value) => {
              nameRef.current = value;
              setName(value);
              setError(null);
            }}
          />
          <FolderField
            id="new-folder-inside"
            label="Inside"
            value={inside}
            folders={folders}
            onChange={(folder) => {
              setInside(folder);
              setError(null);
            }}
          />
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit">
            Create folder
          </Button>
        </DialogFooter>
      </Form>
    </Dialog>
  );
}

/** The words that name what a move carries, for the title of the dialog. */
function moveSubject(items: readonly DragItem[]): string {
  const only = items.length === 1 ? items[0] : undefined;
  if (only === undefined) return `${String(items.length)} items`;
  if (only.kind === 'note') return displayNoteName(baseNameOf(only.path));
  return only.folder.split('/').at(-1) ?? only.folder;
}

/** The folder that holds the first item, which the dialog chooses first. */
function startFolder(items: readonly DragItem[]): string {
  const first = items[0];
  if (first === undefined) return '';
  return folderOf(first.kind === 'note' ? first.path : first.folder);
}

/** The folder that holds each row of the move, when there is one. */
function sharedFolder(items: readonly DragItem[]): string | undefined {
  const start = startFolder(items);
  return items.every(
    (item) =>
      folderOf(item.kind === 'note' ? item.path : item.folder) === start,
  )
    ? start
    : undefined;
}

/** The rows of a move, each note at the place that it has now. */
function presentItems(
  items: readonly DragItem[],
  notes: MoveArea['notes'],
): readonly DragItem[] {
  return items.map((item) =>
    item.kind === 'note' ? { ...item, path: presentPath(notes, item) } : item,
  );
}

/**
 * The rows of a move as the person saw them when the dialog opened. So the
 * move of another device while it is open is a conflict, and the dialog says
 * so. A move of this person that ends later takes its folder along.
 */
function useOpenedItems(
  open: boolean,
  items: readonly DragItem[],
): readonly DragItem[] {
  const [opened, setOpened] = useState({ open, items });
  if (opened.open !== open) setOpened({ open, items });
  useEffect(
    () =>
      hearFolderMoves(({ folder }) =>
        setOpened((current) => ({
          ...current,
          items: current.items.map((item) =>
            item.kind === 'folder'
              ? { ...item, folder: followFolder(item.folder, folder) }
              : item,
          ),
        })),
      ),
    [],
  );
  return opened.open === open ? opened.items : items;
}

/** The folders of a move, and whether a folder is one of them or inside one. */
function useMovedFolders(items: readonly DragItem[]) {
  const movedFolders = items.flatMap((item) =>
    item.kind === 'folder' ? [item.folder] : [],
  );
  const movedKey = movedFolders.join('\n');
  const isDisabled = useCallback(
    (folder: string): boolean =>
      movedKey
        .split('\n')
        .some((moved) => moved !== '' && isInsideFolder(folder, moved)),
    [movedKey],
  );
  return { movedFolders, isDisabled };
}

/**
 * Moves one note, one folder or a selection of rows into a folder that
 * already exists, or into a new one that New folder here names.
 *
 * The move is one store operation, so the tree and the open editor both read
 * the new paths from the store. `planMove` of `lib/folder-moves.ts` decides
 * every new path first, so nothing moves unless everything can. A folder of
 * the move and its children are dim rows of the tree, because a folder cannot
 * move into itself.
 */
export function MoveItemsDialog({
  open,
  onClose,
  store,
  accountId,
  workspaceId,
  area,
  folders,
  emptyFolders,
  items: liveItems,
  onFolderMoved,
  returnFocus,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly store: LocalStore | null;
  readonly accountId: string;
  readonly workspaceId: string;
  /** The notes and the names in use of the area. */
  readonly area: MoveArea;
  /** Every folder of the workspace, sorted by path. */
  readonly folders: readonly string[];
  /** The folders that only this device remembers. */
  readonly emptyFolders: readonly string[];
  /** The rows that move. */
  readonly items: readonly DragItem[];
  /** Follows a folder of the move with the folders this device remembers. */
  readonly onFolderMoved: (fromFolder: string, toFolder: string) => void;
  /**
   * Gives the focus back when the dialog closes. The row that opened it can
   * leave the tree with the move, so the tree names where the focus goes.
   */
  readonly returnFocus?: (() => void) | undefined;
}): ReactNode {
  const [target, setTarget] = useState('');
  const { recent, add } = useRecentTargets(open, accountId, workspaceId);
  const moveButton = useRef<HTMLButtonElement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  /** The person read where a note is now, so the next try starts there. */
  const [toldPlace, setToldPlace] = useState(false);
  const items = useOpenedItems(open, liveItems);
  const { movedFolders, isDisabled } = useMovedFolders(items);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  /** The dialog can close and open again for other rows during a write. */
  const opening = useRef(0);
  useEffect(() => {
    if (!open) return;
    setTarget(startFolder(itemsRef.current));
    setError(null);
    setBusy(false);
    setToldPlace(false);
    return () => {
      opening.current += 1;
    };
  }, [open]);

  const rows = toldPlace ? presentItems(items, area.notes) : items;
  const currentFolder = sharedFolder(rows);
  const choose = (folder: string): void => {
    setTarget(folder);
    setError(null);
  };

  const outcome = planMove(rows, target, area, emptyFolders);
  const message = error ?? outcome.problem;
  const move = (): void => {
    if (busy || outcome.plan === null || outcome.problem !== null) return;
    if (store === null) {
      setError('Local storage is unavailable, so nothing can move.');
      return;
    }
    const plan = outcome.plan;
    const started = opening.current;
    setBusy(true);
    void (async (): Promise<void> => {
      const done = await applyMoves(store, accountId, workspaceId, {
        moves: plan.moves,
        folders: plan.folderMoves,
        emptyFolders,
      });
      for (const rewrite of done.folders)
        onFolderMoved(rewrite.from, rewrite.to);
      if (opening.current !== started) return;
      setBusy(false);
      if (done.problem !== null) {
        setError(done.problem);
        setToldPlace(true);
        return;
      }
      add(target);
      onClose();
    })();
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Move to folder"
      titleId="move-items-title"
      fillSheet
      headerActions
      width="small"
      returnFocus={returnFocus}
    >
      <Form
        regions
        onSubmit={(event): void => {
          event.preventDefault();
          move();
        }}
      >
        <DialogBody>
          <p className="text-secondary text-muted">
            <WrapText>{moveSubject(items)}</WrapText>
          </p>
          <RecentTargets
            recent={recent}
            folders={folders}
            refuses={(folder) => folder === currentFolder || isDisabled(folder)}
            selected={target}
            onSelect={(folder) => {
              choose(folder);
              // The button is disabled until the new target is drawn.
              window.requestAnimationFrame(() => moveButton.current?.focus());
            }}
          />
          <FolderTreePicker
            folders={folders}
            searchPlacement="header"
            selected={target}
            currentFolder={currentFolder}
            label={`Move ${moveSubject(items)} to`}
            rootName="All notes, at the top"
            isDisabled={isDisabled}
            disabledNote={(folder) =>
              movedFolders.includes(folder) ? 'this folder' : null
            }
            autoFocus
            onSelect={choose}
          />
        </DialogBody>
        <DialogFooter problem={<FormProblem message={message ?? ''} />}>
          <Button variant="ghost" type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            type="submit"
            buttonRef={moveButton}
            disabled={outcome.plan === null || outcome.problem !== null}
            busyText={busy && 'Moving'}
          >
            Move
          </Button>
        </DialogFooter>
      </Form>
    </Dialog>
  );
}
