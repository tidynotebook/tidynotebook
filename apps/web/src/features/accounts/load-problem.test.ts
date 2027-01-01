import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement } from 'react';
import { LoadProblem } from './load-problem.tsx';

const page = new Window({ url: 'https://notes.example.test/' });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

type Step = 'waits' | 'failed' | 'loaded' | 'online';

for (const [steps, reads] of [
  [['waits', 'failed', 'online'], 1],
  [['waits', 'online', 'failed'], 1],
  [['waits', 'online', 'loaded', 'failed'], 0],
  [['waits', 'loaded', 'online', 'failed'], 0],
] as const satisfies readonly (readonly [readonly Step[], number])[])
  await test(`a list reads ${String(reads)} times again after: ${steps.join(', ')}`, async (t) => {
    let read = 0;
    const onRetry = () => {
      read += 1;
    };
    const root = createRoot(document.createElement('div'));
    t.after(() => act(async () => root.unmount()));
    for (const step of steps)
      await act(async () => {
        if (step === 'online') page.dispatchEvent(new page.Event('online'));
        else
          root.render(
            createElement(LoadProblem, {
              message: step === 'failed' ? 'No connection.' : '',
              waits: step === 'waits',
              onRetry,
            }),
          );
      });
    assert.equal(read, reads);
  });
