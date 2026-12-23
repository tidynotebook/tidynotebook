import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import {
  act,
  createElement,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
  type ReactNode,
} from 'react';
import { UnsavedTextContext } from '../../app/unsaved-text-context.ts';
import type { ScreenWriter } from '../../lib/screen-writer.ts';
import { ConsentGate } from './consent-gate.tsx';

const page = new Window();
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

/** Whether the browser asks before the tab closes. */
function asksToClose(): boolean {
  const event = new page.Event('beforeunload', { cancelable: true });
  page.dispatchEvent(event);
  return event.defaultPrevented;
}

/** A gate around one note, and what the note did. */
function openGate() {
  const log: string[] = [];
  const held: { note?: ScreenWriter<boolean> } = {};
  function Note(): ReactNode {
    const unsaved = useContext(UnsavedTextContext);
    const [note] = useState(unsaved.writer);
    held.note = note;
    useLayoutEffect(() => {
      note.open();
      return note.close;
    }, [note]);
    useEffect(() => {
      log.push('start');
      return () => {
        log.push('stop');
      };
    }, []);
    return createElement('input', { id: 'note' });
  }
  const host = document.createElement('div');
  document.body.replaceChildren(host);
  const root = createRoot(host);
  return {
    log,
    host,
    unsaved: (value: boolean) => act(() => held.note?.write(value)),
    show: (waits: boolean) =>
      act(() =>
        root.render(
          createElement(ConsentGate, {
            waits,
            page: createElement('h1', null, 'Accept the terms'),
            loadPage: () => Promise.resolve(),
            children: createElement(Note),
          }),
        ),
      ),
    close: () => act(() => root.unmount()),
  };
}

await test('the application stops behind the consent page and starts again as it was', () => {
  const { show, host, log, close } = openGate();
  show(false);
  const field = host.querySelector('input');
  assert.ok(field);
  assert.equal(host.querySelector('h1'), null);
  show(true);
  assert.equal(host.querySelector('h1')?.textContent, 'Accept the terms');
  assert.equal(field.style.display, 'none');
  assert.deepEqual(log, ['start', 'stop']);
  show(false);
  assert.equal(host.querySelector('input'), field);
  assert.equal(field.style.display, '');
  assert.equal(host.querySelector('h1'), null);
  assert.deepEqual(log, ['start', 'stop', 'start']);
  close();
});

await test('an account that waits from the start opens no application', () => {
  const { show, host, log, close } = openGate();
  show(true);
  assert.equal(host.querySelector('input'), null);
  assert.deepEqual(log, []);
  close();
});

await test('the hidden application asks before the tab closes only while text is not saved', () => {
  const { show, unsaved, close } = openGate();
  show(false);
  unsaved(true);
  assert.equal(asksToClose(), false, 'the open note has its own guard');
  show(true);
  assert.equal(asksToClose(), true);
  unsaved(false);
  assert.equal(asksToClose(), false);
  unsaved(true);
  assert.equal(asksToClose(), true);
  close();
  assert.equal(asksToClose(), false);
});
