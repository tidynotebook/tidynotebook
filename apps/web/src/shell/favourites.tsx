import { startTransition, useEffect, useState, type ReactNode } from 'react';
import { useSession } from '../app/session.ts';
import { readStored } from '../app/stored-value.ts';
import { memberSettingsKey } from '../lib/member-settings.ts';
import {
  FavouritesContext,
  noFavouritesYet,
  readingFavourites,
  type FavouritesValue,
} from './favourites-context.ts';

/** The first value, without the code that reads the record in full. */
function firstValue(accountId: string, workspaceId: string): FavouritesValue {
  const key = memberSettingsKey('favourites', accountId, workspaceId);
  return readStored(key)?.includes('"kind"') === true
    ? readingFavourites
    : noFavouritesYet;
}

/** Holds the favourites of the member in the open workspace for the frame. */
export function FavouritesProvider({
  workspaceId,
  children,
}: {
  readonly workspaceId: string;
  readonly children: ReactNode;
}): ReactNode {
  const accountId = useSession().account?.accountId ?? '';
  const [value, setValue] = useState(() => firstValue(accountId, workspaceId));
  useEffect(() => {
    if (accountId === '') return;
    let close: (() => void) | null = null;
    let ended = false;
    let empty = true;
    setValue(firstValue(accountId, workspaceId));
    // The code of the list loads with the first favourite. A transition keeps
    // the sidebar as it is until then, so the tree moves one time at most.
    const show = (next: FavouritesValue): void => {
      if (empty) startTransition(() => setValue(next));
      else setValue(next);
      empty = next.list.length === 0;
    };
    void import('./favourites-device.ts').then(
      ({ openFavourites }) => {
        if (!ended) close = openFavourites(accountId, workspaceId, show);
      },
      () => {
        if (!ended) setValue(noFavouritesYet);
      },
    );
    return () => {
      ended = true;
      close?.();
    };
  }, [accountId, workspaceId]);
  return (
    <FavouritesContext.Provider value={value}>
      {children}
    </FavouritesContext.Provider>
  );
}
