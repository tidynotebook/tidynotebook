/**
 * Settings as a modal over the current page (issue 517, items 5 to 10).
 *
 * The built host, the modal body, the old routes and the Sign out check run
 * in a DOM with a memory router. Only the hooks of the application context
 * are replaced, so no server or database is needed.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { registerHooks } from 'node:module';
import { Window } from 'happy-dom';
import { configureClient } from '@tidynotebook/api-client';
import {
  act,
  createElement,
  StrictMode,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  MemoryRouter,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from 'react-router';
import { setLastAdministrator } from './support/administration-settings-fixture.ts';
import {
  failSettingsLoad,
  finishSettingsLoad,
  finishSettingsPlaceholderLoad,
} from './support/settings-load-gate.ts';
import {
  calls,
  setAdministrator,
  setInstallationAnalytics,
  preferenceWrites,
  refusePreferenceWrites,
  setWaiting,
  setSessions,
  sessionWrites,
  resetApiKeys,
  refuseApiKeyCreation,
  replaceSessionAccount,
  useSession as readSession,
} from './support/settings-modal-fixture.ts';

const browser = new Window({ url: 'http://localhost/' });
const globals = [
  'window',
  'document',
  'navigator',
  'HTMLElement',
  'Element',
  'Node',
  'MutationObserver',
  'getComputedStyle',
  'requestAnimationFrame',
  'cancelAnimationFrame',
  'sessionStorage',
  'localStorage',
] as const;
const originals = new Map<string, PropertyDescriptor | undefined>();
const originalAct = Object.getOwnPropertyDescriptor(
  globalThis,
  'IS_REACT_ACT_ENVIRONMENT',
);
const originalMatchMedia = Object.getOwnPropertyDescriptor(
  browser,
  'matchMedia',
);
const originalFetch = Object.getOwnPropertyDescriptor(globalThis, 'fetch');
const originalWindowFetch = Object.getOwnPropertyDescriptor(browser, 'fetch');
let unexpectedNetwork = 0;
/** Refuse a service call that escapes the controlled operation fixtures. */
async function refuseNetwork(): Promise<never> {
  unexpectedNetwork += 1;
  throw new Error('Unexpected Settings fixture network request');
}
Object.defineProperty(globalThis, 'fetch', {
  configurable: true,
  value: refuseNetwork,
});
Object.defineProperty(browser, 'fetch', {
  configurable: true,
  value: refuseNetwork,
});
for (const name of globals) {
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
Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', {
  configurable: true,
  value: true,
});
const fixture = new URL('./support/settings-modal-fixture.ts', import.meta.url)
  .href;
const adminFixture = new URL(
  './support/administration-settings-fixture.ts',
  import.meta.url,
).href;
const folderFixture = new URL(
  './support/folder-picker-fixture.ts',
  import.meta.url,
).href;
const loadFailure = '?load-failure';
const contentFailure = '?content-failure';
let failureHost = '';
const hooks = registerHooks({
  resolve(specifier, context, next) {
    const parent = context.parentURL ?? '';
    if (failureHost && specifier.endsWith('/shell/settings-modal.js')) {
      const resolved = next(specifier, context);
      return { ...resolved, url: resolved.url + failureHost };
    }
    if (specifier === './settings-loading.js') {
      if (parent.endsWith(`/shell/settings-modal.js${loadFailure}`))
        throw new Error('Settings placeholder unavailable');
      if (parent.endsWith('/shell/settings-modal.js'))
        return {
          url: new URL(
            './support/settings-placeholder-fixture.ts',
            import.meta.url,
          ).href,
          shortCircuit: true,
        };
    }
    if (
      parent.split('?')[0]?.endsWith('/shell/settings-modal.js') &&
      specifier.endsWith('/accounts/account-settings.js')
    )
      return {
        url: new URL(
          parent.endsWith(contentFailure)
            ? './support/settings-failure-fixture.ts'
            : './support/settings-loading-fixture.ts',
          import.meta.url,
        ).href,
        shortCircuit: true,
      };
    if (parent.includes('/apps/web/dist/')) {
      if (
        (parent.endsWith('/administration.js') ||
          parent.endsWith('/installation-settings.js')) &&
        specifier === '@tidynotebook/api-client'
      )
        return { url: adminFixture, shortCircuit: true };
      if (
        (parent.endsWith('/api-keys.js') ||
          parent.endsWith('/legal-links.js') ||
          parent.endsWith('/account-settings.js') ||
          parent.endsWith('/usage-analytics-settings.js')) &&
        specifier === '@tidynotebook/api-client'
      )
        return { url: fixture, shortCircuit: true };
      if (/^(\.\.\/)+app\.js$/.test(specifier))
        return { url: fixture, shortCircuit: true };
      if (
        (parent.endsWith('/template-settings.js') ||
          parent.endsWith('/daily-note-settings.js')) &&
        (specifier === '../../shell/files.js' ||
          specifier === './templates.js' ||
          specifier === './daily-notes.js')
      )
        return { url: folderFixture, shortCircuit: true };
      if (
        parent.endsWith('/general-settings.js') &&
        specifier === '../daily-notes/daily-notes.js'
      )
        return { url: folderFixture, shortCircuit: true };
    }
    return next(specifier, context);
  },
});
const { createRoot } = await import('react-dom/client');
const { SettingsModalHost, useOpenSettings } =
  await import('../../apps/web/dist/shell/settings-modal.js');
let SettingsHost = SettingsModalHost;
let useSettingsOpener = useOpenSettings;
const { LegacySettingsRedirect } =
  await import('../../apps/web/dist/shell/legacy-settings.js');
const { AdministrationRedirect } =
  await import('../../apps/web/dist/features/accounts/administration-redirect.js');
const { useSignOut } = await import('../../apps/web/dist/shell/sign-out.js');
const { useNavigationDrawer } =
  await import('../../apps/web/dist/shell/use-navigation-drawer.js');
const { RequireSession } =
  await import('../../apps/web/dist/features/accounts/require-session.js');

const container = document.createElement('div');
document.body.append(container);
const root = createRoot(container);
/** Restore the own descriptor, including an inherited matchMedia method. */
function restoreMatchMedia(descriptor: PropertyDescriptor | undefined): void {
  if (descriptor) Object.defineProperty(window, 'matchMedia', descriptor);
  else Reflect.deleteProperty(window, 'matchMedia');
}
/** Releases the DOM and the module hooks after the last test. */
async function release(): Promise<void> {
  await act(async () => root.unmount());
  hooks.deregister();
  restoreMatchMedia(originalMatchMedia);
  if (originalAct)
    Object.defineProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT', originalAct);
  else Reflect.deleteProperty(globalThis, 'IS_REACT_ACT_ENVIRONMENT');
  if (originalFetch) Object.defineProperty(globalThis, 'fetch', originalFetch);
  else Reflect.deleteProperty(globalThis, 'fetch');
  if (originalWindowFetch)
    Object.defineProperty(browser, 'fetch', originalWindowFetch);
  else Reflect.deleteProperty(browser, 'fetch');
  for (const [name, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
  await browser.happyDOM.close();
  assert.deepEqual(
    Object.getOwnPropertyDescriptor(globalThis, 'IS_REACT_ACT_ENVIRONMENT'),
    originalAct,
  );
  assert.deepEqual(
    Object.getOwnPropertyDescriptor(browser, 'matchMedia'),
    originalMatchMedia,
  );
  assert.equal(unexpectedNetwork, 0);
}

/** The address that the router shows now. */
let address = '';
let locationKey = '';
/** How often the page under the modal mounted. */
let mounts = 0;

/** Writes the current address where the test reads it. */
function LocationProbe(): ReactNode {
  const location = useLocation();
  address = `${location.pathname}${location.search}`;
  locationKey = location.key;
  return null;
}

/** A page with an open note: a field with unsaved text and the opener. */
function NotePage(): ReactNode {
  const openSettings = useSettingsOpener();
  const [text, setText] = useState('Unsaved draft');
  const counted = useRef(false);
  useEffect(() => {
    if (counted.current) return;
    counted.current = true;
    mounts += 1;
  }, []);
  return createElement(
    'main',
    null,
    createElement('textarea', {
      id: 'note-text',
      value: text,
      onChange: (event: { target: { value: string } }) =>
        setText(event.target.value),
    }),
    createElement(
      'button',
      { type: 'button', id: 'open-settings', onClick: () => openSettings() },
      'Settings',
    ),
    createElement(
      'button',
      {
        type: 'button',
        id: 'open-templates',
        onClick: () => openSettings('templates'),
      },
      'Manage templates',
    ),
  );
}

/** Goes to one address from inside the router. */
let go: (to: string) => void = () => {};
function Navigator(): ReactNode {
  const navigate = useNavigate();
  go = (to) => {
    void navigate(to);
  };
  return null;
}

/** The frame: the routes of a workspace, the host, and the old route. */
function Frame(): ReactNode {
  const [, setDrawerOpen] = useState(false);
  useNavigationDrawer(false, setDrawerOpen);
  return createElement(
    Routes,
    null,
    createElement(Route, {
      path: '/w/:workspaceId/accounts',
      element: createElement(AdministrationRedirect),
    }),
    createElement(Route, {
      path: '/w/:workspaceId/settings/:settingsPage?',
      element: createElement(LegacySettingsRedirect),
    }),
    createElement(Route, {
      path: '/w/:workspaceId/*',
      element: createElement(
        RequireSession,
        null,
        createElement(
          'div',
          null,
          createElement(NotePage),
          createElement(SettingsHost, { workspaceId: 'one' }),
        ),
      ),
    }),
  );
}

let renders = 0;
/** Mounts the frame at one address, with nothing left from a previous test. */
async function show(entry: string, strict = false): Promise<void> {
  renders += 1;
  mounts = 0;
  await act(async () => {
    const frame = createElement(
      MemoryRouter,
      { key: String(renders), initialEntries: [entry] },
      createElement(LocationProbe),
      createElement(Navigator),
      createElement(Frame),
    );
    root.render(strict ? createElement(StrictMode, null, frame) : frame);
  });
  await settle();
}

/** Lets the lazy modal body and the effects finish. */
async function settle(): Promise<void> {
  for (let round = 0; round < 5; round += 1)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
}

function dialog(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[role="dialog"]');
}

function button(
  label: string,
  scope: ParentNode = [...document.querySelectorAll('[role="dialog"]')].at(
    -1,
  ) ?? container,
): HTMLElement {
  const found = [...scope.querySelectorAll<HTMLElement>('button')].find(
    (candidate) =>
      candidate.getAttribute('aria-label') === label ||
      candidate.textContent?.trim() === label,
  );
  assert.ok(found, `Missing button: ${label}`);
  return found;
}

function sectionButton(page: string): HTMLElement {
  const found = container.querySelector<HTMLElement>(
    `[data-settings-page="${page}"]`,
  );
  assert.ok(found, `Missing section: ${page}`);
  return found;
}

async function click(element: HTMLElement): Promise<void> {
  await act(async () => element.click());
  await settle();
}

async function escape(): Promise<void> {
  const target = document.activeElement ?? document.body;
  await act(async () =>
    target.dispatchEvent(
      new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
    ),
  );
  await settle();
}

/** Compare identity without formatting the connected DOM graph on failure. */
function assertElement(
  actual: Element | null | undefined,
  expected: Element | null | undefined,
): void {
  assert.ok(actual === expected, 'The expected DOM element does not match.');
}

/** Control width and pointer separately, with real change-event delivery. */
function settingsMedia(
  initialWidth: number,
  initialCoarse: boolean,
  initialFontSize = 16,
) {
  const descriptor = Object.getOwnPropertyDescriptor(window, 'matchMedia');
  const original = window.matchMedia.bind(window);
  const queries = new Map<string, MediaQueryList>();
  const listeners = new Set<EventListenerOrEventListenerObject>();
  let width = initialWidth;
  let coarse = initialCoarse;
  const matches = (query: string, fallback: boolean): boolean => {
    if (query === '(width < 48rem)') return width < 48 * initialFontSize;
    const min = /min-width:\s*(\d+)(px|rem)/.exec(query);
    const max = /max-width:\s*(\d+)(px|rem)/.exec(query);
    const pixels = (match: RegExpExecArray): number =>
      Number(match[1]) * (match[2] === 'rem' ? initialFontSize : 1);
    if (min === null && max === null && !query.includes('pointer:'))
      return fallback;
    return (
      (min === null || width >= pixels(min)) &&
      (max === null || width <= pixels(max)) &&
      (!query.includes('pointer: coarse') || coarse) &&
      (!query.includes('pointer: fine') || !coarse)
    );
  };
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: (query: string): MediaQueryList => {
      const cached = queries.get(query);
      if (cached) return cached;
      const result = original(query);
      const fallback = result.matches;
      Object.defineProperty(result, 'matches', {
        configurable: true,
        get: () => matches(query, fallback),
      });
      if (query === '(min-width: 64rem)') {
        const add = result.addEventListener.bind(result);
        const remove = result.removeEventListener.bind(result);
        Object.defineProperty(result, 'addEventListener', {
          configurable: true,
          value: (
            type: string,
            listener: EventListenerOrEventListenerObject | null,
            options?: boolean | AddEventListenerOptions,
          ): void => {
            if (type === 'change' && listener) listeners.add(listener);
            if (listener) add(type, listener, options);
          },
        });
        Object.defineProperty(result, 'removeEventListener', {
          configurable: true,
          value: (
            type: string,
            listener: EventListenerOrEventListenerObject | null,
            options?: boolean | EventListenerOptions,
          ): void => {
            if (type === 'change' && listener) listeners.delete(listener);
            if (listener) remove(type, listener, options);
          },
        });
      }
      queries.set(query, result);
      return result;
    },
  });
  return {
    async change(
      nextWidth: number,
      nextCoarse = coarse,
      beforeNotify?: () => void,
    ): Promise<void> {
      const before = new Map(
        [...queries].map(([query, result]) => [query, result.matches]),
      );
      await act(async () => {
        width = nextWidth;
        coarse = nextCoarse;
        beforeNotify?.();
        for (const [query, result] of queries)
          if (before.get(query) !== result.matches)
            result.dispatchEvent(new window.Event('change'));
      });
    },
    get subscriptions(): number {
      return listeners.size;
    },
    restore(): void {
      restoreMatchMedia(descriptor);
      assert.equal(listeners.size, 0, 'Settings releases its width listener');
      assert.deepEqual(
        Object.getOwnPropertyDescriptor(window, 'matchMedia'),
        descriptor,
      );
    },
  };
}

