import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  Button,
  HistoryButton,
  IconButton,
  Menu,
  installTooltips,
} from '@tidynotebook/ui';

await test('a control chooses its tooltip independently of its accessible name', () => {
  const label = 'Actions for a sample note';
  const button = (tooltip?: string) =>
    renderToStaticMarkup(createElement(Button, { label, tooltip }));
  const icon = renderToStaticMarkup(
    createElement(IconButton, { label, glyph: '…' }),
  );
  const menu = renderToStaticMarkup(createElement(Menu, { label, items: [] }));
  for (const markup of [button(), icon, menu]) {
    assert.match(markup, /aria-label="Actions for a sample note"/);
    assert.doesNotMatch(markup, / (?:data-tooltip|title)=/);
  }
  assert.match(
    button('See available actions'),
    /data-tooltip="See available actions"/,
  );
});

await test('tooltips follow fresh hover or keyboard navigation and close if the control moves', async (t) => {
  const browser = new Window({ url: 'http://localhost/' });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  for (const name of [
    'window',
    'document',
    'HTMLElement',
    'Element',
    'PointerEvent',
    'KeyboardEvent',
  ] as const) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, {
      configurable: true,
      value: browser[name],
    });
  }
  const stop = installTooltips();
  t.after(async () => {
    stop();
    await browser.happyDOM.close();
    for (const [name, original] of originals) {
      if (original === undefined) Reflect.deleteProperty(globalThis, name);
      else Object.defineProperty(globalThis, name, original);
    }
  });
  document.body.innerHTML = renderToStaticMarkup(
    createElement(HistoryButton, {
      action: 'undo',
      available: true,
      apple: false,
      tabIndex: 0,
      onClick: () => {},
    }),
  );
  const editor = document.createElement('textarea');
  document.body.append(editor);
  const trigger = document.querySelector('button');
  assert.ok(trigger);
  let top = 80;
  t.mock.method(
    trigger,
    'getBoundingClientRect',
    () => new browser.DOMRect(80, top, 24, 24),
  );
  t.mock.method(document, 'hasFocus', () => true);
  t.mock.getter(document.documentElement, 'clientWidth', () => 300);
  t.mock.getter(document.documentElement, 'clientHeight', () => 400);

  let hit: Element | null = trigger;
  t.mock.method(document, 'elementFromPoint', () => hit);
  const frames = new Map<number, FrameRequestCallback>();
  let nextFrame = 0;
  t.mock.method(
    window,
    'requestAnimationFrame',
    (callback: FrameRequestCallback) => {
      frames.set(++nextFrame, callback);
      return nextFrame;
    },
  );
  t.mock.method(window, 'cancelAnimationFrame', (id: number) =>
    frames.delete(id),
  );
  function tick(ms: number): void {
    const pending = [...frames.values()];
    frames.clear();
    for (const run of pending) run(window.performance.now() + ms);
  }
  function move(target: Element, x: number): void {
    hit = target;
    target.dispatchEvent(
      new PointerEvent('pointermove', {
        bubbles: true,
        clientX: x,
        clientY: 90,
        pointerType: 'mouse',
      }),
    );
  }
  function press(target: Element, key: string): void {
    target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
  }
  const tooltip = () => document.querySelector('[role="tooltip"]');

  editor.focus();
  move(trigger, 81);
  tick(50);
  assert.equal(tooltip(), null, 'Wait before showing a tooltip.');
  move(editor, 60);
  tick(600);
  assert.equal(tooltip(), null, 'A quick pass does not show a tooltip.');

  move(trigger, 86);
  hit = editor;
  tick(600);
  assert.equal(
    tooltip(),
    null,
    'The pointer must hit the anchor when the delay ends.',
  );

  move(trigger, 90);
  tick(600);
  const tip = tooltip();
  assert.ok(tip);
  assert.equal(tip.textContent, 'Undo (Ctrl+Z)');
  assert.ok(tip.classList.contains('pointer-events-none'));
  assert.equal(document.activeElement, editor);
  t.mock.method(
    tip,
    'getBoundingClientRect',
    () => new browser.DOMRect(60, 40, 110, 60),
  );
  move(editor, 120);
  tick(600);
  assert.equal(
    tooltip(),
    tip,
    'The person can move the pointer onto the tooltip.',
  );
  press(editor, 'Escape');
  assert.equal(tooltip(), null);

  press(editor, 'Escape');
  trigger.focus();
  tick(600);
  assert.equal(
    tooltip(),
    null,
    'Programmatic focus after Escape does not show a tooltip.',
  );
  editor.focus();
  press(editor, 'Tab');
  trigger.focus();
  tick(600);
  assert.ok(tooltip(), 'Keyboard navigation shows the shortcut.');
  const escape = new KeyboardEvent('keydown', {
    key: 'Escape',
    bubbles: true,
    cancelable: true,
  });
  trigger.dispatchEvent(escape);
  assert.equal(escape.defaultPrevented, true);
  assert.equal(document.activeElement, trigger);
  assert.equal(tooltip(), null);

  move(trigger, 92);
  tick(600);
  assert.ok(tooltip());
  top += 20;
  tick(600);
  assert.equal(tooltip(), null, 'Moving the control closes the tooltip.');
  move(trigger, 92);
  tick(600);
  assert.equal(tooltip(), null, 'A stationary pointer does not reopen it.');

  move(trigger, 93);
  tick(600);
  assert.ok(tooltip());
  trigger.remove();
  tick(600);
  assert.equal(tooltip(), null, 'Removing the control closes its tooltip.');

  const caption = document.createElement('button');
  caption.textContent = 'Restore';
  caption.dataset['tooltip'] = 'Restore';
  document.body.append(caption);
  t.mock.method(
    caption,
    'getBoundingClientRect',
    () => new browser.DOMRect(80, 80, 24, 24),
  );
  move(caption, 94);
  tick(600);
  assert.equal(tooltip(), null, 'The tooltip does not repeat visible text.');
  t.mock.getter(caption, 'scrollWidth', () => 40);
  t.mock.getter(caption, 'clientWidth', () => 24);
  move(caption, 95);
  tick(600);
  assert.equal(
    tooltip()?.textContent,
    'Restore',
    'Clipped text can be read in the tooltip.',
  );
});
