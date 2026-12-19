import { createContext } from 'react';
import type { LocalStore } from '@tidynotebook/sync';

/** The local store of one server origin, once it is open. */
export type StoreValue = {
  readonly origin: string;
  readonly store: LocalStore | null;
  readonly error: string | null;
};

export const StoreContext = createContext<StoreValue>({
  origin: '',
  store: null,
  error: null,
});
