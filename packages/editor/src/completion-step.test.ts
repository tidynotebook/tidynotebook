import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CompletionContext,
  type CompletionSource,
} from '@codemirror/autocomplete';
import { EditorState } from '@codemirror/state';
import { choicesAsOwnSteps, writeChoice } from './completion-step.ts';
import { documentHistory } from './history-controls.ts';

await test('a choice closes the undo step before and after it', () => {
  const log: string[] = [];
  let state = EditorState.create({
    doc: 'Words #ho',
    extensions: documentHistory.of({
      canUndo: () => true,
      canRedo: () => true,
      undo: () => true,
      redo: () => true,
      closeStep: () => log.push('close'),
      watch: () => () => {},
    }),
  });
  const view: Parameters<typeof writeChoice>[0] = {
    state,
    dispatch: (...specs: Parameters<EditorState['update']>) => {
      state = state.update(...specs).state;
      log.push(state.doc.toString());
    },
  };
  writeChoice(view, { label: '#home' }, '#home', 6, 9);
  assert.deepEqual(log, ['close', 'Words #home', 'close']);
});

await test('each source keeps its rows and its place', async () => {
  const context = new CompletionContext(
    EditorState.create({ doc: '#ho' }),
    3,
    true,
  );
  const result = { from: 0, options: [{ label: '#home', detail: '2 notes' }] };
  const sources: readonly CompletionSource[] = [
    () => result,
    () => Promise.resolve(result),
  ];
  for (const source of sources) {
    const made = await choicesAsOwnSteps(source)(context);
    assert.equal(made?.from, 0);
    assert.deepEqual(
      made?.options.map(({ label, detail }) => [label, detail]),
      [['#home', '2 notes']],
    );
  }
  assert.equal(await choicesAsOwnSteps(() => null)(context), null);
});
