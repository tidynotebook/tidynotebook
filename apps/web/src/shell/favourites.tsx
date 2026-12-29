import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useSession } from '../app/session.ts';
import { readStored } from '../app/stored-value.ts';
import { memberSettingsKey } from '../lib/member-settings.ts';
import {
  FavouritesContext,
  favouritesWaitMs,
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

const loadFavouriteList = async (): Promise<FavouritesValue['List']> =>
  (await import('./sidebar-favourites.tsx')).SidebarFavourites;

/** Holds the favourites of the member in the open workspace for the frame. */
export function FavouritesProvider({
  workspaceId,
  loadList = loadFavouriteList,
  children,
}: {
  readonly workspaceId: string;
  /** Loads the code of the list, which a test can hold back. */
  readonly loadList?: typeof loadFavouriteList;
  readonly children: ReactNode;
}): ReactNode {
  const accountId = useSession().account?.accountId ?? '';
  const [stored, setStored] = useState(() =>
    firstValue(accountId, workspaceId),
  );
  const [List, setList] = useState<FavouritesValue['List']>();
  const [waits, setWaits] = useState(stored.reading === true);
  useEffect(() => {
    if (accountId === '') return;
    let close: (() => void) | null = null;
    let ended = false;
    const first = firstValue(accountId, workspaceId);
    setStored(first);
    setWaits(first.reading === true);
    const timer = setTimeout(() => setWaits(false), favouritesWaitMs);
    void import('./favourites-device.ts').then(
      ({ openFavourites }) => {
        if (!ended) close = openFavourites(accountId, workspaceId, setStored);
      },
      () => {
        if (!ended) setStored(noFavouritesYet);
      },
    );
    return () => {
      ended = true;
      clearTimeout(timer);
      close?.();
    };
  }, [accountId, workspaceId]);
  // The list is no lazy component. Each first render of one hides what is
  // around it until its code comes.
  useEffect(() => {
    if (List !== undefined) return;
    if (stored.reading !== true && stored.list.length === 0) return;
    let ended = false;
    void loadList().then(
      (loaded) => {
        if (!ended) setList(() => loaded);
      },
      () => {},
    );
    return () => {
      ended = true;
    };
  }, [List, loadList, stored]);
  const value = useMemo(
    () => ({
      ...stored,
      List,
      waits,
      reading:
        waits &&
        (stored.reading === true ||
          (stored.list.length > 0 && List === undefined)),
    }),
    [stored, List, waits],
  );
  return (
    <FavouritesContext.Provider value={value}>
      {children}
    </FavouritesContext.Provider>
  );
}
