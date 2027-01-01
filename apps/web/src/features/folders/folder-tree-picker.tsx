import {
  FieldGroup,
  FieldButton,
  Inset,
  ChevronDownIcon,
  FolderIcon,
  LoadingState,
  usePhonePicker,
} from '@tidynotebook/ui';

/**
 * The one folder choice of the application (issue 517, item 4).
 *
 * `FolderTreePicker` is the tree of `folder-tree-view.tsx`, loaded when a
 * folder choice first shows. `FolderField` shows the chosen folder and opens
 * that tree in a picker.
 */
import { lazy, Suspense, useRef, useState } from 'react';
import type { ReactNode } from 'react';

export type { FolderTreePickerProps } from './folder-tree-view.tsx';
import type { FolderTreePickerProps } from './folder-tree-view.tsx';
import { folderTree } from './folder-tree-code.ts';

const FolderPicker = lazy(() => import('./folder-field-popover.ts'));

/** The folder tree with its filter field and New folder here. */
export function FolderTreePicker(props: FolderTreePickerProps): ReactNode {
  const [Tree] = useState(folderTree);
  return (
    <Suspense
      fallback={<LoadingState shape="list" rows={3} label="Loading folders" />}
    >
      <Tree {...props} />
    </Suspense>
  );
}

/**
 * A field that shows the chosen folder and opens its tree choice.
 *
 * The tree opens as a desktop popup or a phone sheet. Choosing a row or
 * closing the picker gives focus back to the field.
 */
export function FolderField({
  id,
  label,
  value,
  onChange,
  folders,
  rootName = 'All notes',
  includeRoot = true,
  error,
}: {
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly onChange: (folder: string) => void;
  readonly folders: readonly string[];
  readonly rootName?: string | undefined;
  readonly includeRoot?: boolean | undefined;
  readonly error?: string | undefined;
}): ReactNode {
  const [open, setOpen] = useState(false);
  const phone = usePhonePicker();
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const close = (): void => {
    setOpen(false);
    buttonRef.current?.focus();
  };
  const shown = value === '' ? rootName : (value.split('/').at(-1) ?? value);
  return (
    <FieldGroup
      id={id}
      label={label}
      data-dialog-escape={open ? 'local' : undefined}
      onKeyDown={(event) => {
        if (open && event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          close();
        }
      }}
    >
      <FieldButton
        ref={buttonRef}
        id={id}
        type="button"
        aria-labelledby={`${id}-label ${id}`}
        aria-expanded={open}
        aria-controls={open ? `${id}-tree` : undefined}
        aria-describedby={error === undefined ? undefined : `${id}-error`}
        aria-haspopup="dialog"
        data-tooltip={value.includes('/') ? value : undefined}
        invalid={error !== undefined}
        onClick={() => setOpen((now) => !now)}
      >
        <span className="inline-flex shrink-0 text-muted" aria-hidden="true">
          <FolderIcon />
        </span>
        <span
          className="min-w-0 flex-1 truncate"
          data-tooltip={value.includes('/') ? undefined : shown}
        >
          {shown}
        </span>
        <span className="inline-flex shrink-0 text-muted" aria-hidden="true">
          <ChevronDownIcon />
        </span>
      </FieldButton>
      {error === undefined ? null : (
        <Inset
          as="p"
          id={`${id}-error`}
          className="text-secondary text-danger"
          role="alert"
        >
          {error}
        </Inset>
      )}
      {open ? (
        <Suspense fallback={null}>
          <FolderPicker
            compact
            headerActions
            id={`${id}-tree`}
            label={label}
            anchor={buttonRef}
            onClose={close}
          >
            <FolderTreePicker
              folders={folders}
              selected={value}
              label={label}
              searchPlacement={phone ? 'header' : 'row'}
              rootName={rootName}
              includeRoot={includeRoot}
              autoFocus
              onSelect={(folder) => {
                onChange(folder);
                close();
              }}
            />
          </FolderPicker>
        </Suspense>
      ) : null}
    </FieldGroup>
  );
}
