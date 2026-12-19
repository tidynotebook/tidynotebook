import { lazy } from 'react';
import { preloadCalendar } from './preload-calendar.ts';
export const SidebarCalendar = lazy(async () => ({
  default: (await preloadCalendar()).SidebarCalendar,
}));
