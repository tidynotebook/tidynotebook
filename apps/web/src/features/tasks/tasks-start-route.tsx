import type { RouteObject } from 'react-router';
import { OpenToday } from './open-today.tsx';

/** The address of the tasks with no list opens the list of today. */
export const tasksStartRoute: RouteObject = {
  path: 'tasks',
  element: <OpenToday />,
};
