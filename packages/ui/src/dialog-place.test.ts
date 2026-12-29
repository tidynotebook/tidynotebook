import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { Window } from 'happy-dom';
import {
  act,
  createElement,
  useLayoutEffect,
  type ComponentType,
  type ReactNode,
} from 'react';

const page = new Window({ url: 'https://notes.example.test/' });
for (const name of Object.getOwnPropertyNames(page))
  if (!(name in globalThis))
    Object.defineProperty(globalThis, name, {
      get: () => Reflect.get(page, name),
      configurable: true,
    });
let phone = false;
const matchMedia = (query: string) => ({
  matches: phone && query.includes('coarse'),
  addEventListener: () => {},
  removeEventListener: () => {},
});
const padding = 24;
/** The first keyframe of each movement since the content came. */
let starts: unknown[] = [];
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  matchMedia,
  getComputedStyle: (element: HTMLElement) => ({
    paddingTop: `${padding}px`,
    paddingBottom: `${padding}px`,
    height: '400px',
    opacity: element.style.opacity || '0',
    overflowY: 'visible',
    transform: '',
    getPropertyValue: () => '',
  }),
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
Object.assign(page, { matchMedia });
const loadingTop = 295;
const contentTop = 197;
/** How much the content of a phone sheet became lower after it opened. */
let lowered = 0;
Object.defineProperties(page.HTMLElement.prototype, {
  getBoundingClientRect: {
    value(this: HTMLElement) {
      const loads = this.querySelector('[aria-busy="true"]') !== null;
      return { top: loads ? loadingTop : contentTop + lowered };
    },
  },
  offsetHeight: { value: 400 },
  clientHeight: { value: 800 },
  animate: {
    value: ([start]: Keyframe[]) => {
      starts.push(start);
      return { finished: new Promise(() => {}), cancel: () => {} };
    },
  },
});
const { createRoot } = await import('react-dom/client');
const { deferredDialog } = await import('./deferred-dialog.tsx');
const { Dialog } = await import('./dialog.tsx');
const { dialogHelpers } = await import('./use-dialog-place.ts');

type Props = { readonly open: boolean; readonly onClose: () => void };
const panel = () => document.querySelector<HTMLElement>('[role="dialog"]');

/** What the first paint of the content shows. */
type FirstPaint = {
  readonly top: string | undefined;
  readonly isVisible: boolean;
  readonly starts: readonly unknown[];
};

/** Replaces the load of the two helpers, as in a page that has none of them. */
function helpersThat(t: TestContext, answer: 'come later' | 'never come') {
  const { sheetDrag, dialogTop } = dialogHelpers;
  for (const helper of [sheetDrag, dialogTop]) {
    const { load, loaded } = helper;
    helper.loaded = undefined;
    t.after(() => {
      helper.load = load;
      helper.loaded = loaded;
    });
  }
  const { load: loadDrag } = sheetDrag;
  const { load: loadTop } = dialogTop;
  const wait = () =>
    new Promise<void>((resolve) => {
      if (answer === 'come later') setTimeout(resolve, 500);
    });
  sheetDrag.load = () => wait().then(loadDrag);
  dialogTop.load = () => wait().then(loadTop);
}

const pause = (ms: number) =>
  act(() => new Promise<void>((resolve) => setTimeout(resolve, ms)));

