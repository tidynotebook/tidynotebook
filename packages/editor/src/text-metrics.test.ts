import assert from 'node:assert/strict';
import test from 'node:test';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { measureTextAgain, textMetrics, watchFonts } from './text-metrics.ts';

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

/** The fonts of a page in Safari, which tells only that a load starts. */
class SafariFonts extends EventTarget {
  status = 'loaded';
  readonly faces: { readonly family: string; status: string }[] = [];

  [Symbol.iterator]() {
    return this.faces[Symbol.iterator]();
  }

  /** Starts the load of a face. The answer ends it. */
  load(family: string): () => void {
    const face = { family, status: 'error' };
    this.faces.push(face);
    this.status = 'loading';
    this.dispatchEvent(new Event('loading'));
    return () => {
      face.status = 'loaded';
      this.status = 'loaded';
    };
  }
}

await test('each new font is heard, also when no event tells of its end', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const fonts = new SafariFonts();
  Object.assign(globalThis, { document: { fonts } });
  let heard = 0;
  const endFirst = fonts.load('First');
  const stop = watchFonts(() => {
    heard += 1;
  });
  t.mock.timers.tick(1000);
  assert.equal(heard, 0, 'a load that did not end');
  endFirst();
  t.mock.timers.tick(100);
  assert.equal(heard, 1, 'a load from before the editor');
  const endSecond = fonts.load('Second');
  t.mock.timers.tick(700);
  endSecond();
  t.mock.timers.tick(1000);
  assert.equal(heard, 2, 'a later load');
  const endLast = fonts.load('Last');
  stop();
  endLast();
  t.mock.timers.tick(1000);
  assert.equal(heard, 2, 'a load after the end');
});

await test('a measurement that makes Safari send `loading` starts no other one', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const fonts = new SafariFonts();
  Object.assign(globalThis, { document: { fonts } });
  let heard = 0;
  const stop = watchFonts(() => {
    heard += 1;
    if (heard < 20) fonts.dispatchEvent(new Event('loading'));
  });
  fonts.load('Note')();
  t.mock.timers.tick(5000);
  assert.equal(heard, 1);
  stop();
});
