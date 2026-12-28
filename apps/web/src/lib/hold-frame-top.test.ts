import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { holdFrameTop } from './hold-frame-top.ts';

const page = new Window();
Object.assign(globalThis, { window: page, document: page.document });

function openFrame() {
  const frame = document.createElement('div');
  const heading = document.createElement('div');
  frame.append(heading);
  heading.getBoundingClientRect = () => new DOMRect(0, 210, 100, 20);
  frame.getBoundingClientRect = () => new DOMRect(0, -30, 100, 900);
  return { frame, heading, stop: holdFrameTop(frame) };
}
Object.assign(globalThis, { DOMRect: page.DOMRect });

function press(target: HTMLElement, type: string): void {
  const event = document.createEvent('Event');
  event.initEvent(type);
  target.dispatchEvent(event);
}

await test('a frame holds its first element from the first press or key', () => {
  for (const type of ['pointerdown', 'keydown']) {
    const { frame, heading, stop } = openFrame();
    assert.equal(frame.style.paddingTop, '');
    press(frame, type);
    assert.equal(frame.style.paddingTop, '240px');
    assert.equal(frame.style.justifyContent, 'flex-start');
    heading.getBoundingClientRect = () => new DOMRect(0, 100, 100, 20);
    press(frame, type);
    assert.equal(frame.style.paddingTop, '240px');
    stop();
    assert.equal(frame.style.paddingTop, '');
  }
});

await test('a new size of the window puts the frame in the centre again', () => {
  const { frame } = openFrame();
  press(frame, 'keydown');
  page.dispatchEvent(new page.Event('resize'));
  assert.equal(frame.style.paddingTop, '');
  assert.equal(frame.style.justifyContent, '');
});

await test('the page keeps the space of a scrollbar in the colour of the frame', () => {
  const page = document.documentElement.style;
  page.backgroundColor = '#191919';
  const { stop } = openFrame();
  assert.equal(page.scrollbarGutter, 'stable');
  assert.equal(page.backgroundColor, 'var(--color-surface)');
  stop();
  assert.equal(page.scrollbarGutter, '');
  assert.equal(page.backgroundColor, '#191919');
});
