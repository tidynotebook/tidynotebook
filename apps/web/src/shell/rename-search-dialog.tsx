import { useId, useState, type ReactNode } from 'react';
import {
  Button,
  Dialog,
  DialogBody,
  DialogFooter,
  Form,
  TextField,
} from '@tidynotebook/ui';
import {
  maxSavedSearch,
  renamedSearch,
  type SavedSearch,
} from '../lib/saved-search.ts';
import { useFavourites } from './favourites-context.ts';

/** Gives a saved search another name. Its query stays as it is. */
export function RenameSearchDialog({
  search,
  onClose,
}: {
  readonly search: SavedSearch;
  readonly onClose: () => void;
}): ReactNode {
  const { change } = useFavourites();
  const [name, setName] = useState(search.name);
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog
      open
      onClose={onClose}
      title="Rename the saved search"
      titleId={useId()}
      width="small"
    >
      <Form
        regions
        onSubmit={(event) => {
          event.preventDefault();
          const renamed = renamedSearch(search, name);
          if (renamed === null) {
            setError(
              `Use no more than ${String(maxSavedSearch)} characters for the name.`,
            );
            return;
          }
          if (renamed.name !== search.name)
            change([{ type: 'replace', item: search, with: renamed }]);
          onClose();
        }}
      >
        <DialogBody>
          <TextField
            id="rename-search-name"
            label="Name"
            value={name}
            error={error ?? undefined}
            autoFocus
            onChange={(value) => {
              setName(value);
              setError(null);
            }}
          />
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" type="button" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" type="submit">
            Rename
          </Button>
        </DialogFooter>
      </Form>
    </Dialog>
  );
}