/** Read the current section from the actual navigation, including Profile. */
function currentSettingsRows(): string[] {
  const nav = dialog()?.querySelector('nav[aria-label="Settings sections"]');
  assert.ok(nav);
  const list = nav.closest('.ui-settings-navigation');
  assert.ok(list);
  return [...list.querySelectorAll('[aria-current="page"]')].map((row) => {
    if (row.getAttribute('aria-label')?.startsWith('Profile,'))
      return 'account';
    const path = row.getAttribute('data-settings-page');
    assert.ok(path, 'The current row names a Settings page');
    return path;
  });
}

await test('a missing Settings placeholder keeps the note open and shows a close control', async () => {
  failureHost = loadFailure;
  try {
    const failed = await import('../../apps/web/dist/shell/settings-modal.js');
    SettingsHost = failed.SettingsModalHost;
    useSettingsOpener = failed.useOpenSettings;
  } finally {
    failureHost = '';
  }
  try {
    await show('/w/one/notes/n1');
    const note = container.querySelector('textarea');
    const open = button('Manage templates', container);
    await act(async () => {
      open.focus();
      open.click();
    });
    assert.equal(
      dialog()?.querySelector('[role="alert"]')?.textContent,
      'Could not load settings.',
    );
    assertElement(container.querySelector('textarea'), note);
    await act(async () => button('Close dialog').click());
    await settle();
    assert.equal(dialog(), null);
    assert.equal(address, '/w/one/notes/n1');
    assertElement(container.querySelector('textarea'), note);
    assertElement(document.activeElement, open);
    assert.equal(note?.value, 'Unsaved draft');
  } finally {
    SettingsHost = SettingsModalHost;
    useSettingsOpener = useOpenSettings;
  }
});

await test('pending Settings keeps the note and route controls through loading and completion', async () => {
  await show('/w/one/notes/n1');
  const note = container.querySelector('textarea');
  const open = button('Manage templates', container);
  await act(async () => {
    open.focus();
    open.click();
  });
  const status = dialog()?.querySelector('[role="status"]');
  assert.equal(status?.textContent, 'Loading settings');
  assert.equal(status?.getAttribute('aria-busy'), 'true');
  assert.ok(!status?.closest('.sr-only'));
  assert.ok(dialog()?.classList.contains('lg:h-settings'));
  await act(async () => button('Close dialog').click());
  await settle();
  assertElement(document.activeElement, open);
  assert.equal(address, '/w/one/notes/n1');
  assertElement(container.querySelector('textarea'), note);
  await act(async () => open.click());
  await act(async () => {
    finishSettingsPlaceholderLoad();
    await import('./support/settings-placeholder-fixture.ts');
  });
  assert.ok(dialog());
  assert.equal(
    [...(dialog()?.querySelectorAll('[role="status"]') ?? [])].filter(
      (status) => !status.closest('[aria-hidden="true"]'),
    ).length,
    1,
  );
  assert.ok(dialog()?.textContent?.includes('Loading settings'));
  await act(async () => button('Back to Settings').click());
  assert.equal(address, '/w/one/notes/n1?settings=');
  assert.equal(document.activeElement?.textContent, 'Settings');
  assert.ok(dialog()?.contains(document.activeElement));
  await act(async () => button('Close Settings').click());
  assert.equal(dialog(), null);
  assert.equal(address, '/w/one/notes/n1');
  assertElement(container.querySelector('textarea'), note);
  await act(async () => button('Manage templates', container).click());
  await act(async () => {
    finishSettingsLoad();
    await import('./support/settings-loading-fixture.ts');
  });
  assert.ok(dialog()?.querySelector('[data-settings-page="templates"]'));
  assert.ok(!dialog()?.textContent?.includes('Loading settings'));
  assertElement(container.querySelector('textarea'), note);
  assert.equal(note?.value, 'Unsaved draft');
  assert.equal(mounts, 1);
  await act(async () => button('Close Settings').click());
});

await test('closing Settings after a load failure returns focus to its opener', async () => {
  failureHost = contentFailure;
  try {
    const failed = await import('../../apps/web/dist/shell/settings-modal.js');
    SettingsHost = failed.SettingsModalHost;
    useSettingsOpener = failed.useOpenSettings;
  } finally {
    failureHost = '';
  }
  try {
    await show('/w/one/notes/n1');
    const open = button('Manage templates', container);
    await act(async () => {
      open.focus();
      open.click();
    });
    await settle();
    assert.match(dialog()?.textContent ?? '', /Loading settings/);
    button('Back to Settings').focus();
    assert.ok(dialog()?.contains(document.activeElement));
    await act(async () => {
      failSettingsLoad();
      await import('./support/settings-failure-fixture.ts').catch(() => {});
    });
    await settle();
    assert.equal(
      dialog()?.querySelector('[role="alert"]')?.textContent,
      'Could not load settings.',
    );
    await act(async () => button('Close dialog').click());
    assert.equal(address, '/w/one/notes/n1');
    assertElement(document.activeElement, open);
  } finally {
    SettingsHost = SettingsModalHost;
    useSettingsOpener = useOpenSettings;
  }
});

await test('desktop task settings show and announce the action description', async () => {
  await show('/w/one/notes/n1?settings=tasks');
  const choice = [
    ...(dialog()?.querySelectorAll<HTMLButtonElement>(
      'button.ui-settings-choice',
    ) ?? []),
  ].find((row) => row.textContent.includes('Automatic reminder'));
  assert.ok(choice);
  await act(async () => choice.click());
  const action = [...document.querySelectorAll('[role="dialog"]')].at(-1);
  const description = action?.getAttribute('aria-describedby');
  assert.ok(description);
  assert.equal(
    document.getElementById(description)?.textContent,
    'Choose when to get a reminder.',
  );
  await act(async () => button('Close dialog').click());
  await act(async () => button('Close Settings').click());
});

