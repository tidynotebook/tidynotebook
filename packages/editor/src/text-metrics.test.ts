import assert from 'node:assert/strict';
import test from 'node:test';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { measureTextAgain, textMetrics } from './text-metrics.ts';

await test('each measurement gives the editor another theme', () => {
  // CodeMirror measures a note whose size did not change only for a theme
  // that is not the one before.
  let state = EditorState.create({ doc: 'Text', extensions: textMetrics() });
  for (let turn = 0; turn < 3; turn += 1) {
    const [before] = state.facet(EditorView.styleModule);
    state = state.update(measureTextAgain(state)).state;
    const [after] = state.facet(EditorView.styleModule);
    assert.ok(before !== undefined && after !== undefined);
    assert.ok(after !== before);
    assert.equal(state.doc.toString(), 'Text');
  }
});
