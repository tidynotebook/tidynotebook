import { createContext, type ReactNode } from 'react';

/** The back control that every page header of a frame draws. */
export const PageBackContext = createContext<ReactNode>(null);