await test('General settings hold the start view and the time zone', async () => {
  await show('/w/one/notes/n1?settings=general');
  const modal = dialog();
  assert.ok(modal?.querySelector('#start-view-heading'));
  assert.ok(modal?.querySelector('#task-time-zone-heading'));
  const choice = [
    ...(modal?.querySelectorAll<HTMLButtonElement>(
      'button.ui-settings-choice',
    ) ?? []),
  ].find((row) => row.textContent.includes('Open first'));
  assert.ok(choice);
  assert.match(choice.textContent, /Today in Tasks/);
  await act(async () => choice.click());
  const action = [...document.querySelectorAll('[role="dialog"]')].at(-1);
  const description = action?.getAttribute('aria-describedby');
  assert.ok(description);
  assert.equal(
    document.getElementById(description)?.textContent,
    'Choose what opens when you open the app.',
  );
  assert.deepEqual(
    [...(action?.querySelectorAll('#start-view option') ?? [])].map(
      (option) => option.textContent,
    ),
    [
      'Default, Today in Tasks',
      'Today in Tasks',
      "Today's daily note",
      'All notes',
    ],
  );
  assert.equal(
    action?.querySelector<HTMLSelectElement>('#start-view')?.value,
    '',
  );
  await act(async () => button('Close dialog').click());
  await act(async () => button('Close Settings').click());
});

await test('Settings follows the CSS breakpoint with a larger browser initial font', async () => {
  const media = settingsMedia(1280, false, 20);
  const restore = responsiveFocusBoxes();
  try {
    await show('/w/one/notes/n1?settings=');
    const title = dialog()?.querySelector<HTMLElement>(
      '.ui-settings-header-title',
    );
    assert.ok(title);
    assert.deepEqual(currentSettingsRows(), ['appearance']);
    assertElement(document.activeElement, title);
    await media.change(1279, false, () => title.blur());
    assert.deepEqual(currentSettingsRows(), []);
    const listTitle = dialog()?.querySelector<HTMLElement>(
      '.ui-settings-root-heading [tabindex="-1"]',
    );
    assert.ok(listTitle);
    assertElement(document.activeElement, listTitle);
    await media.change(1280, false, () => listTitle.blur());
    assert.deepEqual(currentSettingsRows(), ['appearance']);
    assertElement(document.activeElement, title);
    await show('/w/one/notes/n1?settings=');
    await media.change(1100);
    await show('/w/one/notes/n1?settings=');
    assert.deepEqual(currentSettingsRows(), []);
    assert.equal(document.activeElement?.textContent, 'Settings');
  } finally {
    await show('/w/one/notes/n1');
    restore();
    media.restore();
  }
});

await test('wide empty Settings names the displayed Appearance section as current', async () => {
  const media = settingsMedia(1024, false);
  try {
    await show('/w/one/notes/n1?settings=');
    assert.equal(address, '/w/one/notes/n1?settings=');
    assert.deepEqual(currentSettingsRows(), ['appearance']);
  } finally {
    await show('/w/one/notes/n1');
    media.restore();
  }
});

await test('Settings current state follows resolved pages and capabilities in both layouts and pointer modes', async (t) => {
  for (const width of [1023, 1024])
    for (const coarse of [false, true])
      await t.test(`${width}px, coarse=${String(coarse)}`, async () => {
        const media = settingsMedia(width, coarse);
        try {
          await show('/w/one/notes/n1?settings=');
          assert.deepEqual(
            currentSettingsRows(),
            width >= 1024 ? ['appearance'] : [],
          );
          for (const [value, resolved] of [
            ['appearance', 'appearance'],
            ['account', 'account'],
            ['devices', 'devices'],
            ['profile', 'account'],
            ['spelling', 'appearance'],
            ['unknown', 'appearance'],
            ['billing', 'appearance'],
            ['mail', 'appearance'],
          ]) {
            await act(async () => go(`/w/one/notes/n1?settings=${value}`));
            assert.equal(address, `/w/one/notes/n1?settings=${resolved}`);
            assert.deepEqual(currentSettingsRows(), [resolved]);
            assert.equal(
              dialog()?.querySelector('[data-settings-page="mail"]'),
              null,
            );
          }
          setAdministrator(true);
          for (const page of ['accounts', 'mail', 'legal', 'reports']) {
            await show(`/w/one/notes/n1?settings=${page}`);
            assert.deepEqual(currentSettingsRows(), [page]);
          }
          await click(
            button(
              'Back to Settings',
              dialog()?.querySelector('.ui-settings-column') ?? container,
            ),
          );
          assert.equal(address, '/w/one/notes/n1?settings=');
          assert.deepEqual(
            currentSettingsRows(),
            width >= 1024 ? ['appearance'] : [],
          );
          assertElement(document.activeElement, sectionButton('reports'));
          await escape();
          assertElement(dialog(), null);
          await click(button('Settings', container));
          assert.deepEqual(
            currentSettingsRows(),
            width >= 1024 ? ['appearance'] : [],
          );
        } finally {
          setAdministrator(false);
          await show('/w/one/notes/n1');
          media.restore();
        }
      });
});

await test('Settings width changes preserve focus, address and the open note, and release listeners in Strict Mode', async (t) => {
  for (const coarse of [false, true])
    await t.test(`coarse=${String(coarse)}`, async () => {
      const media = settingsMedia(1023, coarse);
      try {
        await show('/w/one/notes/n1?settings=', true);
        assert.deepEqual(currentSettingsRows(), []);
        assert.equal(media.subscriptions, 1);
        const field =
          container.querySelector<HTMLTextAreaElement>('#note-text');
        assert.ok(field);
        field.setSelectionRange(2, 6);
        const held = sectionButton('devices');
        held.focus();
        const key = locationKey;
        const count = mounts;
        for (const width of [1024, 1023, 1024, 1023]) {
          await media.change(width);
          assert.deepEqual(
            currentSettingsRows(),
            width >= 1024 ? ['appearance'] : [],
          );
          assertElement(document.activeElement, held);
          assert.equal(address, '/w/one/notes/n1?settings=');
          assert.equal(locationKey, key);
          assert.equal(mounts, count);
          assertElement(container.querySelector('#note-text'), field);
          assert.equal(field.value, 'Unsaved draft');
          assert.deepEqual([field.selectionStart, field.selectionEnd], [2, 6]);
          assert.equal(media.subscriptions, 1);
        }
        await click(held);
        const explicitFocus = document.activeElement;
        const explicitKey = locationKey;
        for (const width of [1024, 1023]) {
          await media.change(width);
          assert.deepEqual(currentSettingsRows(), ['devices']);
          assertElement(document.activeElement, explicitFocus);
          assert.equal(locationKey, explicitKey);
          assert.equal(address, '/w/one/notes/n1?settings=devices');
          assert.equal(mounts, count);
        }
        await escape();
        assert.equal(media.subscriptions, 0);
        await media.change(1024, !coarse);
        assertElement(dialog(), null);
        await click(button('Settings', container));
        assert.deepEqual(currentSettingsRows(), ['appearance']);
        assert.equal(media.subscriptions, 1);
      } finally {
        await show('/w/one/notes/n1');
        media.restore();
      }
    });
});

/** Controlled CSS-box and focused-window boundaries, not browser paint proof. */
function responsiveFocusBoxes(): () => void {
  const proto = window.HTMLElement.prototype;
  const originals = new Map<PropertyKey, PropertyDescriptor | undefined>([
    [
      'checkVisibility',
      Object.getOwnPropertyDescriptor(proto, 'checkVisibility'),
    ],
    [
      'getClientRects',
      Object.getOwnPropertyDescriptor(proto, 'getClientRects'),
    ],
  ]);
  const focused = Object.getOwnPropertyDescriptor(document, 'hasFocus');
  const shown = (element: HTMLElement): boolean => {
    const wide = window.matchMedia('(min-width: 64rem)').matches;
    if (element.closest('[hidden]')) return false;
    if (wide && element.closest('.ui-settings-root-heading')) return false;
    if (wide && element.getAttribute('aria-label') === 'Back to Settings')
      return false;
    const column = element.closest('.ui-settings-column');
    return !(column?.classList.contains('hidden') && !wide);
  };
  Object.defineProperty(proto, 'checkVisibility', {
    configurable: true,
    value: function (this: HTMLElement): boolean {
      return shown(this);
    },
  });
  Object.defineProperty(proto, 'getClientRects', {
    configurable: true,
    value: function (this: HTMLElement): DOMRectList {
      const boxes = shown(this) ? [new window.DOMRect(0, 0, 100, 20)] : [];
      return Object.assign(boxes, {
        item: (index: number) => boxes[index] ?? null,
      });
    },
  });
  Object.defineProperty(document, 'hasFocus', {
    configurable: true,
    value: () => true,
  });
  return () => {
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(proto, key, descriptor);
      else Reflect.deleteProperty(proto, key);
    }
    if (focused) Object.defineProperty(document, 'hasFocus', focused);
    else Reflect.deleteProperty(document, 'hasFocus');
  };
}

await test('responsive Settings repairs only actual focus hidden by a crossing', async () => {
  const media = settingsMedia(1440, false);
  const restore = responsiveFocusBoxes();
  try {
    await show('/w/one/notes/n1?settings=', true);
    const draft = container.querySelector<HTMLTextAreaElement>('#note-text');
    assert.ok(draft);
    draft.setSelectionRange(2, 6);
    const key = locationKey;
    const title = dialog()?.querySelector<HTMLElement>(
      '.ui-settings-header-title',
    );
    assert.ok(title);
    assertElement(document.activeElement, title);
    await media.change(390, false, () => title.blur());
    const listTitle = dialog()?.querySelector<HTMLElement>(
      '.ui-settings-root-heading [tabindex="-1"]',
    );
    assert.ok(listTitle);
    assertElement(document.activeElement, listTitle);
    await media.change(1024, false, () => listTitle.blur());
    assertElement(document.activeElement, title);
    const devices = sectionButton('devices');
    devices.focus();
    for (const width of [1440, 1023, 390, 320, 1024]) {
      await media.change(width);
      assertElement(document.activeElement, devices);
    }
    assert.equal(locationKey, key);
    assertElement(container.querySelector('#note-text'), draft);
    assert.equal(mounts, 1);
    assert.equal(draft.value, 'Unsaved draft');
    assert.deepEqual([draft.selectionStart, draft.selectionEnd], [2, 6]);
    assert.equal(calls.signOut, 0);
    assert.deepEqual(calls.choices, []);
    assert.deepEqual(calls.families, []);
  } finally {
    await show('/w/one/notes/n1');
    restore();
    media.restore();
  }
});

