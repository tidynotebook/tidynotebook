import { useContext } from 'react';
import { type StoreValue, StoreContext } from './store-context.ts';

/** Reads the local store value. */
export function useLocalStore(): StoreValue {
  return useContext(StoreContext);
}
