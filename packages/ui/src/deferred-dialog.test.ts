import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import { act, createElement, type ComponentType, type ReactNode } from 'react';

const page = new Window({ url: 'https://notes.example.test/' });
for (const name of Object.getOwnPropertyNames(page))
  if (!(name in globalThis))
    Object.defineProperty(globalThis, name, {
      get: () => Reflect.get(page, name),
      configurable: true,
    });
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');
const { deferredDialog } = await import('./deferred-dialog.tsx');
const { Dialog } = await import('./dialog.tsx');
const { inputSettings } = await import('./input-focus.ts');

type Props = { readonly open: boolean; readonly onClose: () => void };
const close = (): void => {};

/** A dialog whose code comes when the test says. */
function lateDialog(t: TestContext, children: ReactNode = 'Form') {
  const Form = ({ open, onClose }: Props): ReactNode =>
    createElement(Dialog, {
      open,
      onClose,
      title: 'New folder',
      titleId: 'form',
      children,
    });
  const code = Promise.withResolvers<{ default: ComponentType<Props> }>();
  const Late = deferredDialog(() => code.promise, 'New folder');
  const place = document.createElement('div');
  document.body.append(place);
  const root = createRoot(place);
  t.after(() => {
    act(() => root.unmount());
    place.remove();
  });
  return {
    Late,
    show: (open: boolean) =>
      act(() => root.render(createElement(Late, { open, onClose: close }))),
    load: () =>
      act(async () => {
        code.resolve({ default: Form });
        await code.promise;
      }),
  };
}

const panel = () => document.querySelector('[role="dialog"]');
const fades = () => panel()?.className.includes('starting:opacity-0');

await test('a dialog opens with no loading state when its code is there', async (t) => {
  const { Late, show, load } = lateDialog(t);
  show(false);
  void Late.preload();
  await load();
  show(true);
  assert.match(panel()?.textContent ?? '', /Form/);
  assert.ok(fades());
});

await test('a dialog takes the place of its loading state and does not open again', async (t) => {
  const { show, load } = lateDialog(t);
  show(true);
  assert.match(panel()?.textContent ?? '', /Loading new folder/);
  assert.ok(fades());
  await load();
  assert.equal(document.querySelectorAll('[role="dialog"]').length, 1);
  assert.match(panel()?.textContent ?? '', /Form/);
  assert.ok(!fades());
  show(false);
  assert.equal(panel(), null);
  show(true);
  assert.ok(fades());
});

await test('a loading state has the title that its dialog gets from its props', (t) => {
  const place = document.createElement('div');
  document.body.append(place);
  const root = createRoot(place);
  t.after(() => {
    act(() => root.unmount());
    place.remove();
  });
  const Late = deferredDialog<Props & { readonly folder: string }>(
    () => new Promise(() => {}),
    ({ folder }) => `Access to ${folder}`,
  );
  act(() =>
    root.render(
      createElement(Late, { open: true, onClose: close, folder: 'Work' }),
    ),
  );
  assert.equal(panel()?.querySelector('h2')?.textContent, 'Access to Work');
});

await test('a dialog that closes while its code loads gives the focus back', (t) => {
  const { show } = lateDialog(t);
  const opener = document.createElement('button');
  document.body.append(opener);
  t.after(() => opener.remove());
  show(false);
  opener.focus();
  show(true);
  assert.notEqual(document.activeElement, opener);
  show(false);
  assert.equal(document.activeElement, opener);
});

await test('a loading state does not take the focus from the content of its dialog', async (t) => {
  const { show, load } = lateDialog(t);
  const opener = document.createElement('button');
  document.body.append(opener);
  t.after(() => opener.remove());
  opener.focus();
  show(true);
  await load();
  assert.ok(panel()?.contains(document.activeElement));
});

for (const typed of ['Garden', ''])
  await test(`on a touch screen the dialog ${typed ? 'gets the text of a keyboard' : 'leaves its field alone when nobody typed'}`, async (t) => {
    Object.defineProperty(navigator, 'maxTouchPoints', {
      value: 5,
      configurable: true,
    });
    t.after(() => Reflect.deleteProperty(navigator, 'maxTouchPoints'));
    const { show, load } = lateDialog(t, createElement('input'));
    show(true);
    const held = document.activeElement;
    assert.ok(held instanceof HTMLInputElement);
    held.value = typed;
    await load();
    const field = panel()?.querySelector('input');
    assert.equal(field?.value, typed);
    assert.equal(document.activeElement === field, typed !== '');
  });

const input = (type?: string) =>
  createElement('input', { key: type ?? 'words', type });
const list = createElement(
  'select',
  { key: 'list' },
  createElement('option', null, 'never'),
  createElement('option', null, 'day'),
);
const shownPassword = createElement('input', {
  key: 'shown',
  ...inputSettings('exact'),
});
for (const [name, fields, gets] of [
  ['a list', [list, input()], true],
  ['a checkbox', [input('checkbox'), input()], true],
  ['a date', [input('date'), input()], true],
  ['a password', [input('password'), input()], false],
  ['a shown password', [list, shownPassword, input()], false],
] as const)
  await test(`on a touch screen ${name} before a text field never gets the held words`, async (t) => {
    Object.defineProperty(navigator, 'maxTouchPoints', {
      value: 5,
      configurable: true,
    });
    t.after(() => Reflect.deleteProperty(navigator, 'maxTouchPoints'));
    const { show, load } = lateDialog(t, fields);
    show(true);
    const held = document.activeElement;
    assert.ok(held instanceof HTMLInputElement);
    held.value = 'day';
    await load();
    const all = [
      ...(panel()?.querySelectorAll<HTMLInputElement>('input, select') ?? []),
    ];
    assert.deepEqual(
      all.slice(0, -1).map(({ value }) => value),
      fields
        .slice(0, -1)
        .map((field) =>
          field === list
            ? 'never'
            : field.props.type === 'checkbox'
              ? 'on'
              : '',
        ),
    );
    assert.equal(all.at(-1)?.value, gets ? 'day' : '');
    assert.equal(
      document.activeElement,
      gets ? all.at(-1) : panel()?.querySelector('button'),
    );
  });