await test('Settings keeps focus repair through a drawer parent render', async (t) => {
  for (const blurFirst of [true, false])
    await t.test(
      blurFirst ? 'blur before render' : 'blur after render',
      async () => {
        const media = settingsMedia(1440, false);
        const restore = responsiveFocusBoxes();
        try {
          await show('/w/one/notes/n1?settings=', true);
          const draft =
            container.querySelector<HTMLTextAreaElement>('#note-text');
          const title = dialog()?.querySelector<HTMLElement>(
            '.ui-settings-header-title',
          );
          assert.ok(draft);
          assert.ok(title);
          draft.setSelectionRange(2, 6);
          const key = locationKey;
          assertElement(document.activeElement, title);
          await media.change(
            390,
            false,
            blurFirst ? () => title.blur() : undefined,
          );
          if (!blurFirst) title.blur();
          const listTitle = dialog()?.querySelector<HTMLElement>(
            '.ui-settings-root-heading [tabindex="-1"]',
          );
          assert.ok(listTitle);
          assertElement(document.activeElement, listTitle);
          await media.change(1440, false, () => listTitle.blur());
          assertElement(document.activeElement, title);
          assert.equal(locationKey, key);
          assertElement(container.querySelector('#note-text'), draft);
          assert.equal(mounts, 1);
          assert.equal(draft.value, 'Unsaved draft');
          assert.deepEqual([draft.selectionStart, draft.selectionEnd], [2, 6]);
          await click(button('Close Settings'));
          assertElement(dialog(), null);
          assert.equal(address, '/w/one/notes/n1');
        } finally {
          await show('/w/one/notes/n1');
          restore();
          media.restore();
        }
      },
    );
});

await test('equal account refresh preserves Settings crossing repair and its draft', async (t) => {
  for (const blurFirst of [true, false])
    await t.test(
      blurFirst ? 'blur before refresh' : 'blur after refresh',
      async () => {
        const media = settingsMedia(1440, false);
        const restoreBoxes = responsiveFocusBoxes();
        let restoreAccount = () => {};
        try {
          await show('/w/one/notes/n1?settings=', true);
          const title = dialog()?.querySelector<HTMLElement>(
            '.ui-settings-header-title',
          );
          const draft =
            container.querySelector<HTMLTextAreaElement>('#note-text');
          assert.ok(title);
          assert.ok(draft);
          draft.setSelectionRange(2, 6);
          const key = locationKey;
          const previousAccount = readSession().account;
          assertElement(document.activeElement, title);
          await media.change(390, false, () => {
            if (blurFirst) title.blur();
            restoreAccount = replaceSessionAccount({});
          });
          assert.notEqual(readSession().account, previousAccount);
          assert.deepEqual(readSession().account, previousAccount);
          if (!blurFirst) title.blur();
          const listTitle = dialog()?.querySelector<HTMLElement>(
            '.ui-settings-root-heading [tabindex="-1"]',
          );
          assert.ok(listTitle);
          assertElement(document.activeElement, listTitle);
          await media.change(1440, false, () => listTitle.blur());
          assertElement(document.activeElement, title);
          assert.equal(locationKey, key);
          assert.equal(address, '/w/one/notes/n1?settings=');
          assertElement(container.querySelector('#note-text'), draft);
          assert.equal(mounts, 1);
          assert.equal(draft.value, 'Unsaved draft');
          assert.deepEqual([draft.selectionStart, draft.selectionEnd], [2, 6]);
        } finally {
          restoreAccount();
          await show('/w/one/notes/n1');
          restoreBoxes();
          media.restore();
        }
      },
    );
});

await test('new account and each Settings capability invalidate pending crossing focus', async (t) => {
  const cases = [
    {
      name: 'different account',
      before: {},
      after: { accountId: 'account-2' },
    },
    { name: 'portal enabled', before: {}, after: { accountPortal: true } },
    {
      name: 'portal disabled',
      before: { accountPortal: true },
      after: { accountPortal: false },
    },
    {
      name: 'connected apps enabled',
      before: {},
      after: { mcpAuthorization: true },
    },
    {
      name: 'connected apps disabled',
      before: { mcpAuthorization: true },
      after: { mcpAuthorization: false },
    },
    {
      name: 'administrator enabled',
      before: {},
      after: { installationRole: 'administrator' },
    },
    {
      name: 'administrator disabled',
      before: { installationRole: 'administrator' },
      after: { installationRole: 'member' },
    },
  ];
  for (const item of cases)
    await t.test(item.name, async () => {
      const media = settingsMedia(1440, false);
      const restoreBoxes = responsiveFocusBoxes();
      const restoreInitial = replaceSessionAccount(item.before);
      let restoreAccount = () => {};
      try {
        await show('/w/one/notes/n1?settings=', true);
        const title = dialog()?.querySelector<HTMLElement>(
          '.ui-settings-header-title',
        );
        const draft =
          container.querySelector<HTMLTextAreaElement>('#note-text');
        assert.ok(title);
        assert.ok(draft);
        draft.setSelectionRange(2, 6);
        const key = locationKey;
        assertElement(document.activeElement, title);
        await media.change(390, false, () => {
          title.blur();
          restoreAccount = replaceSessionAccount(item.after);
        });
        assertElement(document.activeElement, document.body);
        assert.equal(locationKey, key);
        assert.equal(address, '/w/one/notes/n1?settings=');
        assertElement(container.querySelector('#note-text'), draft);
        assert.equal(mounts, 1);
        assert.equal(draft.value, 'Unsaved draft');
        assert.deepEqual([draft.selectionStart, draft.selectionEnd], [2, 6]);
      } finally {
        restoreAccount();
        restoreInitial();
        await show('/w/one/notes/n1');
        restoreBoxes();
        media.restore();
      }
    });
});

await test('an administrator downgrade removes the current page without old focus repair', async () => {
  const media = settingsMedia(1440, false);
  const restoreBoxes = responsiveFocusBoxes();
  const restoreInitial = replaceSessionAccount({
    installationRole: 'administrator',
  });
  let restoreAccount = () => {};
  try {
    await show('/w/one/notes/n1?settings=mail', true);
    const title = dialog()?.querySelector<HTMLElement>(
      '.ui-settings-header-title',
    );
    const draft = container.querySelector<HTMLTextAreaElement>('#note-text');
    assert.ok(title);
    assert.ok(draft);
    assert.equal(title.textContent, 'Mail');
    await media.change(390, false, () => {
      title.blur();
      restoreAccount = replaceSessionAccount({ installationRole: 'member' });
    });
    assert.equal(address, '/w/one/notes/n1?settings=appearance');
    assert.deepEqual(currentSettingsRows(), ['appearance']);
    assertElement(dialog()?.querySelector('[data-settings-page="mail"]'), null);
    const current = dialog()?.querySelector<HTMLElement>(
      '.ui-settings-header-title',
    );
    assert.ok(current);
    assert.equal(current.textContent, 'Appearance and editor');
    assertElement(document.activeElement, current);
    assertElement(container.querySelector('#note-text'), draft);
    assert.equal(mounts, 1);
  } finally {
    restoreAccount();
    restoreInitial();
    await show('/w/one/notes/n1');
    restoreBoxes();
    media.restore();
  }
});

await test('null account and sign-out unmount old Settings through RequireSession', async (t) => {
  for (const status of ['signed-in', 'signed-out'] as const)
    await t.test(
      status === 'signed-in' ? 'null account' : 'signed out',
      async () => {
        const media = settingsMedia(1440, false);
        const restoreBoxes = responsiveFocusBoxes();
        let restoreAccount = () => {};
        try {
          await show('/w/one/notes/n1?settings=', true);
          const title = dialog()?.querySelector<HTMLElement>(
            '.ui-settings-header-title',
          );
          const draft = container.querySelector('#note-text');
          assert.ok(title);
          assert.ok(draft);
          await media.change(390, false, () => {
            title.blur();
            restoreAccount = replaceSessionAccount(null, status);
          });
          await settle();
          const redirected = new URL(address, 'http://localhost');
          assert.equal(redirected.pathname, '/login');
          assert.equal(
            redirected.searchParams.get('next'),
            '/w/one/notes/n1?settings=',
          );
          assertElement(dialog(), null);
          assert.equal(title.isConnected, false);
          assert.equal(draft.isConnected, false);
          assert.equal(media.subscriptions, 0);
          await media.change(1440);
          assertElement(dialog(), null);
          assertElement(container.querySelector('#note-text'), null);
        } finally {
          restoreAccount();
          await show('/w/one/notes/n1');
          restoreBoxes();
          media.restore();
        }
      },
    );
});

await test('an active Settings action keeps its own field across a width change', async () => {
  const media = settingsMedia(1440, false);
  const restoreBoxes = responsiveFocusBoxes();
  try {
    await show('/w/one/notes/n1?settings=daily-notes', true);
    const draft = container.querySelector<HTMLTextAreaElement>('#note-text');
    assert.ok(draft);
    const key = locationKey;
    await click(button('Name format'));
    const field = container.querySelector<HTMLInputElement>('#daily-format');
    assert.ok(field);
    field.focus();
    field.setSelectionRange(1, 3);
    for (const width of [390, 1024, 320, 1440]) {
      await media.change(width);
      assertElement(document.activeElement, field);
      assert.deepEqual([field.selectionStart, field.selectionEnd], [1, 3]);
      assert.equal(locationKey, key);
      assertElement(container.querySelector('#note-text'), draft);
      assert.equal(mounts, 1);
    }
    await escape();
    assertElement(container.querySelector('#daily-format'), null);
    assertElement(document.activeElement, button('Name format'));
  } finally {
    await show('/w/one/notes/n1');
    restoreBoxes();
    media.restore();
  }
});

