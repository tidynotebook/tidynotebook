import { useState, type ReactNode } from 'react';
import { favoriteKey } from '@tidynotebook/core';
import { Button } from '@tidynotebook/ui';
import { favouriteLabel } from '../../lib/note-menu.ts';
import { savedSearchOf } from '../../lib/saved-search.ts';
import { actionIcon } from '../../shell/action-icons.tsx';
import { useFavourites } from '../../shell/favourites-context.ts';

/** Keeps the search of the page among the favourites, or takes it out. */
export function SaveSearch({ query }: { readonly query: string }): ReactNode {
  const { holds, toggle, problem } = useFavourites();
  const [pressed, setPressed] = useState({ key: '', wasSaved: false });
  const search = savedSearchOf(query);
  if (search === null) return null;
  const saved = holds([search]);
  const key = favoriteKey(search);
  const message =
    pressed.key !== key
      ? ''
      : saved
        ? 'Saved under Favourites in the sidebar.'
        : (problem ?? (pressed.wasSaved ? 'Not in your favourites now.' : ''));
  return (
    <>
      <Button
        variant="ghost"
        size="compact"
        textEdge="start"
        icon={actionIcon('favourite')}
        onClick={() => {
          setPressed({ key, wasSaved: saved });
          toggle([search]);
        }}
      >
        {saved ? favouriteLabel(true) : 'Save this search'}
      </Button>
      <span role="status" className="text-secondary text-muted">
        {message}
      </span>
    </>
  );
}
