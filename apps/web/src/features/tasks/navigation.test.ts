/** Which list of the sidebar has the mark of the open page. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { TaskNavigation } from './navigation.tsx';

const marked = (address: string) =>
  [
    ...renderToStaticMarkup(
      createElement(
        MemoryRouter,
        { initialEntries: [address] },
        createElement(TaskNavigation, {
          workspaceId: 'alpha',
          onNavigate: () => undefined,
        }),
      ),
    ).matchAll(/<a[^>]*>/g),
  ].flatMap(([link]) =>
    link.includes('aria-current="page"')
      ? [/href="([^"]*)"/.exec(link)?.[1]]
      : [],
  );

await test('a list keeps its mark while one of its tasks is open', () => {
  for (const list of ['today', 'upcoming', 'completed']) {
    const address = `/w/alpha/tasks/${list}`;
    assert.deepEqual(marked(address), [address]);
    assert.deepEqual(marked(`${address}/task-1`), [address]);
  }
  assert.deepEqual(marked('/w/beta/tasks/today/task-1'), []);
});
