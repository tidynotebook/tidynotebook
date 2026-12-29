import { createContext, useContext, type ComponentType } from 'react';
import type { Favorite, FavoriteChange } from '@tidynotebook/core';
import type { TreeDrag } from './tree-drag.ts';
import type { ShellFrameModel } from './use-shell-frame.ts';

export type FavouritesValue = {
  /** Every favourite in the order of the person, also one with no row now. */
  readonly list: readonly Favorite[];
  readonly change: (changes: readonly FavoriteChange[]) => void;
  /** Whether each of these items is a favourite. */
  readonly holds: (items: readonly Favorite[]) => boolean;
  /** Adds the items, or removes them when each one is a favourite. */
  readonly toggle: (items: readonly Favorite[]) => void;
  /** Lets the favourite folders follow a folder that this device moved. */
  readonly followFolder: (from: string, to: string) => void;
  /** Why the last addition did not happen, or `null`. */
  readonly problem: string | null;
  /** This device keeps favourites, and the sidebar still waits for them. */
  readonly reading?: boolean;
  /** This device keeps favourites, and the time to wait for them runs. */
  readonly waits?: boolean;
  /** The list in the sidebar. Its code loads with the first favourite. */
  readonly List?:
    | ComponentType<{
        readonly frame: ShellFrameModel;
        readonly drag: TreeDrag;
      }>
    | undefined;
};

/** The favourites before this device read them. */
export const noFavouritesYet: FavouritesValue = {
  list: [],
  change: () => {},
  holds: () => false,
  toggle: () => {},
  followFolder: () => {},
  problem: null,
};

export const readingFavourites: FavouritesValue = {
  ...noFavouritesYet,
  reading: true,
};

/** How long the sidebar waits for the favourites that this device keeps. */
export const favouritesWaitMs = 400;

export const FavouritesContext = createContext(noFavouritesYet);

export function useFavourites(): FavouritesValue {
  return useContext(FavouritesContext);
}

/** Adds a note to the favourites, or removes it. */
export function useToggleFavouriteNote(): (fileId: string) => void {
  const { toggle } = useFavourites();
  return (fileId) => toggle([{ kind: 'note', fileId }]);
}