await test('responsive Settings rejects stale focus and restores instance listeners', async (t) => {
  for (const intent of [
    'visible-blur',
    'outside-blur',
    'nested-blur',
    'pointer',
    'window-blur',
    'close',
    'scope',
  ] as const)
    await t.test(intent, async () => {
      const media = settingsMedia(1440, false);
      const restore = responsiveFocusBoxes();
      let probe: HTMLElement | undefined;
      try {
        await show('/w/one/notes/n1?settings=', true);
        const title = dialog()?.querySelector<HTMLElement>(
          '.ui-settings-header-title',
        );
        assert.ok(title);
        if (intent === 'visible-blur') title.blur();
        if (intent === 'outside-blur' || intent === 'nested-blur') {
          // Explicit controlled probe after inert setup, not a native modal escape.
          probe = document.createElement('button');
          if (intent === 'nested-blur') {
            const owner = document.createElement('div');
            owner.setAttribute('data-notes-dialog-root', '');
            dialog()?.append(owner);
            owner.append(probe);
          } else document.body.append(probe);
        }
        await media.change(390, false, () => {
          title.blur();
          if (probe) {
            probe.focus();
            probe.blur();
          }
          if (intent === 'pointer')
            document.body.dispatchEvent(
              new window.MouseEvent('pointerdown', { bubbles: true }),
            );
          if (intent === 'window-blur')
            window.dispatchEvent(new window.Event('blur'));
          if (intent === 'close') button('Close Settings').click();
          if (intent === 'scope') go('/w/one/notes/n1?settings=devices');
        });
        if (intent === 'close') assertElement(dialog(), null);
        else if (intent === 'scope')
          assert.equal(address, '/w/one/notes/n1?settings=devices');
        else assertElement(document.activeElement, document.body);
        await show('/w/one/notes/n1');
        // No stale handler may refocus a detached title after unmount.
        const outside = document.createElement('button');
        document.body.append(outside);
        outside.focus();
        await media.change(1440);
        assertElement(document.activeElement, outside);
        outside.remove();
      } finally {
        if (probe?.parentElement?.matches('[data-notes-dialog-root]'))
          probe.parentElement.remove();
        else probe?.remove();
        await show('/w/one/notes/n1');
        restore();
        media.restore();
      }
    });
});

await test('responsive Settings removes the same document and window handlers in Strict Mode', async () => {
  const media = settingsMedia(1440, false);
  const restoreBoxes = responsiveFocusBoxes();
  const restore: (() => void)[] = [];
  const live = new Map<EventListenerOrEventListenerObject, number>();
  let added = 0;
  let removed = 0;
  for (const [target, names] of [
    [document, ['focusin', 'pointerdown']],
    [window, ['blur']],
  ] as const) {
    const addDescriptor = Object.getOwnPropertyDescriptor(
      target,
      'addEventListener',
    );
    const removeDescriptor = Object.getOwnPropertyDescriptor(
      target,
      'removeEventListener',
    );
    const add = target.addEventListener.bind(target);
    const remove = target.removeEventListener.bind(target);
    Object.defineProperty(target, 'addEventListener', {
      configurable: true,
      value: (
        name: string,
        listener: EventListenerOrEventListenerObject,
        options?: boolean | AddEventListenerOptions,
      ): void => {
        if (names.some((type) => type === name)) {
          live.set(listener, (live.get(listener) ?? 0) + 1);
          added++;
        }
        add(name, listener, options);
      },
    });
    Object.defineProperty(target, 'removeEventListener', {
      configurable: true,
      value: (
        name: string,
        listener: EventListenerOrEventListenerObject,
        options?: boolean | EventListenerOptions,
      ): void => {
        if (names.some((type) => type === name)) {
          const count = live.get(listener);
          assert.ok(count);
          if (count === 1) live.delete(listener);
          else live.set(listener, count - 1);
          removed++;
        }
        remove(name, listener, options);
      },
    });
    restore.push(() => {
      if (addDescriptor)
        Object.defineProperty(target, 'addEventListener', addDescriptor);
      else Reflect.deleteProperty(target, 'addEventListener');
      if (removeDescriptor)
        Object.defineProperty(target, 'removeEventListener', removeDescriptor);
      else Reflect.deleteProperty(target, 'removeEventListener');
    });
  }
  try {
    for (let round = 0; round < 2; round++) {
      await show('/w/one/notes/n1?settings=', true);
      // pointerdown and window blur intentionally share one invalidator.
      assert.equal(live.size, 2);
      const count = added;
      sectionButton('devices').focus();
      await media.change(390);
      await media.change(1440);
      assert.equal(added, count, 'Width changes do not reinstall listeners');
      await escape();
      assert.equal(live.size, 0);
      assert.equal(added, removed);
    }
  } finally {
    await show('/w/one/notes/n1');
    for (const undo of restore) undo();
    restoreBoxes();
    media.restore();
  }
});

await test('a failed DOM identity check has a bounded diagnostic', () => {
  const oldButton = document.createElement('button');
  const restoredButton = document.createElement('button');
  container.append(oldButton);
  oldButton.replaceWith(restoredButton);
  try {
    assert.throws(
      () => assertElement(restoredButton, oldButton),
      (error: unknown) => {
        assert.ok(error instanceof assert.AssertionError);
        assert.equal(error.actual, false);
        assert.equal(error.expected, true);
        assert.ok(error.message.length < 200);
        return true;
      },
    );
  } finally {
    restoredButton.remove();
  }
});

await test('Settings opens over the note, and Escape closes it with the note and focus kept', async () => {
  await show('/w/one/notes/n1');
  const field = container.querySelector<HTMLTextAreaElement>('#note-text');
  assert.ok(field);
  const opener = container.querySelector<HTMLElement>('#open-settings');
  assert.ok(opener);
  opener.focus();
  await click(opener);
  assert.equal(address, '/w/one/notes/n1?settings=');
  const modal = dialog();
  assert.ok(modal, 'The modal opens');
  assert.equal(modal.getAttribute('aria-modal'), 'true');
  // The note under the modal stays mounted with its unsaved text.
  assert.ok(container.querySelector('#note-text'));
  assert.equal(field.value, 'Unsaved draft');
  assert.ok(field.closest('[inert]'));
  assert.equal(modal.closest('[inert]'), null);
  // Choosing a section replaces the entry, so Back still closes Settings.
  await click(sectionButton('devices'));
  assert.equal(address, '/w/one/notes/n1?settings=devices');
  await escape();
  assertElement(dialog(), null);
  assert.equal(address, '/w/one/notes/n1');
  assert.equal(mounts, 1, 'The note never mounted again');
  assertElement(container.querySelector('#note-text'), field);
  assert.equal(field.value, 'Unsaved draft');
  assert.equal(field.closest('[inert]'), null);
  assertElement(document.activeElement, opener);
});

await test('a Settings deep link focuses its section title, not the first navigation row', async () => {
  await show('/w/one/notes/n1?settings=daily-notes');
  const title = dialog()?.querySelector('h2[tabindex="-1"]');
  assert.ok(title);
  assert.equal(title.textContent, 'Daily notes');
  assertElement(document.activeElement, title);
});

await test('Close and the scrim remove the parameter of a deep link', async () => {
  await show('/w/one/notes/n1?settings=account');
  assert.ok(dialog(), address);
  await click(button('Close Settings', dialog() ?? container));
  assertElement(dialog(), null);
  assert.equal(address, '/w/one/notes/n1');
  await show('/w/one?settings=offline');
  const scrim = container.querySelector<HTMLElement>(
    '[data-notes-dialog-root]',
  );
  assert.ok(scrim);
  await act(async () =>
    scrim.dispatchEvent(new window.MouseEvent('mousedown', { bubbles: true })),
  );
  await settle();
  assertElement(dialog(), null);
  assert.equal(address, '/w/one');
});

await test('the sidebar has the three groups, the workspace name and no Sign out', async () => {
  await show('/w/one/notes/n1?settings=account');
  const modal = dialog();
  assert.ok(modal);
  const nav = modal.querySelector('nav[aria-label="Settings sections"]');
  assert.ok(nav);
  const groups = [...nav.querySelectorAll('section')].map((group) =>
    group.getAttribute('aria-label'),
  );
  assert.deepEqual(groups, ['Security', 'Preferences', 'Workspace Personal']);
  const rows = [...nav.querySelectorAll('[data-settings-page]')].map(
    (row) => row.textContent,
  );
  assert.deepEqual(rows, [
    'Devices',
    'API keys',
    'General',
    'Appearance and editor',
    'Tasks',
    'Notifications',
    'Offline',
    'Members',
    'Daily notes',
    'Templates',
    'Export and import',
  ]);
  assert.doesNotMatch(nav.textContent ?? '', /Sign out|Spelling/);
  // The account card names who is signed in.
  assert.match(modal.textContent ?? '', /Mira Patel/);
  assert.match(modal.textContent ?? '', /mira@example\.com/);
  // Account: profile rows, usage, and Delete account in the Danger zone.
  const danger = modal.querySelector('#remove-account-heading');
  assert.equal(danger?.textContent, 'Danger zone');
  assert.ok(
    danger?.closest('section')?.textContent?.includes('Delete account'),
  );
  assert.match(modal.textContent ?? '', /12 MB of 5 GB used/);
  assert.equal(
    modal
      .querySelector('[aria-label^="Profile,"]')
      ?.getAttribute('aria-current'),
    'page',
  );
});

await test('Usage analytics shows only when the installation sends events, and the switch stores the choice', async () => {
  await show('/w/one/notes/n1?settings=account');
  assert.equal(dialog()?.querySelector('#usage-analytics-heading'), null);

  setInstallationAnalytics(true);
  const restore = replaceSessionAccount({});
  preferenceWrites.length = 0;
  try {
    await show('/w/one/notes/n1?settings=account');
    const modal = dialog();
    assert.ok(modal);
    const section = modal
      .querySelector('#usage-analytics-heading')
      ?.closest('section');
    assert.ok(section);
    assert.match(section.textContent ?? '', /Do Not Track/);
    assert.match(section.textContent ?? '', /Global Privacy Control/);
    const usage = section.querySelector<HTMLElement>('[role="switch"]');
    assert.ok(usage);
    assert.equal(usage.getAttribute('aria-label'), 'Send usage analytics');
    assert.equal(usage.getAttribute('aria-checked'), 'true');
    // The danger zone stays last on the page.
    const headings = [...modal.querySelectorAll('[id$="-heading"]')].map(
      (heading) => heading.id,
    );
    assert.ok(
      headings.indexOf('usage-analytics-heading') <
        headings.indexOf('remove-account-heading'),
    );

    await click(usage);
    assert.deepEqual(preferenceWrites, [{ usageAnalytics: false }]);
    assert.equal(usage.getAttribute('aria-checked'), 'false');

    refusePreferenceWrites(true);
    await click(usage);
    assert.deepEqual(preferenceWrites.at(-1), { usageAnalytics: true });
    assert.equal(usage.getAttribute('aria-checked'), 'false');
    assert.match(
      section.textContent ?? '',
      /Usage analytics did not change\. Try again\./,
    );
  } finally {
    refusePreferenceWrites(false);
    setInstallationAnalytics(false);
    restore();
  }
});

