import assert from 'node:assert/strict';
import { mkdir, open, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';
import {
  configureClient,
  listFiles,
  syncNoticesAddress,
} from '@notesapp/api-client';
import { chromium, type WebSocketRoute } from 'playwright-core';
import { uiTypeRoles } from '../../../tools/ui-type-roles.ts';
import { observeAppRequests } from './app-idle.ts';
import { compare, loadBaseline } from './baseline.ts';
import {
  checkCommandRoles,
  checkKeyboardFocus,
  checkLayout,
  focusPaint,
} from './check.ts';
import { data, seed, signIn, type Fixture } from './fixture.ts';
import { faults } from './faults.ts';
import { inventory, Screen } from './states.ts';

const { values } = parseArgs({
  options: {
    mode: { type: 'string' },
    state: { type: 'string' },
    'reuse-fixture': { type: 'boolean' },
    'self-test': { type: 'boolean' },
  },
});
const origin = process.env.UI_AUDIT_ORIGIN ?? 'http://localhost:3000';
const noticeAddress = new URL(syncNoticesAddress(origin));
const output = join(
  process.env.UI_AUDIT_OUTPUT ?? '.local-app/ui-audit',
  values['self-test'] ? 'self-test' : '',
);
const fixturePath =
  process.env.UI_AUDIT_FIXTURE ?? '.local-app/ui-audit-fixture.json';
const reuseFixture = values['reuse-fixture'] || values['self-test'];

const modes = [
  { name: 'desktop-light', phone: false, theme: 'light' },
  { name: 'desktop-dark', phone: false, theme: 'dark' },
  { name: 'phone-light', phone: true, theme: 'light' },
  { name: 'phone-dark', phone: true, theme: 'dark' },
] as const;
const selected = modes.filter(({ name }) =>
  values['self-test']
    ? faults.some((fault) => fault.mode === name)
    : !values.mode || name === values.mode,
);
assert.ok(selected.length, 'Unknown mode: ' + values.mode);
assert.ok(
  !values['self-test'] || (!values.mode && !values.state),
  'Self-test runs every fault.',
);

async function save(path: string, value: unknown) {
  await writeFile(path, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
}

async function savePrivate(path: string, value: unknown) {
  const file = await open(path, 'w', 0o600);
  try {
    await file.chmod(0o600);
    await file.writeFile(JSON.stringify(value));
  } finally {
    await file.close();
  }
}

await mkdir(output, { recursive: true });
configureClient(origin, undefined);
const restore: unknown = reuseFixture
  ? JSON.parse(await readFile(fixturePath, 'utf8'))
  : null;
const fixture = restoreFixture(restore) ?? (await seed(origin));
function restoreFixture(value: unknown): Fixture | null {
  if (value === null) return null;
  assert.ok(typeof value === 'object');
  assert.ok('home' in value && typeof value.home === 'string');
  assert.ok('personal' in value && typeof value.personal === 'string');
  assert.ok('workspaceId' in value && typeof value.workspaceId === 'string');
  assert.ok('memberEmail' in value && typeof value.memberEmail === 'string');
  assert.ok('plan' in value && typeof value.plan === 'string');
  assert.ok('planId' in value && typeof value.planId === 'string');
  assert.ok('meeting' in value && typeof value.meeting === 'string');
  assert.ok('long' in value && typeof value.long === 'string');
  assert.ok('ideas' in value && typeof value.ideas === 'string');
  assert.ok('picture' in value && typeof value.picture === 'string');
  assert.ok('tableText' in value && typeof value.tableText === 'string');
  assert.ok('table' in value && typeof value.table === 'string');
  assert.ok('reader' in value && typeof value.reader === 'string');
  assert.ok('join' in value && typeof value.join === 'string');
  assert.ok('invitation' in value && typeof value.invitation === 'string');
  assert.ok('oauth' in value && typeof value.oauth === 'string');
  assert.ok('invoiceId' in value && typeof value.invoiceId === 'string');
  assert.ok('recurringId' in value && typeof value.recurringId === 'string');
  assert.ok('files' in value && Array.isArray(value.files));
  const files = value.files.map((file: unknown) => {
    assert.ok(
      file &&
        typeof file === 'object' &&
        'fileId' in file &&
        typeof file.fileId === 'string' &&
        'path' in file &&
        typeof file.path === 'string',
    );
    return { fileId: file.fileId, path: file.path };
  });
  return {
    home: value.home,
    personal: value.personal,
    workspaceId: value.workspaceId,
    memberEmail: value.memberEmail,
    plan: value.plan,
    planId: value.planId,
    planWords:
      'planWords' in value && typeof value.planWords === 'number'
        ? value.planWords
        : 24,
    meeting: value.meeting,
    long: value.long,
    ideas: value.ideas,
    table: value.table,
    tableText: value.tableText,
    picture: value.picture,
    reader: value.reader,
    join: value.join,
    invitation: value.invitation,
    oauth: value.oauth,
    invoiceId: value.invoiceId,
    recurringId: value.recurringId,
    files,
  };
}
await mkdir(dirname(fixturePath), { recursive: true });
await save(fixturePath, fixture);
const states = inventory(fixture).filter(({ name }) =>
  values['self-test']
    ? faults.some((fault) => fault.state === name)
    : !values.state || name.includes(values.state),
);
assert.ok(states.length, 'No matching state: ' + values.state);
assert.equal(
  new Set(states.map(({ name }) => name)).size,
  states.length,
  'Duplicate audit state',
);
const baseline = await loadBaseline();
const unknown = baseline.filter(
  (entry) =>
    !modes.some(({ name }) => name === entry.mode) ||
    !inventory(fixture).some(
      ({ name, phoneOnly, desktopOnly }) =>
        name === entry.state &&
        modes.some(
          (mode) =>
            mode.name === entry.mode &&
            (!phoneOnly || mode.phone) &&
            (!desktopOnly || !mode.phone),
        ),
    ),
);
assert.deepEqual(
  unknown,
  [],
  'The baseline has entries for unknown states or modes.',
);

function browserCookies(cookie: string) {
  return cookie.split('; ').map((pair) => {
    const split = pair.indexOf('=');
    assert.ok(split > 0);
    return {
      name: pair.slice(0, split),
      value: pair.slice(split + 1),
      url: origin,
    };
  });
}
async function auditSessions() {
  const path = fixturePath + '.sessions.json';
  if (reuseFixture) {
    try {
      const saved: unknown = JSON.parse(await readFile(path, 'utf8'));
      assert.ok(saved && typeof saved === 'object');
      assert.ok(
        'workspace' in saved && saved.workspace === fixture.workspaceId,
      );
      assert.ok('origin' in saved && saved.origin === origin);
      assert.ok('owner' in saved && typeof saved.owner === 'string');
      assert.ok('member' in saved && typeof saved.member === 'string');
      return {
        owner: { origin, cookie: saved.owner },
        member: { origin, cookie: saved.member },
      };
    } catch (error) {
      if (
        !error ||
        typeof error !== 'object' ||
        !('code' in error) ||
        error.code !== 'ENOENT'
      )
        throw error;
    }
  }
  const owner = await signIn(origin);
  const member = await signIn(origin, fixture.memberEmail);
  await savePrivate(path, {
    workspace: fixture.workspaceId,
    origin,
    owner: owner.cookie,
    member: member.cookie,
  });
  return { owner, member };
}

const { owner: ownerSession, member: memberSession } = await auditSessions();
const ownerCookies = browserCookies(ownerSession.cookie);
const memberCookies = browserCookies(memberSession.cookie);
async function fileHeads() {
  const result = data(
    await listFiles({
      headers: ownerSession,
      path: { workspaceId: fixture.workspaceId },
      query: { limit: 500 },
    }),
  );
  return result.files
    .map(({ fileId, headRevisionId }) => `${fileId}:${headRevisionId}`)
    .sort();
}

const beforeFiles = await fileHeads();
const browser = await chromium.launch();
let errors = 0;
let total = 0;
const proved = new Set<string>();
try {
  await Promise.all(
    selected.map(async ({ name, phone, theme }) => {
      const directory = join(output, name);
      await mkdir(directory, { recursive: true });
      const contextOptions = {
        viewport: phone
          ? { width: 390, height: 844 }
          : { width: 1440, height: 900 },
        hasTouch: phone,
        isMobile: phone,
        colorScheme: theme,
        reducedMotion: 'reduce',
        timezoneId: 'UTC',
        locale: 'en-US',
        serviceWorkers: 'block',
      } as const;
      const signedIn = await browser.newContext(contextOptions);
      const guest = await browser.newContext(contextOptions);
      const member = await browser.newContext(contextOptions);
      await signedIn.addCookies(ownerCookies);
      await member.addCookies(memberCookies);
      if (name === selected[0]?.name) {
        const state = await signedIn.storageState();
        await savePrivate(
          join(dirname(fixturePath), 'ui-audit-session.json'),
          state,
        );
      }
      try {
        for (const state of states) {
          const injections = faults.filter(
            (fault) => fault.state === state.name && fault.mode === name,
          );
          if (values['self-test'] && !injections.length) continue;
          if ((state.phoneOnly && !phone) || (state.desktopOnly && phone))
            continue;
          const draft = state.draft
            ? await browser.newContext(contextOptions)
            : null;
          if (draft) {
            await draft.addCookies(ownerCookies);
            await draft.addInitScript(() => {
              const send = window.fetch.bind(window);
              window.fetch = (input, options) => {
                const request = new Request(input, options);
                const { pathname } = new URL(request.url);
                if (
                  pathname.startsWith('/api/workspaces/') &&
                  !pathname.endsWith('/sync/snapshots') &&
                  !['GET', 'HEAD', 'OPTIONS'].includes(request.method)
                )
                  return Promise.resolve(new Response(null, { status: 503 }));
                return send(request);
              };
            });
            await draft.route('**/api/workspaces/**', (route) => {
              const request = route.request();
              if (
                ['GET', 'HEAD', 'OPTIONS'].includes(request.method()) ||
                new URL(request.url()).pathname.endsWith('/sync/snapshots')
              )
                return route.continue();
              return route.fulfill({ status: 503 });
            });
          }
          const context =
            draft ?? (state.public ? guest : state.member ? member : signedIn);
          const page = await context.newPage();
          const viewport = {
            ...contextOptions.viewport,
            height: state.viewportHeight ?? contextOptions.viewport.height,
          };
          if (state.viewportHeight) await page.setViewportSize(viewport);
          const waitForAppIdle = observeAppRequests(page, origin);
          page.setDefaultTimeout(8000);
          const connections: WebSocketRoute[] = [];
          await page.routeWebSocket(
            (url) =>
              url.origin === noticeAddress.origin &&
              url.pathname === noticeAddress.pathname,
            (socket) => {
              connections.push(socket.connectToServer());
            },
          );
          await page.addInitScript((showNotice) => {
            localStorage.setItem(
              'notesapp.persistence-asked',
              showNotice ? 'denied' : 'granted',
            );
            if (showNotice)
              localStorage.removeItem('notesapp.persistence-notice-closed');
          }, state.name === 'shell-storage-notice');
          const target = join(directory, state.name);
          total += 1;
          try {
            await state.prepare?.(new Screen(page, phone));
            const response = await page.goto(new URL(state.path, origin).href, {
              waitUntil: 'domcontentloaded',
            });
            assert.ok(
              response?.ok(),
              'Navigation failed: ' + response?.status(),
            );
            await state.ready(page).waitFor({ state: 'visible' });
            const keyboardTarget = state.keyboard?.(page);
            const beforeFocus = await keyboardTarget?.evaluate(focusPaint);
            await state.act?.(new Screen(page, phone));
            const loading = page.locator(
              '[role="status"][aria-busy="true"]:visible',
            );
            await waitForAppIdle();
            await loading.first().waitFor({ state: 'hidden' });
            const sheet = page
              .locator('.phone-sheet')
              .filter({ visible: true })
              .last();
            if (await sheet.count())
              await sheet
                .and(page.locator('[data-sheet-ready]'))
                .waitFor({ state: 'visible' });
            await page.evaluate(async () => {
              await document.fonts.ready;
              await new Promise<void>((done) =>
                requestAnimationFrame(() =>
                  requestAnimationFrame(() => done()),
                ),
              );
              await Promise.all(
                document
                  .getAnimations()
                  .filter(
                    (animation) =>
                      animation.effect?.getTiming().iterations !== Infinity,
                  )
                  .map((animation) => animation.finished.catch(() => {})),
              );
            });
            await waitForAppIdle();
            await page.screenshot({
              path: target + '.png',
              animations: 'disabled',
            });
            const layoutOptions = {
              roles: uiTypeRoles,
              state: state.name,
              ...(state.pointerMenu ? { pointerMenu: true } : {}),
              ...(state.alignment ? { alignment: state.alignment } : {}),
            };
            const report = await page.evaluate(checkLayout, layoutOptions);
            if (keyboardTarget && beforeFocus) {
              const focused = keyboardTarget.and(page.locator(':focus'));
              report.findings.push(
                ...checkKeyboardFocus(
                  beforeFocus,
                  await focused.evaluate(focusPaint),
                ),
              );
            }
            if (state.menuCommands) {
              const visibleMenu = page
                .getByRole('menu')
                .filter({ visible: true })
                .last();
              report.findings.push(
                ...checkCommandRoles(
                  await visibleMenu.ariaSnapshot(),
                  state.menuCommands,
                ),
              );
            }
            assert.equal(
              report.coarse,
              phone,
              'Pointer mode did not match the scenario.',
            );
            assert.deepEqual(
              [report.width, report.height],
              [viewport.width, viewport.height],
            );
            const expected = baseline.filter(
              (entry) => entry.mode === name && entry.state === state.name,
            );
            const failures = compare(report, expected);
            await save(target + '.json', {
              state: state.name,
              mode: name,
              ...report,
              failures,
            });
            if (failures.length) errors += 1;
            process.stdout.write(
              `${name} ${state.name} ${report.findings.length} findings, ${failures.length} baseline differences\n`,
            );
            if (values['self-test'] && !failures.length) {
              for (const fault of injections) {
                const style =
                  fault.css === undefined
                    ? null
                    : await page.addStyleTag({ content: fault.css });
                const mutation = fault.removeAttribute;
                const mutated = mutation
                  ? page.locator(mutation.selector).last()
                  : null;
                const removed =
                  mutation && mutated
                    ? await mutated.evaluate((element, name) => {
                        const value = element.getAttribute(name);
                        element.removeAttribute(name);
                        return value;
                      }, mutation.name)
                    : null;
                if (mutation) assert.notEqual(removed, null);
                try {
                  const changed = await page.evaluate(
                    checkLayout,
                    layoutOptions,
                  );
                  const differences = compare(changed, expected);
                  const detected = differences.some(
                    (result) =>
                      result.kind === 'new' &&
                      ('finding' in result
                        ? result.finding.rule
                        : result.entry.rule) === fault.rule,
                  );
                  const proof = join(directory, fault.name);
                  await page.screenshot({
                    path: proof + '.png',
                    animations: 'disabled',
                  });
                  await save(proof + '.json', {
                    ...fault,
                    detected,
                    differences,
                  });
                  if (detected) proved.add(fault.name);
                  else errors += 1;
                  process.stdout.write(
                    `${fault.name}: ${detected ? 'detected' : 'missed'} ${fault.rule}\n`,
                  );
                } finally {
                  await style?.evaluate((node) =>
                    node.parentNode?.removeChild(node),
                  );
                  if (mutation && mutated && removed !== null)
                    await mutated.evaluate(
                      (element, { name, value }) =>
                        element.setAttribute(name, value),
                      { name: mutation.name, value: removed },
                    );
                }
              }
            }
          } catch (error) {
            errors += 1;
            await page
              .screenshot({
                path: target + '.png',
                animations: 'disabled',
                timeout: 2000,
              })
              .catch(() => {});
            const headings = await page
              .getByRole('heading')
              .allTextContents()
              .catch(() => []);
            const message = (
              error instanceof Error ? error.message : String(error)
            ).replaceAll(state.path, '<fixture route>');
            await save(target + '.json', {
              state: state.name,
              mode: name,
              error: message,
              headings,
            });
            process.stderr.write(`${name} ${state.name}: ${message}\n`);
          } finally {
            await page.close();
            await draft?.close();
          }
        }
      } finally {
        await Promise.all([signedIn.close(), guest.close(), member.close()]);
      }
    }),
  );
} finally {
  await browser.close();
}
assert.ok(total > 0, 'No states apply to the selected mode.');
if (values['self-test'])
  assert.deepEqual(
    faults
      .filter((fault) => !proved.has(fault.name))
      .map((fault) => fault.name),
    [],
    'The audit missed a live CSS fault.',
  );
assert.deepEqual(
  await fileHeads(),
  beforeFiles,
  'The browser audit changed the seeded notes.',
);
assert.equal(
  errors,
  0,
  `${errors} of ${total} captures failed. See ${output}.`,
);
