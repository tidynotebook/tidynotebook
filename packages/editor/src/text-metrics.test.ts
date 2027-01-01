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

await test('each load of fonts is heard with no `loadingdone` event, as in Safari', async () => {
  const load = { status: 'loaded', ready: Promise.resolve() };
  const fonts = Object.assign(new EventTarget(), load);
  const start = (): (() => void) => {
    const { promise, resolve } = Promise.withResolvers<undefined>();
    fonts.status = 'loading';
    fonts.ready = promise;
    fonts.dispatchEvent(new Event('loading'));
    return () => {
      fonts.status = 'loaded';
      resolve(undefined);
    };
  };
  Object.assign(globalThis, { document: { fonts } });
  let heard = 0;
  const endFirst = start();
  const stop = watchFonts(() => {
    heard += 1;
  });
  endFirst();
  await fonts.ready;
  assert.equal(heard, 1, 'a load from before the editor');
  start()();
  await fonts.ready;
  assert.equal(heard, 2, 'a later load');
  const endLast = start();
  stop();
  endLast();
  await fonts.ready;
  assert.equal(heard, 2, 'a load after the end');
});