await test('Delete account stays in Settings and Escape returns to Account', async () => {
  await show('/w/one/notes/n1?settings=account');
  const modal = dialog();
  assert.ok(modal);
  const danger = modal
    .querySelector('#remove-account-heading')
    ?.closest('section');
  assert.ok(danger);
  const opener = button('Delete account', danger);
  opener.focus();
  await click(opener);
  assert.equal(document.querySelectorAll('[role="dialog"]').length, 2);
  assert.ok(document.querySelector('#remove-own-password'));
  assert.ok(modal.closest('[inert]'));
  await escape();
  assertElement(document.querySelector('#remove-own-password'), null);
  assert.equal(document.querySelectorAll('[role="dialog"]').length, 1);
  assert.equal(modal.closest('[inert]'), null);
  assertElement(document.activeElement, opener);
  assert.equal(address, '/w/one/notes/n1?settings=account');
});

await test('old page values and unknown values open their section', async () => {
  await show('/w/one/notes/n1?settings=profile');
  assert.equal(address, '/w/one/notes/n1?settings=account');
  await show('/w/one/notes/n1?settings=spelling');
  assert.equal(address, '/w/one/notes/n1?settings=appearance');
  await show('/w/one/notes/n1?settings=unknown');
  assert.equal(address, '/w/one/notes/n1?settings=appearance');
  // Billing needs an account portal, so it opens the first section.
  await show('/w/one/notes/n1?settings=billing');
  assert.equal(address, '/w/one/notes/n1?settings=appearance');
});

await test('old Settings routes open the modal over the last page of the tab', async () => {
  sessionStorage.clear();
  await show('/w/one/settings/templates');
  assert.equal(address, '/w/one?settings=templates');
  assert.ok(dialog());
  await show('/w/one/notes/n7');
  go('/w/one/settings#templates-heading');
  await settle();
  assert.equal(address, '/w/one/notes/n7?settings=templates');
  assert.ok(dialog());
  go('/w/one/settings/sign-out');
  await settle();
  assert.equal(address, '/w/one/notes/n7?settings=devices');
  assert.match(
    dialog()?.textContent ?? '',
    /To sign out of this device, use the account menu\./,
  );
  go('/w/one/settings');
  await settle();
  assert.equal(address, '/w/one/notes/n7?settings=');
});

await test('on a phone the sheet shows the list, then the section with Back', async () => {
  await show('/w/one/notes/n1');
  await click(button('Settings'));
  const modal = dialog();
  assert.ok(modal);
  const nav = modal.querySelector('nav');
  const list = nav?.closest('.ui-settings-navigation');
  const detail = modal.querySelector('section[aria-labelledby]');
  assert.ok(list && detail);
  // The list level: the list shows and the section waits.
  assert.ok(list.className.split(' ').includes('flex'));
  assert.ok(detail.className.split(' ').includes('hidden'));
  const row = sectionButton('templates');
  await click(row);
  assert.equal(address, '/w/one/notes/n1?settings=templates');
  assert.ok(list.className.split(' ').includes('hidden'));
  assert.ok(detail.className.split(' ').includes('flex'));
  assert.match(
    detail.textContent ?? '',
    /Personal workspace, on every device\./,
  );
  await click(button('Back to Settings', detail));
  assert.equal(address, '/w/one/notes/n1?settings=');
  assertElement(document.activeElement, sectionButton('templates'));
  // Close from the list returns to the note.
  await click(button('Close Settings', list));
  assertElement(dialog(), null);
  assert.equal(address, '/w/one/notes/n1');
});

await test('Appearance and editor: preview cards apply at once, and spelling is under Editor', async () => {
  calls.choices.length = 0;
  calls.families.length = 0;
  await show('/w/one/notes/n1?settings=appearance');
  const modal = dialog();
  assert.ok(modal);
  const modes = [
    ...modal.querySelectorAll<HTMLInputElement>('input[name="theme-choice"]'),
  ];
  assert.deepEqual(
    modes.map((mode) => mode.value),
    ['system', 'light', 'dark'],
  );
  assert.equal(modes[0]?.checked, true);
  for (const mode of modes) {
    const tile = mode.closest('label');
    assert.ok(tile);
    const label = tile.querySelector('[data-mode-label]');
    assert.ok(label);
    assert.equal(label.classList.contains('truncate'), false);
    assert.equal(
      label.parentElement?.querySelectorAll('[data-mode-check]').length,
      mode.checked ? 1 : 0,
    );
    assert.equal(
      tile.querySelectorAll('[data-mode-check]').length,
      mode.checked ? 1 : 0,
    );
  }
  await act(async () => modes[2]?.click());
  assert.deepEqual(calls.choices, ['dark']);
  const families = [
    ...modal.querySelectorAll<HTMLInputElement>('input[name="theme-family"]'),
  ];
  assert.ok(families.length >= 11);
  // Each card holds a preview painted from the tokens of the theme.
  const card = families[0]?.closest('label');
  assert.ok(card?.querySelector('[aria-hidden="true"][style]'));
  const dracula = families.find((family) => family.value === 'dracula');
  assert.match(dracula?.closest('label')?.textContent ?? '', /dark only/);
  await act(async () => dracula?.click());
  assert.deepEqual(calls.families, ['dracula']);
  assert.ok(button('Import theme file', modal));
  const editor = [...modal.querySelectorAll('h3')].find(
    (heading) => heading.textContent === 'Editor',
  );
  assert.ok(editor);
  const spelling = editor.closest('section')?.querySelector('[role="switch"]');
  assert.equal(spelling?.getAttribute('aria-label'), 'Check spelling');
  assert.equal(spelling?.getAttribute('aria-checked'), 'true');
});

await test('Manage templates opens Settings at Templates over the same page', async () => {
  await show('/w/one/notes/n1');
  await click(button('Manage templates'));
  assert.equal(address, '/w/one/notes/n1?settings=templates');
  const modal = dialog();
  assert.ok(modal);
  assert.equal(
    modal.querySelector('section[aria-labelledby] h2')?.textContent,
    'Templates',
  );
  assert.equal(mounts, 1);
});

/** A frame with the Sign out of the account menu. */
function SignOutFrame(): ReactNode {
  const signOut = useSignOut('one');
  return createElement(
    'div',
    null,
    createElement(
      'button',
      { type: 'button', id: 'sign-out', onClick: signOut.start },
      'Sign out',
    ),
    signOut.dialog,
  );
}

async function showSignOut(): Promise<void> {
  renders += 1;
  await act(async () =>
    root.render(createElement(SignOutFrame, { key: String(renders) })),
  );
}

await test('Sign out in the account menu keeps the waiting saves check', async () => {
  calls.signOut = 0;
  setWaiting([]);
  await showSignOut();
  await click(button('Sign out'));
  assert.equal(calls.signOut, 1, 'No waiting saves: sign out at once');
  assertElement(dialog(), null);

  setWaiting([{ id: 'save-1' }]);
  await click(button('Sign out'));
  assert.equal(calls.signOut, 1);
  const modal = dialog();
  assert.ok(modal);
  assert.match(modal.textContent ?? '', /Sign out\?/);
  assert.match(
    modal.textContent ?? '',
    /Some saves have not reached the server yet\. Keep them on this device for the next sign-in, or remove them now\./,
  );
  assert.ok(button('Remove and sign out', modal));
  await click(button('Sign out and keep them', modal));
  assert.equal(calls.signOut, 2);
  assertElement(dialog(), null);

  setWaiting(new Error('The store did not answer.'));
  await click(button('Sign out'));
  const unknown = dialog();
  assert.ok(unknown);
  assert.match(unknown.textContent ?? '', /cannot say what is still waiting/);
  assert.throws(() => button('Remove and sign out', unknown));
  await click(button('Cancel', unknown));
  assertElement(dialog(), null);
  assert.equal(calls.signOut, 2);
});

await test('Devices puts the current session first and the group action before a long list', async () => {
  const others = Array.from({ length: 12 }, (_, index) => ({
    sessionId: `session-${String(index)}`,
    current: false,
    userAgent: 'Chrome/100 Linux',
    createdAt: '2026-10-28T00:00:00.000Z',
    lastActiveAt: '2026-10-28T00:00:00.000Z',
    expiresAt: '2027-01-01T00:00:00.000Z',
  }));
  setSessions([
    ...others,
    {
      ...others[0],
      sessionId: 'current',
      current: true,
      userAgent: 'Firefox/100 Linux',
      createdAt: '2026-10-28T00:00:00.000Z',
      lastActiveAt: '2026-10-28T00:00:00.000Z',
      expiresAt: '2027-01-01T00:00:00.000Z',
    },
  ]);
  await show('/w/one/notes/n1?settings=devices');
  const modal = dialog();
  assert.ok(modal);
  const current = modal.querySelector('[aria-label="This device"]');
  assert.ok(current);
  assert.match(current.textContent ?? '', /Firefox on Linux/);
  assert.match(
    current.textContent ?? '',
    /To sign out of this device, use the account menu./,
  );
  assertElement(current.querySelector('button'), null);
  const bulk = button('Sign out every other device');
  assert.equal(
    bulk.parentElement?.querySelector('h3')?.textContent,
    'Other devices',
  );
  const rows = [...modal.querySelectorAll('li')].filter((row) =>
    row.querySelector('button[aria-label="Sign out Chrome on Linux"]'),
  );
  assert.equal(rows.length, 12);
  const first = rows[0];
  assert.ok(first);
  assert.ok(
    (bulk.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING) !==
      0,
  );
  await click(bulk);
  assert.deepEqual(sessionWrites, []);
  let confirmation = document.getElementById('end-devices-title-panel');
  assert.ok(confirmation);
  assert.match(
    confirmation.textContent ?? '',
    /Every other device must sign in again\./,
  );
  await click(button('Cancel', confirmation));
  assert.deepEqual(sessionWrites, []);
  await click(bulk);
  confirmation = document.getElementById('end-devices-title-panel');
  assert.ok(confirmation);
  await click(button('Sign out', confirmation));
  assert.deepEqual(sessionWrites, ['others']);
  assert.match(modal.textContent ?? '', /No other devices./);
  assert.ok(modal.querySelector('[aria-label="This device"]'));
  setSessions();
});

