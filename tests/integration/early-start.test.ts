/**
 * The built router starts the screen modules of the first address at once
 * (record 0177).
 *
 * Each case loads `apps/web/dist/router.js` again at a new address. The lazy
 * screen modules of the router are replaced with empty modules, so a case
 * records which screens the first address starts without loading them.
 */
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { Window } from 'happy-dom';

const browser = new Window({ url: 'http://localhost/' });
browser.document.write('<!doctype html><html><body></body></html>');
for (const name of [
  'window',
  'document',
  'navigator',
  'HTMLElement',
  'Element',
  'Node',
] as const)
  Object.defineProperty(globalThis, name, {
    configurable: true,
    value: browser[name],
  });

const routerPath = '../../apps/web/dist/router.js';
const loaders = /\/apps\/web\/dist\/(router|note-modules)\.js(\?|$)/;
const screens = new Set([
  './features/accounts/accounts.js',
  './features/editor/note-loader.js',
  './features/history/history.js',
  './features/notes/note-view.js',
  './features/notes/notes-home.js',
  './features/tasks/tasks-page.js',
  './shell/not-found.js',
  './shell/shell.js',
  './shell/workspaces.js',
]);
let load = 0;
let started: string[] = [];
let failing = false;
const hooks = registerHooks({
  resolve(specifier, context, next) {
    // Each case evaluates the router again, as a page load at a new address.
    if (specifier === routerPath) {
      const resolved = next(specifier, context);
      return { ...resolved, url: `${resolved.url}?load=${String(load)}` };
    }
    if (!loaders.test(context.parentURL ?? '') || !screens.has(specifier))
      return next(specifier, context);
    started.push(specifier.slice(2, -3));
    const source = failing
      ? `throw new Error('Importing a module script failed.'); // ${specifier}`
      : `export {}; // ${specifier}`;
    return {
      url: `data:text/javascript,${encodeURIComponent(source)}`,
      shortCircuit: true,
    };
  },
});
const unhandled: unknown[] = [];
process.on('unhandledRejection', (reason) => unhandled.push(reason));
/** The screens that the router starts when it first loads at `path`. */
async function startedAt(path: string): Promise<string[]> {
  browser.happyDOM.setURL(`http://localhost${path}`);
  started = [];
  load += 1;
  await import('../../apps/web/dist/router.js');
  await new Promise((settled) => setImmediate(settled));
  return [...started].sort();
}

try {
  await test('a note address starts the frame and the note screen at once', async () => {
    assert.deepEqual(await startedAt('/w/one/notes/two'), [
      'features/notes/note-view',
      'shell/shell',
    ]);
  });

  await test('the home and the task lists of a workspace start with the frame', async () => {
    assert.deepEqual(await startedAt('/w/one'), [
      'features/notes/notes-home',
      'shell/shell',
    ]);
    assert.deepEqual(await startedAt('/w/one/tasks/today'), [
      'features/tasks/tasks-page',
      'shell/shell',
    ]);
  });

  await test('the root address of an installed application starts its home', async () => {
    // The start address of the manifest is the root. It opens Tasks Today in
    // the chosen workspace, so it starts the frame and the task screen too.
    assert.deepEqual(await startedAt('/'), [
      'features/tasks/tasks-page',
      'shell/shell',
      'shell/workspaces',
    ]);
    assert.deepEqual(await startedAt('/an-older-address'), [
      'shell/shell',
      'shell/workspaces',
    ]);
  });

  await test('an address with no early screen starts only what it marks', async () => {
    assert.deepEqual(await startedAt('/login'), []);
    assert.deepEqual(await startedAt('/w/one/notes/two/history'), [
      'shell/shell',
    ]);
  });

  await test('a screen module that does not arrive is left to its route boundary', async () => {
    failing = true;
    try {
      assert.deepEqual(await startedAt('/w/one/notes/two'), [
        'features/notes/note-view',
        'shell/shell',
      ]);
    } finally {
      failing = false;
    }
    await new Promise((settled) => setImmediate(settled));
    assert.deepEqual(unhandled, []);
  });
} finally {
  hooks.deregister();
  await browser.happyDOM.close();
}
