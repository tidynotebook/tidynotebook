import { Navigate, type RouteObject } from 'react-router';

/** The address of the tasks with no list opens the list of today. */
export const tasksStartRoute: RouteObject = {
  path: 'tasks',
  element: <Navigate to="today" replace />,
};
