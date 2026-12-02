import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';

const origin = process.env.UI_AUDIT_ORIGIN ?? 'http://localhost:3000';
const list = process.env.UI_AUDIT_WORKSPACE;
const note = process.env.UI_AUDIT_NOTE;
const session = process.env.UI_AUDIT_STATE;
assert.ok(
  list && note && session,
  'Set the workspace, note and browser session.',
);
const browser = await chromium.launch();
try {
  for (const phone of [false, true]) {
    for (const colorScheme of ['light', 'dark'] as const) {
      const page = await browser.newPage({
        storageState: session,
        viewport: phone
          ? { width: 390, height: 844 }
          : { width: 1440, height: 900 },
        hasTouch: phone,
        isMobile: phone,
        colorScheme,
        serviceWorkers: 'block',
      });
      try {
        await page.addInitScript(() => {
          localStorage.setItem('notesapp.persistence-asked', 'denied');
          localStorage.removeItem('notesapp.persistence-notice-closed');
          const registration = Object.assign(new EventTarget(), {
            waiting: new EventTarget(),
            installing: null,
          });
          Object.defineProperty(navigator.serviceWorker, 'getRegistration', {
            value: () => Promise.resolve(registration),
          });
        });
        const columns: [string, string][] = [
          ['/w/' + list, 'main .ui-page-column'],
          ['/w/' + list + '/notes/' + note, '.cm-content > .cm-line'],
        ];
        for (const [route, column] of columns) {
          await page.goto(origin + route);
          await page.locator(column).first().waitFor();
          for (const message of [
            'A new version of tidy notebook is ready.',
            'This browser can remove offline data',
          ]) {
            await page.getByText(message, { exact: false }).first().waitFor();
            const { left, right } = await page.evaluate(
              ({ column, message }) => {
                const main = document.querySelector(column);
                const notice = [
                  ...document.querySelectorAll('#notes-content [aria-live]'),
                ].find((entry) => entry.textContent?.includes(message));
                if (!main || !notice)
                  throw new Error(
                    'The content column and notice must be visible.',
                  );
                const expected = main.getBoundingClientRect();
                const actual = notice.getBoundingClientRect();
                return {
                  left: actual.left - expected.left,
                  right: actual.right - expected.right,
                };
              },
              { column, message },
            );
            assert.ok(
              Math.abs(left) <= 1 && Math.abs(right) <= 1,
              `${message} offset ${left} / ${right} px`,
            );
          }
        }
      } finally {
        await page.close();
      }
    }
  }
} finally {
  await browser.close();
}
