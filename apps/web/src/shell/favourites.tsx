import { useEffect, useState, type ReactNode } from 'react';
import { useSession } from '../app/session.ts';
import { FavouritesContext, noFavouritesYet } from './favourites-context.ts';

/** Holds the favourites of the member in the open workspace for the frame. */
export function FavouritesProvider({
  workspaceId,
  children,
}: {
  readonly workspaceId: string;
  readonly children: ReactNode;
}): ReactNode {
  const accountId = useSession().account?.accountId ?? '';
  const [value, setValue] = useState(noFavouritesYet);
  useEffect(() => {
    if (accountId === '') return;
    let close: (() => void) | null = null;
    let ended = false;
    void import('./favourites-device.ts').then(
      ({ openFavourites }) => {
        if (!ended) close = openFavourites(accountId, workspaceId, setValue);
      },
      () => {},
    );
    return () => {
      ended = true;
      close?.();
      setValue(noFavouritesYet);
    };
  }, [accountId, workspaceId]);
  return (
    <FavouritesContext.Provider value={value}>
      {children}
    </FavouritesContext.Provider>
  );
}
