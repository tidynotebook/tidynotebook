import { createContext, useContext } from 'react';
import type { FramePage } from '../lib/breadcrumb.ts';

export const RoutePageContext = createContext<FramePage | null>(null);

export function useRoutePage(): FramePage | null {
  return useContext(RoutePageContext);
}