/** Opens a dialog whose code comes late, and reads the first paint of it. */
async function contentAfterLoading(
  t: TestContext,
  meanwhile: (loading: HTMLElement) => void = () => {},
  codeMs = 50,
): Promise<FirstPaint> {
  const code = Promise.withResolvers<{ default: ComponentType<Props> }>();
  const Late = deferredDialog(() => code.promise, 'Edit workspace');
  const paints: FirstPaint[] = [];
  function Form({ open, onClose }: Props): ReactNode {
    // This effect runs after the ones of the dialog and before the paint.
    useLayoutEffect(() => {
      paints.push({
        top: panel()?.style.marginTop,
        isVisible: panel()?.dataset['sheetReady'] !== undefined,
        starts: [...starts],
      });
    }, []);
    return createElement(Dialog, {
      open,
      onClose,
      title: 'Edit workspace',
      titleId: 'form',
      children: 'Form',
    });
  }
  const place = document.createElement('div');
  document.body.append(place);
  const root = createRoot(place);
  t.after(() => {
    act(() => root.unmount());
    place.remove();
  });
  act(() => {
    root.render(createElement(Late, { open: true, onClose: () => {} }));
  });
  // The helpers of the dialog load too.
  await pause(codeMs);
  const loading = panel();
  assert.ok(loading);
  assert.ok(loading.querySelector('[aria-busy="true"]'));
  meanwhile(loading);
  starts = [];
  code.resolve({ default: Form });
  await pause(0);
  if (paints.length === 0) await pause(350);
  assert.equal(paints.length, 1);
  assert.ok(paints[0]);
  return paints[0];
}

await test('the content of a dialog has the top edge of its loading state in its first paint', async (t) => {
  phone = false;
  const { top } = await contentAfterLoading(t);
  assert.equal(top, `${loadingTop - padding}px`);
});

await test('the content of a phone sheet is visible in its first paint and moves from the place of its loading state', async (t) => {
  phone = true;
  const first = await contentAfterLoading(t);
  assert.ok(first.isVisible);
  assert.deepEqual(first.starts, [
    { transform: `translateY(${loadingTop - contentTop}px)` },
    { opacity: 1 },
  ]);
});

await test('a phone sheet whose loading state was not visible yet opens as a new sheet', async (t) => {
  phone = true;
  const first = await contentAfterLoading(t, (loading) => {
    delete loading.dataset['sheetReady'];
  });
  assert.ok(first.isVisible);
  assert.deepEqual(first.starts, [
    { transform: 'translateY(400px)' },
    { opacity: 0 },
  ]);
});

for (const isPhone of [false, true]) {
  const screen = isPhone ? 'a phone' : 'a desktop';

  await test(`the content of a dialog waits for its helper on ${screen}`, async (t) => {
    phone = isPhone;
    helpersThat(t, 'come later');
    // React holds content that comes in the first 300 ms of a loading state.
    const first = await contentAfterLoading(t, undefined, 400);
    const way = `translateY(${loadingTop - contentTop}px)`;
    if (isPhone) assert.deepEqual(first.starts.at(-2), { transform: way });
    else assert.equal(first.top, `${loadingTop - padding}px`);
  });

  await test(`a helper that never comes holds a dialog for a short time only on ${screen}`, async (t) => {
    phone = isPhone;
    helpersThat(t, 'never come');
    await contentAfterLoading(t);
    await pause(350);
    if (isPhone) assert.equal(panel()?.dataset['sheetReady'], '');
  });
}

await test('the content of a visible sheet is visible at once without its helper', async (t) => {
  phone = true;
  const first = await contentAfterLoading(t, () =>
    helpersThat(t, 'never come'),
  );
  assert.ok(first.isVisible);
});

await test('a helper that comes after the content does not move the dialog', async (t) => {
  phone = false;
  helpersThat(t, 'come later');
  await contentAfterLoading(t);
  assert.equal(dialogHelpers.dialogTop.loaded, undefined);
  await pause(550);
  assert.ok(dialogHelpers.dialogTop.loaded);
  assert.equal(panel()?.style.marginTop, '');
});

await test('a helper that comes late leaves a phone sheet where it is, also with a new height', async (t) => {
  phone = true;
  helpersThat(t, 'come later');
  t.after(() => {
    lowered = 0;
  });
  await contentAfterLoading(t);
  assert.equal(panel()?.dataset['sheetReady'], '');
  lowered = 54;
  assert.deepEqual(starts, []);
  await pause(650);
  assert.deepEqual(starts, [{ transform: 'translateY(0px)' }, { opacity: 1 }]);
});
