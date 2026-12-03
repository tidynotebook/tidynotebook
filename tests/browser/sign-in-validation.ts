import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { hasChromium } from './browser.ts';
const loaded: unknown = await import(
  process.env.PLAYWRIGHT_MODULE
    ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href
    : 'playwright-core'
);
assert.ok(hasChromium(loaded));
const origin = process.env.BROWSER_TEST_ORIGIN ?? 'http://localhost:3000';
const browser = await loaded.chromium.launch();
try {
  for (const colorScheme of ['light', 'dark'] as const)
    for (const width of [390, 1440]) {
      const context = await browser.newContext({
        viewport: { width, height: 900 },
        colorScheme,
        hasTouch: false,
        isMobile: false,
      });
      const page = await context.newPage();
      await page.goto(`${origin}/login`);
      await page.getByLabel('Email address').waitFor();
      assert.equal(
        await page
          .locator('form')
          .evaluate((form) => form.hasAttribute('novalidate')),
        true,
      );
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await page
        .getByText('Enter the email address.', { exact: true })
        .first()
        .waitFor();
      assert.equal(
        await page
          .getByLabel('Email address')
          .evaluate((element) => element.getAttribute('aria-invalid')),
        'true',
      );
      await page.getByLabel('Email address').fill('writer@example..com');
      await page
        .getByLabel('Password', { exact: true })
        .fill('A local test password');
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await page
        .getByText('Enter an email address.', { exact: true })
        .waitFor();
      await context.route('**/api/auth/sign-in/email', async (route) => {
        await route.fulfill({
          status: 400,
          contentType: 'application/problem+json',
          json: {
            type: 'about:blank',
            title: 'Invalid email',
            status: 400,
            code: 'invalid_request',
            requestId: 'design-email-test',
            issues: [{ path: '/email', message: 'Invalid email' }],
          },
        });
      });
      await page.getByLabel('Email address').fill('writer@example.com');
      await page.getByRole('button', { name: 'Sign in', exact: true }).click();
      await page
        .getByText('Enter an email address.', { exact: true })
        .waitFor();
      await context.close();
    }
} finally {
  await browser.close();
}
process.stdout.write('Sign-in validation passed in both themes and widths.\n');
