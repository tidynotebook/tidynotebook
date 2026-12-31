import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';

const page = new Window({ url: 'https://notes.example.test/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');
const { MemoryRouter, useLocation, useRoutes } = await import('react-router');
const { tasksStartRoute } = await import('./tasks-start-route.tsx');

function Address() {
  const { pathname, search, hash } = useLocation();
  return pathname + search + hash;
}

function App() {
  return useRoutes([
    {
      path: '/w/:workspaceId',
      children: [
        tasksStartRoute,
        { path: 'tasks/:list', element: createElement(Address) },
      ],
    },
  ]);
}

await test('the address of the tasks with no list opens today', (t) => {
  const place = document.createElement('div');
  const root = createRoot(place);
  t.after(() => act(() => root.unmount()));
  act(() =>
    root.render(
      createElement(
        MemoryRouter,
        { initialEntries: ['/w/one/tasks?settings=tasks#top'] },
        createElement(App),
      ),
    ),
  );
  assert.equal(place.textContent, '/w/one/tasks/today?settings=tasks#top');
});
