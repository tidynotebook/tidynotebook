import assert from 'node:assert/strict';
import test from 'node:test';
import { keyEndsPreview, onLinkOrCard, previewSource } from './link-preview.ts';

await test('a short note is its own preview', () => {
  assert.equal(previewSource('# Plan\n\nText\n'), '# Plan\n\nText\n');
});

await test('a long note ends between two blocks', () => {
  assert.equal(
    previewSource('One block\nof lines\n\nThe next block', 24),
    'One block\nof lines\n\n…',
  );
  assert.equal(
    previewSource('- first\n- second\n- third', 20),
    '- first\n- second\n\n…',
  );
  assert.equal(previewSource('x'.repeat(30), 10), `${'x'.repeat(10)}\n\n…`);
});

await test('a copy and a modifier key keep the card', () => {
  const press = (key: string, code: string, ctrlKey = false, metaKey = false) =>
    keyEndsPreview({ key, code, ctrlKey, metaKey });
  assert.equal(press('Control', 'ControlLeft', true), false);
  assert.equal(press('Meta', 'MetaLeft', false, true), false);
  assert.equal(press('Shift', 'ShiftLeft'), false);
  assert.equal(press('c', 'KeyC', true), false);
  assert.equal(press('с', 'KeyC', false, true), false);
  assert.equal(press('c', 'KeyC'), true);
  assert.equal(press('v', 'KeyV', true), true);
  assert.equal(press('ArrowDown', 'ArrowDown'), true);
});

await test('the card stays while the pointer goes from the link to it', () => {
  const link = { left: 100, top: 100, right: 180, bottom: 120 };
  const below = { left: 100, top: 124, right: 460, bottom: 400 };
  const above = { left: 100, top: 10, right: 460, bottom: 96 };
  for (const card of [below, above]) {
    assert.equal(onLinkOrCard(link, card, { x: 140, y: 110 }), true);
    assert.equal(onLinkOrCard(link, card, { x: 400, y: 80 }), card === above);
    assert.equal(onLinkOrCard(link, card, { x: 400, y: 200 }), card === below);
    assert.equal(onLinkOrCard(link, card, { x: 300, y: 110 }), false);
    assert.equal(onLinkOrCard(link, card, { x: 50, y: 110 }), false);
  }
  assert.equal(onLinkOrCard(link, below, { x: 140, y: 122 }), true);
});
