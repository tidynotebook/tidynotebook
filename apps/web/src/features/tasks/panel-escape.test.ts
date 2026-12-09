import assert from 'node:assert/strict';
import test from 'node:test';
import { panelEscapeTarget } from './panel-escape.ts';

await test('Escape in the side panel returns to the open editor', () => {
  assert.equal(
    panelEscapeTarget({ inPanel: true, inPage: false, editorOpen: true }),
    'editor',
  );
});

await test('Escape in the side panel returns to the row when no editor is open', () => {
  assert.equal(
    panelEscapeTarget({ inPanel: true, inPage: false, editorOpen: false }),
    'row',
  );
});

await test('Escape in the page leaves the editor to close itself first', () => {
  assert.equal(
    panelEscapeTarget({ inPanel: false, inPage: true, editorOpen: true }),
    null,
  );
});

await test('Escape in the page clears the selection when the editor is closed', () => {
  assert.equal(
    panelEscapeTarget({ inPanel: false, inPage: true, editorOpen: false }),
    'clear',
  );
});

await test('Escape outside the page and the panel does nothing', () => {
  assert.equal(
    panelEscapeTarget({ inPanel: false, inPage: false, editorOpen: false }),
    null,
  );
});
