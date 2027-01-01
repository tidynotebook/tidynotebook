import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { MemoryRouter, Route, Routes, useParams } from 'react-router';
import type { Workspace } from '@tidynotebook/api-client';
import {
  WorkspaceContext,
  type WorkspaceState,
} from '../app/workspace-context.ts';
import { RequireCurrentWorkspace } from './workspaces.tsx';

const page = new Window({ url: 'https://notes.example.test/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

const workspace = (workspaceId: string): Workspace => ({
  workspaceId,
  name: workspaceId,
  role: 'owner',
  personal: true,
});

/** The frame at `/w/shared`, with the lists that the server gives in turn. */
function openShared() {
  let revision = 0;
  const host = document.createElement('div');
  document.body.replaceChildren(host);
  const root = createRoot(host);
  function Frame() {
    const { workspaceId = '' } = useParams();
    return createElement(RequireCurrentWorkspace, {
      workspaceId,
      children: createElement('p', null, `Notes of ${workspaceId}`),
    });
  }
  return {
    text: () => host.textContent,
    link: () => host.querySelector('a')?.getAttribute('href'),
    list: (...names: string[]) => {
      revision += 1;
      const state: WorkspaceState = {
        status: 'ready',
        workspaceId: 'own',
        workspaces: names.map(workspace),
        revision,
        serverRevision: revision,
        failure: null,
      };
      act(() =>
        root.render(
          createElement(
            WorkspaceContext,
            {
              value: {
                state,
                reload: () => {},
                remember: () => {},
                adopt: () => {},
                forget: () => {},
              },
            },
            createElement(
              MemoryRouter,
              { initialEntries: ['/w/shared'] },
              createElement(
                Routes,
                null,
                createElement(Route, {
                  path: '/w/:workspaceId',
                  element: createElement(Frame),
                }),
              ),
            ),
          ),
        ),
      );
    },
    close: () => act(() => root.unmount()),
  };
}

/** Loads the page that the frame asks for when a list has no access. */
const loadRefusal = () =>
  act(async () => {
    await import('./no-workspace-access.tsx');
  });

await test('a link to a workspace without access says so after the server answered', async () => {
  page.sessionStorage.clear();
  const { list, text, link, close } = openShared();
  list('own');
  await loadRefusal();
  assert.doesNotMatch(text(), /You cannot open this workspace/);
  list('own');
  await loadRefusal();
  assert.match(text(), /You cannot open this workspace/);
  assert.match(document.title, /^You cannot open this workspace/);
  assert.equal(link(), '/w/own');
  close();
});

await test('a person who loses the open workspace goes to their own notes', async () => {
  page.sessionStorage.clear();
  const { list, text, close } = openShared();
  list('own', 'shared');
  assert.equal(text(), 'Notes of shared');
  list('own');
  list('own');
  await loadRefusal();
  assert.equal(text(), 'Notes of own');
  close();
});

await test('the next account of a tab does not get a refusal for the address of the last one', async () => {
  page.sessionStorage.clear();
  const last = openShared();
  last.list('own', 'shared');
  last.close();
  const next = openShared();
  next.list('own');
  next.list('own');
  await loadRefusal();
  assert.equal(next.text(), 'Notes of own');
  next.close();
});
