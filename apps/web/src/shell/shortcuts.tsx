import {
  Stack,
  Inline,
  Dialog,
  DialogBody,
  DialogBodyHead,
  TextField,
} from '@tidynotebook/ui';
/**
 * The keyboard shortcuts dialog.
 *
 * The rows come from `shortcuts` in `packages/editor`, which is the same
 * table the key maps are built from, and then from `treeShortcuts`, which the
 * tree key test checks against the tree key rule. So a shortcut the code
 * registers and a shortcut the dialog shows cannot drift apart.
 *
 * That table names both platforms in one string. `KeyHint` shows the caps of
 * this device instead, so the person reads the keys that are on the keyboard
 * in front of them. A row with its own Apple combination shows that one on
 * an Apple keyboard.
 *
 * The list is two columns: the description takes the free width and the caps
 * sit at the end of the row. One flex row for each shortcut states that, so
 * the dialog needs no grid with a column value of its own.
 *
 * The search field stays at the top of the scrolling body, so a person can
 * change the query after they scroll a long list.
 */
import { useState, type ReactNode } from 'react';
import { shortcuts } from '@tidynotebook/editor';

import { frameShortcuts } from './frame-keys.ts';
import { KeyHint } from './key-hint.tsx';
import { filterShortcuts } from './shortcut-search.ts';
import { makeTaskShortcut } from '../lib/make-task-key.ts';
import { treeShortcuts } from '../lib/tree-shortcuts.ts';

const dialogShortcuts = [
  ...frameShortcuts,
  ...shortcuts,
  makeTaskShortcut,
  ...treeShortcuts,
];

/** The dialog that lists every shortcut. */
export function ShortcutsDialog({
  open,
  onClose,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
}): ReactNode {
  const [query, setQuery] = useState('');
  const matching = filterShortcuts(dialogShortcuts, query);
  const searching = query.trim() !== '';
  return (
    <Dialog
      open={open}
      onClose={() => {
        setQuery('');
        onClose();
      }}
      title="Keyboard shortcuts"
      titleId="keyboard-shortcuts-title"
      width="medium"
    >
      <DialogBody>
        <DialogBodyHead>
          <TextField
            id="search-shortcuts"
            listSearch
            autoFocus
            hideLabel
            label="Search shortcuts"
            placeholder="Search shortcuts"
            describedBy="shortcuts-match-count"
            value={query}
            onChange={setQuery}
          />
          <p
            id="shortcuts-match-count"
            role="status"
            className={searching ? 'text-secondary text-muted' : 'sr-only'}
          >
            {searching
              ? `${String(matching.length)} of ${String(dialogShortcuts.length)} shortcuts`
              : ''}
          </p>
        </DialogBodyHead>
        {matching.length === 0 ? (
          <p className="text-body text-muted">
            No shortcut matches "{query.trim()}".
          </p>
        ) : (
          <Stack gap={2} as="dl" className="text-body">
            {matching.map((shortcut) => (
              <Inline
                gap={4}
                align="center"
                justify="between"
                as="div"
                key={`${shortcut.keys}:${shortcut.description}`}
              >
                <dt className="min-w-0 text-strong">{shortcut.description}</dt>
                <dd className="m-0 shrink-0">
                  <KeyHint
                    keys={shortcut.keys}
                    apple={shortcut.apple}
                    reference
                  />
                </dd>
              </Inline>
            ))}
          </Stack>
        )}
      </DialogBody>
    </Dialog>
  );
}
