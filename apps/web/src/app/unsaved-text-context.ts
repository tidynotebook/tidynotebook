import { createContext } from 'react';
import { createUnsavedText, type UnsavedText } from '../lib/unsaved-text.ts';

export const UnsavedTextContext =
  createContext<UnsavedText>(createUnsavedText());
