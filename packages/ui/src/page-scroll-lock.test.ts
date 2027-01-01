import assert from 'node:assert/strict';
import test from 'node:test';
import { lockPageScroll } from './page-scroll-lock.ts';

const style = { overflow: '' };
Object.assign(globalThis, { document: { body: { style } } });

await test('the page scrolls again when the layer under a dialog closes first', () => {
  const drawer = lockPageScroll();
  const dialog = lockPageScroll();
  drawer();
  assert.equal(style.overflow, 'hidden');
  dialog();
  assert.equal(style.overflow, '');
});

await test('the page stays still under the drawer when its dialog closes', () => {
  const drawer = lockPageScroll();
  const dialog = lockPageScroll();
  dialog();
  assert.equal(style.overflow, 'hidden');
  drawer();
  assert.equal(style.overflow, '');
});
