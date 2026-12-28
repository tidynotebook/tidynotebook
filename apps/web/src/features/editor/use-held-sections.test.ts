import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { sectionWaitMs, useHeldSections } from './use-held-sections.ts';

const page = new Window({ url: 'https://notes.example.test/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

/** Opens a note and gives the sections that it holds now. */
function openNote(t: TestContext) {
  const seen: { now?: ReturnType<typeof useHeldSections> } = {};
  function Probe() {
    seen.now = useHeldSections();
    return null;
  }
  const root = createRoot(document.createElement('div'));
  act(() => root.render(createElement(Probe)));
  t.after(() => act(() => root.unmount()));
  return () => {
    assert.ok(seen.now);
    return seen.now;
  };
}
const held = (now: ReturnType<typeof useHeldSections>) => [
  now.linksHeld,
  now.relatedHeld,
];

await test('requests with no answer hide no section after the limit', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const now = openNote(t);
  act(() => t.mock.timers.tick(sectionWaitMs - 1));
  assert.deepEqual(held(now()), [true, true]);
  act(() => t.mock.timers.tick(1));
  assert.deepEqual(held(now()), [false, false]);
});

await test('the wait for the links does not start again after the tasks', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const now = openNote(t);
  act(() => t.mock.timers.tick(sectionWaitMs - 100));
  act(() => now().showTasks());
  assert.deepEqual(held(now()), [false, true]);
  act(() => t.mock.timers.tick(100));
  assert.deepEqual(held(now()), [false, false]);
});

await test('a section shows with the answer, and the next note does not wait for its links', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const first = openNote(t);
  act(() => first().showTasks());
  act(() => first().showLinks());
  assert.deepEqual(held(first()), [false, false]);
  assert.deepEqual(held(openNote(t)()), [true, false]);
});
