/**
 * The motion scale is one module.
 *
 * `tools/checks/check-design-rules.mjs` refuses a transition, a duration, and an
 * easing utility outside `motion.ts`, so these names are the whole motion
 * vocabulary of the product. This test holds the two rules a reader cannot
 * see from one name alone: every name answers the reduced motion preference,
 * and every name states both halves of the scale rather than taking a
 * framework default.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import {
  cssMilliseconds,
  panelMotion,
  transitionAction,
  transitionPanel,
  transitionPanelScrim,
  transitionRaise,
  transitionSheet,
  transitionSheetScrim,
  transitionState,
  transitionSurface,
} from './motion.ts';

/** Every name of the scale, with the name a failure message reads. */
const names: readonly (readonly [string, string])[] = [
  ['transitionAction', transitionAction],
  ['transitionSurface', transitionSurface],
  ['transitionPanel', transitionPanel],
  ['transitionPanelScrim', transitionPanelScrim],
  ['transitionRaise', transitionRaise],
  ['transitionSheet', transitionSheet],
  ['transitionSheetScrim', transitionSheetScrim],
  ['transitionState', transitionState],
];

await test('every transition answers the reduced motion preference', () => {
  for (const [name, value] of names) {
    for (const part of value.split(' '))
      assert.ok(part.startsWith('motion-safe:'), `${part} of ${name}`);
  }
});

await test('every transition states its duration and its easing', () => {
  for (const [name, value] of names) {
    const parts = value.split(' ');
    assert.ok(
      parts.some((part) => /^motion-safe:duration-(?:\d+|panel)$/.test(part)),
      `${name} states no duration`,
    );
    assert.ok(
      parts.some((part) => /^motion-safe:ease-[a-z]+$/.test(part)),
      `${name} states no easing`,
    );
    assert.ok(
      parts.some((part) => part.startsWith('motion-safe:transition')),
      `${name} states no property`,
    );
  }
});

await test('every transition is named once', () => {
  const seen = new Set<string>();
  for (const [name, value] of names) {
    assert.ok(!seen.has(value), `${name} repeats another name`);
    seen.add(value);
  }
});

await test('a time of the stylesheet has the same length in each unit', () => {
  for (const time of ['200ms', '0.2s', '.2s', ' 200ms '])
    assert.equal(cssMilliseconds(time), 200, time);
  for (const time of ['', '200', 'calc(1s + 1ms)', '1.2.3s'])
    assert.equal(cssMilliseconds(time), 0, time);
});

await test('a gesture settles in the time of the panel in a production build', (t) => {
  const values: Record<string, string> = {
    '--transition-duration-panel': '.2s',
    '--ease-soft': 'ease-out',
  };
  Object.assign(globalThis, {
    document: new Window().document,
    getComputedStyle: () => ({
      getPropertyValue: (name: string) => values[name] ?? '',
    }),
  });
  t.after(() => {
    Reflect.deleteProperty(globalThis, 'document');
    Reflect.deleteProperty(globalThis, 'getComputedStyle');
  });
  const panel = document.createElement('div');
  assert.deepEqual(panelMotion(panel), { duration: 200, easing: 'ease-out' });
});
