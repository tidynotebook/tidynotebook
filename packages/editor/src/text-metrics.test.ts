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

/** The fonts of a page in Safari, which sends no `loadingdone` event. */
class SafariFonts extends EventTarget {
  status = 'loaded';
  ready: Promise<undefined> = Promise.resolve(undefined);
  readonly faces: { readonly family: string; status: string }[] = [];

  [Symbol.iterator]() {
    return this.faces[Symbol.iterator]();
  }

  /** Starts a load. The answer ends it, with a new face or with none. */
  start(family?: string): () => void {
    const { promise, resolve } = Promise.withResolvers<undefined>();
    const face = { family: family ?? '', status: 'loading' };
    if (family !== undefined) this.faces.push(face);
    this.status = 'loading';
    this.ready = promise;
    this.dispatchEvent(new Event('loading'));
    return () => {
      face.status = 'loaded';
      this.status = 'loaded';
      resolve(undefined);
    };
  }
}

await test('a measurement that makes Safari send `loading` starts no other one', async () => {
  const fonts = new SafariFonts();
  Object.assign(globalThis, { document: { fonts } });
  let heard = 0;
  const stop = watchFonts(() => {
    heard += 1;
    if (heard < 20) fonts.start()();
  });
  fonts.start('Note')();
  for (let turn = 0; turn < 60; turn += 1) await Promise.resolve();
  assert.equal(heard, 1);
  stop();
});

await test('each new font is heard with no `loadingdone` event, as in Safari', async () => {
  const fonts = new SafariFonts();
  const start = (): (() => void) => fonts.start(String(fonts.faces.length));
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
