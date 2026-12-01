import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium, type Browser } from 'playwright-core';
import { checkLayout, type CheckOptions, type Rule } from './check.ts';
import { compare, type Entry } from './baseline.ts';

let browser: Browser;
before(async () => {
  browser = await chromium.launch();
});
after(async () => {
  await browser.close();
});

const options: CheckOptions = { roles: ['body'] };

async function measure(
  markup: string,
  {
    phone = false,
    keyboard = false,
    alignment,
  }: Omit<CheckOptions, 'roles'> & { phone?: boolean } = {},
) {
  const page = await browser.newPage({
    viewport: phone ? { width: 390, height: 844 } : { width: 600, height: 600 },
    hasTouch: phone,
    isMobile: phone,
  });
  try {
    await page.setContent(`<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
      <style>
        :root { --text-body: 14px; --text-body--font-weight: 400; }
        * { box-sizing: border-box; }
        body { margin: 0; font: 400 14px/20px sans-serif; }
        button { font: inherit; min-width: 60px; border: 1px solid; }
      </style>
      ${markup}`);
    if (keyboard) await page.keyboard.press('Tab');
    return await page.evaluate(checkLayout, {
      ...options,
      keyboard,
      ...(alignment ? { alignment } : {}),
    });
  } finally {
    await page.close();
  }
}

async function cases(
  rule: Rule,
  bad: string,
  good: string,
  settings?: Parameters<typeof measure>[1],
) {
  const found = await measure(bad, settings);
  assert.ok(
    found.findings.some((finding) => finding.rule === rule),
    JSON.stringify(found.findings),
  );
  const clean = await measure(good, settings);
  assert.deepEqual(clean.findings, []);
}

void test('C1 finds overlapping controls in one layer', () =>
  cases(
    'C1 overlap',
    '<button>One</button><button style="margin-left: -5px">Two</button>',
    '<button>One</button><button style="margin-left: 5px">Two</button>',
  ));

void test('C1 finds a pseudo-element rule through a Close button', () =>
  cases(
    'C1 rule clearance',
    '<style>header{position:relative}header::before{content:"";position:absolute;inset:0 0 0;height:20px;border-bottom:1px solid;pointer-events:none}</style><header><button>Close</button></header>',
    '<style>header{position:relative;padding-bottom:8px}header::before{content:"";position:absolute;inset:auto 0 0;height:1px;border-bottom:1px solid;pointer-events:none}</style><header><button>Close</button></header>',
  ));

void test('C1 finds text clipped without an ellipsis', () =>
  cases(
    'C1 clipped text',
    '<p style="width:40px;white-space:nowrap;overflow:hidden">The text is wider.</p>',
    '<p style="width:300px;white-space:nowrap;overflow:hidden">The text is wider.</p>',
  ));

void test('C1 finds page-wide horizontal scrolling', () =>
  cases(
    'C1 page overflow',
    '<p style="width:610px">A note</p>',
    '<p style="width:590px">A note</p>',
  ));

void test('C2 requires more space between groups than inside them', () => {
  const columns = (
    space: number,
  ) => `<div data-form-column style="display:grid;gap:${space}px">
    <section style="display:grid;gap:12px"><span>First</span><span>Second</span></section>
    <section><span>Third</span></section></div>`;
  return cases('C2 group spacing', columns(8), columns(16));
});

void test('C3 finds 25/25/45/25 dialog padding', () => {
  const panel = (
    bottom: number,
  ) => `<div role="dialog" aria-label="Channel" style="display:grid;width:226px;padding:24px 24px ${bottom}px;border:1px solid">
    <button>Close</button></div>`;
  return cases('C3 dialog inset', panel(44), panel(24));
});

void test('C4 finds 28 px and 32 px actions in one region', () =>
  cases(
    'C4 control height',
    '<main><button style="height:28px">Cancel</button><button style="height:32px">Save</button></main>',
    '<main><button style="height:32px">Cancel</button><button style="height:32px">Save</button></main>',
  ));

void test('C7 finds a modal without a scrim', () => {
  const panel = (
    fill: string,
  ) => `<div style="position:fixed;inset:0;background:${fill}">
    <div role="dialog" aria-modal="true" aria-label="Channel" style="margin:60px;background:white;width:200px">
    <button>Close</button></div></div>`;
  return cases('C7 scrim', panel('transparent'), panel('rgb(0 0 0 / 40%)'));
});

void test('C8 measures a control against the content edge', () => {
  const column = (offset: number) =>
    `<main><header>Today</header><button style="margin-left:${offset}px">Add task</button></main>`;
  return cases('C8 column alignment', column(8), column(0), {
    alignment: [
      { scope: 'main', reference: 'header', targets: 'button', edge: 'left' },
    ],
  });
});

void test('C9 finds the wrong size or weight for a type role', async () => {
  const text = (size: number, weight: number) =>
    `<p data-type-role="body" style="font-size:${size}px;font-weight:${weight}">A note</p>`;
  await cases('C9 type role', text(13, 400), text(14, 400));
  await cases('C9 type role', text(14, 500), text(14, 400));
});

void test('C10 checks targets on a coarse pointer', async () => {
  const button = (height: number) =>
    `<button style="height:${height}px">Close</button>`;
  await cases('C10 touch target', button(36), button(44), { phone: true });
  assert.deepEqual((await measure(button(36))).findings, []);
});

void test('C10 checks the outline after a Tab press', () =>
  cases(
    'C10 keyboard focus',
    '<button style="outline:none">Close</button>',
    '<style>button:focus-visible{outline:2px solid blue}</style><button>Close</button>',
    { keyboard: true },
  ));

void test('the baseline rejects extra and stale occurrences of a fault', async () => {
  const report = await measure('<button style="height:36px">Close</button>', {
    phone: true,
  });
  const entry: Entry = {
    mode: 'phone-light',
    state: 'test',
    rule: 'C10 touch target',
    subject: 'Close',
    finding: 'V43',
    count: 1,
  };
  assert.deepEqual(compare(report, [entry]), []);
  assert.equal(compare(report, [])[0]?.kind, 'new');
  assert.equal(compare(report, [{ ...entry, count: 2 }])[0]?.kind, 'stale');
  assert.equal(
    compare({ ...report, findings: [...report.findings, ...report.findings] }, [
      entry,
    ])[0]?.kind,
    'new',
  );
});