await test('API key create, validation, secret and revoke use one Settings frame', async () => {
  resetApiKeys();
  await show('/w/one/notes/n1?settings=api-keys-apps');
  const modal = dialog();
  assert.ok(modal);
  const create = button('Create API key');
  await click(create);
  assertElement(dialog(), modal);
  assert.equal(document.querySelectorAll('[role="dialog"]').length, 2);
  assert.equal(document.querySelectorAll('[role="dialog"]').length, 2);
  const name = document.querySelector<HTMLInputElement>('#api-key-name');
  assert.ok(name);
  assertElement(document.activeElement, name);
  await act(async () => {
    Object.getOwnPropertyDescriptor(
      window.HTMLInputElement.prototype,
      'value',
    )?.set?.call(name, 'Review client');
    name.dispatchEvent(new window.Event('input', { bubbles: true }));
  });
  refuseApiKeyCreation(true);
  await click(button('Create key'));
  assert.equal(name.value, 'Review client');
  assertElement(dialog(), modal);
  assert.ok(document.querySelector('#api-key-name[aria-invalid="true"]'));
  refuseApiKeyCreation(false);
  await click(button('Create key'));
  const secret = document.querySelector<HTMLInputElement>('#api-key-secret');
  assert.ok(secret);
  assert.equal(
    modal.querySelector('h2[tabindex="-1"]')?.textContent,
    'API keys',
  );
  const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: undefined,
  });
  try {
    await click(button('Copy key'));
    assert.match(
      container.textContent ?? '',
      /The key could not be copied. Select it and copy it./,
    );
    assertElement(document.activeElement, secret);
    assert.equal(secret.selectionStart, 0);
    assert.equal(secret.selectionEnd, secret.value.length);
  } finally {
    if (clipboard === undefined) Reflect.deleteProperty(navigator, 'clipboard');
    else Object.defineProperty(navigator, 'clipboard', clipboard);
  }
  assert.equal(
    document.querySelectorAll('[role="dialog"]').length,
    1,
    [...document.querySelectorAll('[role="dialog"]')]
      .map((item) => item.getAttribute('aria-labelledby'))
      .join(','),
  );
  await click(button('Done'));
  assertElement(document.querySelector('#api-key-secret'), null);
  assertElement(document.activeElement, create);
  await click(button('Revoke Review client'));
  assert.equal(document.querySelectorAll('[role="dialog"]').length, 2);
  await click(button('Revoke key'));
  assertElement(document.querySelector('#api-key-secret'), null);
  assertElement(
    document.querySelector('[aria-label="Revoke Review client"]'),
    null,
  );
  assertElement(dialog(), modal);
  assertElement(document.activeElement, create);
});

await test('desktop Name edits keep their field and actions inside the existing row', async () => {
  await show('/w/one?settings=account');
  const edit = button('Edit name');
  await click(edit);
  const form = container.querySelector('form[aria-label="Edit name"]');
  assert.ok(form);
  assert.ok(form.querySelector('#profile-name'));
  // An inline value edit has no dialog inset and closes itself on Escape.
  assert.ok(form.closest('.ui-settings-row'));
  assert.equal(form.getAttribute('data-ui-gap'), '3');
  assert.equal(form.getAttribute('data-dialog-escape'), 'local');
  assert.ok(!form.classList.contains('gap-4'));
  assertElement(
    form.querySelector('.ui-scroll-region,.ui-dialog-footer'),
    null,
  );
  assert.deepEqual(
    [...form.querySelectorAll('button')].map((item) =>
      item.textContent?.trim(),
    ),
    ['Cancel', 'Save'],
  );
  assert.equal(document.querySelectorAll('[role="dialog"]').length, 1);
  await click(button('Cancel', form));
  assertElement(container.querySelector('#profile-name'), null);
  assertElement(document.activeElement, button('Edit name'));
});

await test('Settings folder choices and name format do not open another modal', async () => {
  await show('/w/one/notes/n1?settings=templates');
  const modal = dialog();
  await click(button('Templates folder'));
  assertElement(dialog(), modal);
  assert.equal(container.querySelectorAll('[role="dialog"]').length, 1);
  assert.ok(container.querySelector('[role="tree"]'));
  assertElement(container.querySelector('#template-folder'), null);
  assert.equal(
    modal?.querySelector('section[aria-labelledby] h2')?.textContent,
    'Save in',
  );
  assert.ok(
    button('Back to section')
      .closest('.ui-settings-heading')
      ?.querySelector('h2'),
  );
  const back = button('Back to section');
  back.focus();
  await escape();
  assertElement(container.querySelector('[role="tree"]'), null);
  assert.equal(container.querySelectorAll('[role="dialog"]').length, 1);
  assert.equal(
    modal?.querySelector('section[aria-labelledby] h2')?.textContent,
    'Templates',
  );
  await act(async () => go('/w/one/notes/n1?settings=daily-notes'));
  await settle();
  const format = button('Name format');
  assert.ok(format);
  await click(format);
  assert.equal(container.querySelectorAll('[role="dialog"]').length, 1);
  assert.ok(container.querySelector('#daily-format'));
  await escape();
  assertElement(container.querySelector('#daily-format'), null);
  assert.equal(container.querySelectorAll('[role="dialog"]').length, 1);
});

await test('phone Settings uses navigation and action rows with one edit level', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(window, 'matchMedia');
  const original = window.matchMedia.bind(window);
  window.matchMedia = (query) => {
    const result = original(query);
    Object.defineProperty(result, 'matches', {
      value:
        query.includes('pointer: coarse') ||
        query.includes('max-width: 1023px'),
    });
    return result;
  };
  try {
    await show('/w/one/notes/n1?settings=account');
    assertElement(container.querySelector('#profile-heading'), null);
    assert.ok(
      [...container.querySelectorAll('h3')].some(
        (heading) => heading.textContent === 'Usage',
      ),
    );
    assert.ok(
      [...container.querySelectorAll('h3')].some(
        (heading) => heading.textContent === 'Danger zone',
      ),
    );
    assert.equal(
      [...container.querySelectorAll('button')].some(
        (b) => b.getAttribute('aria-label') === 'Edit name',
      ),
      false,
    );
    const name = button('Name');
    await click(name);
    assert.ok(container.querySelector('#profile-name'));
    assert.equal(button('Save').hasAttribute('disabled'), true);
    const editScope = container.querySelector('.ui-settings-scope');
    assert.ok(editScope === null || editScope.textContent !== 'Account');
    assert.equal(container.querySelectorAll('[role="dialog"]').length, 1);
    await escape();
    assertElement(container.querySelector('#profile-name'), null);
    await settle();
    assert.equal(document.activeElement?.getAttribute('aria-label'), 'Name');
    const remove = button('Delete account…');
    assert.ok(remove);
    await click(remove);
    assert.ok(container.querySelector('#remove-own-password'));
    await escape();
    assertElement(container.querySelector('#remove-own-password'), null);
  } finally {
    restoreMatchMedia(descriptor);
    await show('/w/one/notes/n1?settings=account');
  }
});

await test('administration deep links and the old route respect the signed-in role', async () => {
  await show('/w/one/accounts');
  assert.equal(address, '/w/one?settings=');
  assertElement(
    container.querySelector('[data-settings-page="accounts"]'),
    null,
  );
  setAdministrator(true);
  try {
    await show('/w/one/accounts');
    assert.equal(address, '/w/one?settings=accounts');
    assert.deepEqual(
      [...container.querySelectorAll('nav [data-settings-page]')]
        .slice(-4)
        .map((e) => e.getAttribute('data-settings-page')),
      ['accounts', 'mail', 'legal', 'reports'],
    );
    assert.doesNotMatch(container.textContent ?? '', /Manage accounts/);
    assert.ok(button('Invite a person'));
    for (const line of container.querySelectorAll('.ui-meta-facts')) {
      const facts = [...line.querySelectorAll('span')];
      assert.ok(
        facts.every((fact) => !fact.textContent?.trim().startsWith('·')),
      );
      assert.ok(
        facts
          .slice(0, -1)
          .every((fact) => fact.textContent?.trim().endsWith('·')),
      );
    }
    assert.match(container.textContent ?? '', /Let anybody sign up/);
  } finally {
    setAdministrator(false);
  }
});

await test('Mail is a section form whose Save stays disabled until a value changes', async () => {
  setAdministrator(true);
  try {
    await show('/w/one?settings=mail');
    assert.deepEqual(
      [...container.querySelectorAll('.ui-settings-column h3')].map(
        (e) => e.textContent,
      ),
      ['Connection', 'Sign-in', 'Sending'],
    );
    const pair = container.querySelector('[data-field-pair]');
    assert.ok(pair?.querySelector('#mail-host'));
    assert.ok(pair?.querySelector('[data-short-field].w-28 #mail-port'));
    assert.equal(container.querySelector('#mail-host-hint'), null);
    const username = container.querySelector('#mail-username');
    const password = container.querySelector('#mail-password');
    assert.ok(username && password);
    assert.ok(
      !username.closest('[data-field-pair]') &&
        !password.closest('[data-field-pair]'),
    );

    assert.ok(container.querySelector('#mail-host'));
    assert.equal(
      [...container.querySelectorAll('button')].some(
        (item) => item.textContent === 'Mail server',
      ),
      false,
    );
    const form = container.querySelector('#mail-host')?.closest('form');
    assert.ok(form);
    assert.equal(form.hasAttribute('fill'), false);
    const save = button('Save');
    assert.equal(save.hasAttribute('disabled'), true);
    await act(async () => {
      const field = container.querySelector<HTMLInputElement>('#mail-host');
      assert.ok(field);
      Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype,
        'value',
      )?.set?.call(field, 'smtp.changed.example');
      field.dispatchEvent(new window.Event('input', { bubbles: true }));
    });
    assert.equal(button('Save').hasAttribute('disabled'), false);
    await click(button('Save'));
    const sender = container.querySelector<HTMLInputElement>('#mail-sender');
    assert.ok(sender?.required);
    assert.equal(sender.getAttribute('aria-invalid'), 'true');
    assert.match(container.textContent ?? '', /Enter the sender address\./);
    await click(button('Cancel'));
    assert.equal(button('Save').hasAttribute('disabled'), true);
  } finally {
    setAdministrator(false);
  }
});

