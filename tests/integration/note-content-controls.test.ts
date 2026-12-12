/** Real note controls with controlled geometry; native layout is checked separately. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { Window } from 'happy-dom';
import { act, createElement, useLayoutEffect } from 'react';

const browser = new Window({ url: 'http://localhost/' });
const originals = new Map<string, PropertyDescriptor | undefined>();
for (const name of [
  'window',
  'document',
  'navigator',
  'HTMLElement',
  'Element',
  'Node',
  'Event',
  'MutationObserver',
  'ResizeObserver',
  'getComputedStyle',
  'requestAnimationFrame',
  'cancelAnimationFrame',
] as const) {
  originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
  const value: unknown = browser[name];
  Object.defineProperty(globalThis, name, {
    configurable: true,
    value:
      typeof value === 'function' && /^[a-z]/.test(name)
        ? value.bind(browser)
        : value,
  });
}
originals.set(
  'IS_REACT_ACT_ENVIRONMENT',
  Object.getOwnPropertyDescriptor(globalThis, 'IS_REACT_ACT_ENVIRONMENT'),
);
Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', {
  configurable: true,
  value: true,
});
const { createRoot } = await import('react-dom/client');
const { EditorState } = await import('@codemirror/state');
const { createEditor, EditorView, formatActionOf, plainTextContext } =
  await import('@tidynotebook/editor');
const { ActiveNoteScope, revealInNote, useActiveNoteControl } =
  await import('../../apps/web/dist/features/editor/active-note.js');
const { LongNoteMetricsScope } =
  await import('../../apps/web/dist/features/editor/long-note-metrics.js');
const { NoteWordCount } =
  await import('../../apps/web/dist/features/editor/note-word-count.js');
const { wordCount } =
  await import('../../apps/web/dist/features/editor/note-metrics.js');
const { FormatToolbar } =
  await import('../../apps/web/dist/features/editor/format-toolbar.js');
const { formatToolbar } =
  await import('../../apps/web/dist/lib/format-toolbar.js');

try {
  await test('the panel and menu count words and handle a parser refusal', async () => {
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    try {
      await act(async () =>
        root.render(
          createElement(ActiveNoteScope, {
            children: createElement(NoteWordCount, {
              initialText: '# Title\n\nTwo words',
            }),
          }),
        ),
      );
      assert.equal(container.textContent, '3 words');
      assert.equal(wordCount('# One'), 1);
      await act(async () =>
        root.render(
          createElement(ActiveNoteScope, {
            children: createElement(NoteWordCount, {
              initialText: 'x'.repeat(1024 * 1024 + 1),
              menu: true,
            }),
          }),
        ),
      );
      assert.equal(container.textContent, 'Word count unavailable');
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });

  await test('both word counts follow an editor selection and return to the note total', async () => {
    const parent = document.createElement('div');
    const counts = document.createElement('div');
    document.body.append(parent, counts);
    const root = createRoot(counts);
    let selectionChanged: ((read: (() => string) | null) => void) | undefined;
    const text = '# Market\n\nBuy apples and pears';
    const view = createEditor(parent, text, () => {}, {
      onSelectedTextChange: (read) => selectionChanged?.(read),
    });
    function SelectionCounts() {
      const control = useActiveNoteControl();
      useLayoutEffect(() => {
        selectionChanged = control.selectText;
        control.register(view);
        return () => {
          selectionChanged = undefined;
        };
      }, [control]);
      return createElement(LongNoteMetricsScope, {
        initialText: text,
        children: [
          createElement(NoteWordCount, { initialText: text, key: 'panel' }),
          createElement(NoteWordCount, {
            initialText: text,
            key: 'menu',
            menu: true,
          }),
        ],
      });
    }
    function labels() {
      return [...counts.querySelectorAll('[data-note-word-count]')].map(
        (element) => element.textContent,
      );
    }
    try {
      await act(async () =>
        root.render(
          createElement(ActiveNoteScope, {
            children: createElement(SelectionCounts),
          }),
        ),
      );
      assert.deepEqual(labels(), ['5 words', '5 words']);
      await act(async () => {
        view.dispatch({ selection: { anchor: 20, head: 10 } });
        await delay(150);
      });
      assert.deepEqual(labels(), ['2 words selected', '2 words selected']);
      await act(async () => {
        view.dispatch({ selection: { anchor: 10, head: 14 } });
        await delay(150);
      });
      assert.deepEqual(labels(), ['1 word selected', '1 word selected']);
      await act(async () => view.dispatch({ selection: { anchor: 13 } }));
      assert.deepEqual(labels(), ['5 words', '5 words']);
    } finally {
      await act(async () => root.unmount());
      view.destroy();
      parent.remove();
      counts.remove();
    }
  });

  await test('outline selects the target and requests native top alignment on the same document', () => {
    const parent = document.createElement('div');
    document.body.append(parent);
    const requests: { y: string; x: string; head: number }[] = [];
    const view = new EditorView({
      parent,
      state: EditorState.create({ doc: '# First\n\nBody\n\n## Last\n\nEnd' }),
      dispatchTransactions(transactions, current) {
        for (const transaction of transactions)
          for (const effect of transaction.effects) {
            const value: unknown = effect.value;
            if (
              value &&
              typeof value === 'object' &&
              'y' in value &&
              'x' in value &&
              'range' in value &&
              typeof value.y === 'string' &&
              typeof value.x === 'string' &&
              value.range &&
              typeof value.range === 'object' &&
              'head' in value.range &&
              typeof value.range.head === 'number'
            )
              requests.push({ y: value.y, x: value.x, head: value.range.head });
          }
        current.update(transactions);
      },
    });
    try {
      const doc = view.state.doc;
      const position = doc.toString().indexOf('## Last');
      revealInNote(view, position);
      assert.equal(view.state.selection.main.head, position);
      assert.equal(view.state.doc, doc);
      assert.equal(view.hasFocus, true);
      assert.deepEqual(requests, [
        { y: 'start', x: 'nearest', head: position },
      ]);
      revealInNote(view, Number.MAX_SAFE_INTEGER);
      assert.equal(view.state.selection.main.head, doc.length);
      revealInNote(view, -3);
      assert.equal(view.state.selection.main.head, 0);
      assert.equal(view.state.doc, doc);
    } finally {
      view.destroy();
      parent.remove();
    }
  });

  await test('the full toolbar stays visible and uses one keyboard tab stop', async () => {
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    let calls = 0;
    try {
      await act(async () =>
        root.render(
          createElement(FormatToolbar, {
            context: plainTextContext,
            history: { undo: false, redo: false },
            onFormat: () => {
              calls += 1;
            },
            onHistory: () => {
              calls += 1;
            },
          }),
        ),
      );
      const row = container.querySelector('[role="toolbar"]');
      assert.ok(row instanceof HTMLElement);
      const buttons = [...row.querySelectorAll('button')];
      assert.deepEqual(
        buttons.map((button) => button.getAttribute('aria-label')),
        [
          'Undo',
          'Redo',
          ...formatToolbar.flat().map(({ id }) => formatActionOf(id).label),
        ],
      );
      assert.equal(row.querySelector('[data-toolbar-cue]'), null);
      assert.equal(row.querySelectorAll('button[tabindex="0"]').length, 1);
      const first = buttons[0];
      const last = buttons.findLast((button) => !button.disabled);
      assert.ok(first && last);
      await act(async () => first.focus());
      await act(async () =>
        first.dispatchEvent(
          new window.KeyboardEvent('keydown', { key: 'End', bubbles: true }),
        ),
      );
      assert.equal(document.activeElement, last);
      assert.equal(last.tabIndex, 0);
      assert.equal(row.querySelectorAll('button[tabindex="0"]').length, 1);
      await act(async () =>
        last.dispatchEvent(
          new window.KeyboardEvent('keydown', { key: 'Home', bubbles: true }),
        ),
      );
      assert.equal(document.activeElement, first);
      assert.equal(first.tabIndex, 0);
      assert.equal(calls, 0);
    } finally {
      await act(async () => root.unmount());
      container.remove();
    }
  });
} finally {
  for (const [name, descriptor] of originals)
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  await browser.happyDOM.close();
}