await test('phone Mail has one pinned Save and the Close control is in its trailing header slot', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(window, 'matchMedia');
  const original = window.matchMedia.bind(window);
  window.matchMedia = (query) => {
    const result = original(query);
    Object.defineProperty(result, 'matches', {
      value:
        query.includes('pointer: coarse') ||
        query.includes('max-width: 1023px'),
    });
    return result;
  };
  setAdministrator(true);
  try {
    for (const page of ['mail', 'offline', 'daily-notes', 'account']) {
      await show(`/w/one?settings=${page}`);
      const column = container.querySelector('.ui-settings-column');
      assert.ok(column);
      const close = button('Close Settings', column);
      assert.equal(
        close.closest('[data-header-slot]')?.getAttribute('data-header-slot'),
        'trailing',
      );
      const back = button('Back to Settings', column);
      assert.equal(
        back.closest('[data-header-slot]')?.getAttribute('data-header-slot'),
        'leading',
      );
      if (page === 'mail') {
        const footer = column.querySelector('.ui-dialog-footer');
        assert.ok(footer);
        assert.deepEqual(
          [...footer.querySelectorAll('button')].map((item) =>
            item.textContent?.trim(),
          ),
          ['Save'],
        );
        assert.equal(footer.querySelector('button')?.type, 'submit');
      }
    }
  } finally {
    restoreMatchMedia(descriptor);
    setAdministrator(false);
  }
});

await test('phone admin draft forms keep one frame and return focus without a save', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(window, 'matchMedia');
  const original = window.matchMedia.bind(window);
  window.matchMedia = (query) => {
    const result = original(query);
    Object.defineProperty(result, 'matches', {
      value:
        query.includes('pointer: coarse') ||
        query.includes('max-width: 1023px'),
    });
    return result;
  };
  setAdministrator(true);
  try {
    for (const [page, opener, field] of [
      ['legal', 'Terms', '#legal-kind'],
      ['accounts', 'Invite a person', '#invite-email'],
    ] as const) {
      await show(`/w/one?settings=${page}`);
      const start = button(opener);
      start.focus();
      await click(start);
      assert.ok(container.querySelector(field), field);
      assert.equal(container.querySelectorAll('[role="dialog"]').length, 1);
      assert.equal(document.activeElement?.tagName, 'H2');
      assert.equal(document.activeElement?.getAttribute('tabindex'), '-1');
      await escape();
      assertElement(container.querySelector(field), null);
      assert.equal(
        document.activeElement === start,
        true,
        'Focus returns to the opener',
      );
    }
    await show('/w/one?settings=accounts');
    assert.ok(
      [...container.querySelectorAll('h3')].some(
        (heading) => heading.textContent?.trim() === 'Users',
      ),
    );
    const row = button('Account: Sam Lee');
    row.focus();
    await click(row);
    assert.match(
      container.querySelector('.ui-settings-action')?.textContent ?? '',
      /sam@example.com/,
    );
    assert.equal(button('Role').querySelector('[data-setting-help]'), null);
    for (const [opener, field] of [
      ['Role', '#account-role'],
      ['Limits and access', '#controls-standing'],
    ] as const) {
      await click(button(opener));
      assert.ok(container.querySelector(field));
      assert.equal(document.activeElement?.tagName, 'H2');
      assert.equal(document.activeElement?.getAttribute('tabindex'), '-1');
      if (opener === 'Limits and access') {
        const switches = container.querySelectorAll(
          '.ui-settings-action [role="switch"]',
        );
        assert.equal(switches.length, 2);
        assert.equal(switches[0]?.getAttribute('aria-label'), 'Teams');
        assert.equal(
          container.querySelectorAll('.ui-settings-action input[type=checkbox]')
            .length,
          0,
        );
      }
      await escape();
      assertElement(container.querySelector(field), null);
      assert.ok(button(opener));
    }
    await escape();
    setLastAdministrator(true);
    await show('/w/one?settings=accounts');
    await click(button('Account: Sam Lee'));
    assert.doesNotMatch(
      container.querySelector('.ui-settings-action')?.textContent ?? '',
      /Danger zone/,
    );
    await escape();
    assertElement(container.querySelector('.ui-settings-action'), null);
    assert.equal(
      document.activeElement?.getAttribute('aria-label') === 'Account: Sam Lee',
      true,
      'Focus returns to the account row',
    );
  } finally {
    setLastAdministrator(false);
    setAdministrator(false);
    restoreMatchMedia(descriptor);
  }
});

for (const replacementStatus of [null, 413, 507] as const)
  await test(
    replacementStatus === null
      ? 'Settings keeps the same archive retry after the modal closes'
      : `Settings follows the upload state after replacement returns ${replacementStatus}`,
    async (t) => {
      finishSettingsPlaceholderLoad();
      finishSettingsLoad();
      configureClient('http://localhost', undefined);
      const importId = '20000000-0000-4000-8000-000000000000';
      const entered = Promise.withResolvers<void>();
      const completion = Promise.withResolvers<Response>();
      t.after(() => completion.resolve(new Response(null, { status: 500 })));
      const requests: string[] = [];
      t.mock.method(globalThis, 'fetch', async (request: Request) => {
        const path = new URL(request.url).pathname;
        requests.push(path);
        if (path.endsWith('/imports')) {
          if (requests.length > 1 && replacementStatus !== null)
            return Response.json(
              {
                title: 'The server refused the replacement.',
                status: replacementStatus,
                code:
                  replacementStatus === 413
                    ? 'payload_too_large'
                    : 'storage_full',
              },
              { status: replacementStatus },
            );
          return Response.json({ importId, partBytes: 1 });
        }
        if (path.endsWith('/parts/1'))
          return Response.json({ partNumber: 1, size: 1 });
        if (!path.endsWith(`/${importId}/complete`)) return refuseNetwork();
        if (requests.length === 3) {
          entered.resolve();
          return completion.promise;
        }
        return Response.json({
          notes: 1,
          attachments: 0,
          skipped: { files: 0, kinds: [] },
        });
      });
      const location = '/w/one/notes/start?settings=export-import';
      await show(location);
      const file =
        dialog()?.querySelector<HTMLInputElement>('input[type=file]');
      assert.ok(file);
      Object.defineProperty(file, 'files', {
        value: [new File(['x'], 'notes.zip')],
      });
      const select = () =>
        file.dispatchEvent(new window.Event('change', { bubbles: true }));
      await act(async () => select());
      await entered.promise;
      assert.equal(file.disabled, true);
      // A second change can already be queued before React disables the field.
      await act(async () => select());
      await click(button('Close Settings'));
      assert.equal(dialog(), null);
      await act(async () => {
        completion.resolve(
          Response.json(
            {
              type: 'about:blank',
              title: 'Import incomplete',
              status: 503,
              code: 'import_incomplete',
              requestId: 'settings-import',
              detail: 'One file was saved.',
            },
            { status: 503 },
          ),
        );
      });
      await act(async () => go(location));
      await settle();
      assert.match(dialog()?.textContent ?? '', /One file was saved/);
      assert.ok(button('Choose a different ZIP'));
      if (replacementStatus !== null) {
        const replacement =
          dialog()?.querySelector<HTMLInputElement>('input[type=file]');
        assert.ok(replacement);
        Object.defineProperty(replacement, 'files', {
          value: [new File(['y'], 'replacement.zip')],
        });
        await act(async () =>
          replacement.dispatchEvent(
            new window.Event('change', { bubbles: true }),
          ),
        );
        await settle();
        assert.equal(requests[3], requests[0]);
        assert.equal(requests.length, 4);
        if (replacementStatus === 507) {
          assert.doesNotMatch(dialog()?.textContent ?? '', /Retry import/);
          assert.ok(button('Import'));
          return;
        }
      }
      await click(button('Retry import'));
      assert.equal(requests.length, replacementStatus === null ? 4 : 5);
      assert.equal(requests[2], requests.at(-1));
      assert.ok(button('Import'));
    },
  );

await test('Settings retries a stopped ZIP from the failed part', async (t) => {
  finishSettingsPlaceholderLoad();
  finishSettingsLoad();
  configureClient('http://localhost', undefined);
  const importId = '20000000-0000-4000-8000-000000000000';
  const requests: string[] = [];
  let partFailures = 0;
  t.mock.method(globalThis, 'fetch', async (request: Request) => {
    const path = new URL(request.url).pathname;
    const action = path.split('/').at(-1);
    requests.push(`${request.method} ${action}`);
    if (action === 'imports') return Response.json({ importId, partBytes: 1 });
    assert.ok(path.includes(`/imports/${importId}/`));
    if (action === '1') return Response.json({ partNumber: 1, size: 1 });
    if (action === '2') {
      assert.equal(await request.text(), 'b');
      return ++partFailures > 4
        ? Response.json({ partNumber: 2, size: 1 })
        : Response.json(
            {
              type: 'about:blank',
              title: 'Storage unavailable',
              status: 503,
              code: 'storage_unavailable',
              requestId: 'settings-part-retry',
            },
            { status: 503, headers: { 'retry-after': '0' } },
          );
    }
    if (action !== 'complete') return refuseNetwork();
    return Response.json({
      notes: 1,
      attachments: 0,
      skipped: { files: 0, kinds: [] },
    });
  });
  const location = '/w/one/notes/start?settings=export-import';
  await show(location);
  const file = dialog()?.querySelector<HTMLInputElement>('input[type=file]');
  assert.ok(file);
  Object.defineProperty(file, 'files', {
    value: [new File(['ab'], 'notes.zip')],
  });
  await act(async () =>
    file.dispatchEvent(new window.Event('change', { bubbles: true })),
  );
  await settle();
  assert.ok(button('Retry import'));
  await click(button('Close Settings'));
  assert.equal(dialog(), null);
  await act(async () => go(location));
  await settle();
  await click(button('Retry import'));
  assert.deepEqual(requests, [
    'POST imports',
    'PUT 1',
    'PUT 2',
    'PUT 2',
    'PUT 2',
    'PUT 2',
    'PUT 2',
    'POST complete',
  ]);
  assert.ok(button('Import'));
});

await release();
