import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { chromium, type Browser } from 'playwright-core';
import { uiTypeRoles } from '../../../tools/ui-type-roles.ts';
import {
  checkCommandRoles,
  checkKeyboardFocus,
  checkLayout,
  focusPaint,
  type CheckOptions,
  type Rule,
} from './check.ts';
import { compare, parseBaseline, type Entry } from './baseline.ts';

let browser: Browser;
before(async () => {
  browser = await chromium.launch();
});
after(async () => {
  await browser.close();
});

const body = uiTypeRoles.body;
assert.ok(body);
const options = { roles: { body } } satisfies CheckOptions;

async function measure(
  markup: string,
  {
    phone = false,
    keyboard = false,
    alignment,
    state,
    pointerMenu,
  }: Omit<CheckOptions, 'roles'> & { phone?: boolean; keyboard?: boolean } = {},
) {
  const page = await browser.newPage({
    viewport: phone ? { width: 390, height: 844 } : { width: 600, height: 600 },
    hasTouch: phone,
    isMobile: phone,
  });
  try {
    const { body } = options.roles;
    await page.setContent(`<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
      <style>
        * { box-sizing: border-box; }
        body { margin: 0; font: ${body.weight} ${body.size}px/${body.line}px sans-serif; }
        button { font: inherit; min-width: 60px; border: 1px solid; }
      </style>
      ${markup}`);
    const control = page.getByRole('button').first();
    const beforeFocus = keyboard ? await control.evaluate(focusPaint) : null;
    if (keyboard || pointerMenu) await page.keyboard.press('Tab');
    if (pointerMenu) await page.getByRole('button', { name: 'Open' }).click();
    const report = await page.evaluate(checkLayout, {
      ...options,
      ...(state ? { state } : {}),
      ...(pointerMenu ? { pointerMenu } : {}),
      ...(alignment ? { alignment } : {}),
    });
    if (beforeFocus)
      report.findings.push(
        ...checkKeyboardFocus(beforeFocus, await control.evaluate(focusPaint)),
      );
    return report;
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

void test('C8 checks the right edge of a wide editor toolbar column', async () => {
  const editor = (width: number) => `<main>
    <div data-note-toolbar-column style="width:${width}px;height:24px;margin-left:40px">Tools</div>
    <div class="cm-content"><div class="cm-line" style="margin-inline:46px;width:400px">Note</div></div>
  </main>`;
  await cases('C8 column alignment', editor(500), editor(400));
});

void test('C3 checks that a picker footer is outside its scrolling fields', async () => {
  const picker = (
    panelOverflow: string,
  ) => `<div role="dialog" data-overlay-align="start" style="width:300px;height:120px;display:flex;flex-direction:column;overflow-y:${panelOverflow}">
    <div style="flex:1;overflow-y:auto"><p style="height:200px">Fields</p></div>
    <div data-dialog-footer style="height:32px;flex-shrink:0">Actions</div>
  </div>`;
  await cases('C3 picker footer', picker('auto'), picker('hidden'));
});

void test('C1 finds overlapping controls in one layer', () =>
  cases(
    'C1 overlap',
    '<button>One</button><button style="margin-left: -5px">Two</button>',
    '<button>One</button><button style="margin-left: 5px">Two</button>',
  ));

void test('C1 finds a control completely covered by another control', () =>
  cases(
    'C1 overlap',
    '<style>button{position:absolute;top:0;left:0}</style><button>Before</button><button>After</button>',
    '<style>button{position:absolute;top:0;left:0}button + button{left:100px}</style><button>Before</button><button>After</button>',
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

void test('C1 permits text to cross the edge of a scrollport', () => {
  const content = (overflow: string) =>
    `<div style="height:32px;overflow:hidden"><div style="height:32px;overflow:${overflow}">
      <p style="margin:0">One line<br>Second line</p>
    </div></div>`;
  return cases('C1 clipped text', content('visible'), content('auto'));
});

void test('C1 checks the ancestor that clips inline text', () =>
  cases(
    'C1 clipped text',
    '<p style="width:40px;white-space:nowrap;overflow:hidden"><span>The text is wider.</span></p>',
    '<p style="width:40px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis"><span>The text is wider.</span></p>',
  ));

void test('C1 finds a short line offset beyond its clipping edge', () =>
  cases(
    'C1 clipped text',
    '<p style="width:100px;white-space:nowrap;overflow:hidden"><span style="margin-left:78px">Short line</span></p>',
    '<p style="width:100px;white-space:nowrap;overflow:hidden"><span style="margin-left:12px">Short line</span></p>',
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

void test('C3 finds 25/25/45/25 dialog padding', async () => {
  const panel = (
    bottom: number,
  ) => `<div role="dialog" aria-label="Channel" style="display:grid;width:226px;padding:24px 24px ${bottom}px;border:1px solid">
    <button>Close</button></div>`;
  const report = await measure(panel(44));
  assert.deepEqual(report.findings, [
    {
      rule: 'C3 dialog inset',
      subject: 'Channel',
      measurement: '25 / 25 / 45 / 25',
    },
  ]);
  assert.deepEqual((await measure(panel(24))).findings, []);
});

void test('C4 finds 28 px and 32 px actions in one region', () =>
  cases(
    'C4 control height',
    '<main><button style="height:28px">Cancel</button><button style="height:32px">Save</button></main>',
    '<main><button style="height:32px">Cancel</button><button style="height:32px">Save</button></main>',
  ));

void test('C4 compares the padding of fields with different line counts', () => {
  const fields = (padding: number) => `<main>
    <button data-button-role="field" style="display:block;border:0;padding:4px"><span data-field-value style="display:block">One line</span></button>
    <button data-button-role="field" style="display:block;border:0;padding:${padding}px"><span data-field-value style="display:block">First line<br>Second line</span></button>
  </main>`;
  return cases('C4 control height', fields(8), fields(4));
});

void test('C4 compares calendar days with their peers inside the grid', () => {
  const calendar = (
    height: number,
  ) => `<div role="dialog" aria-label="Reminder">
    <div role="grid">
      <button class="ui-calendar-day" style="height:28px">1</button>
      <button class="ui-calendar-day" style="height:${height}px">2</button>
    </div>
    <button style="height:32px">Add reminder</button>
  </div>`;
  return cases('C4 control height', calendar(32), calendar(28));
});

void test('C7 finds a modal without a scrim', () => {
  const panel = (
    fill: string,
  ) => `<div style="position:fixed;inset:0;background:${fill}">
    <div role="dialog" aria-modal="true" aria-label="Channel" style="margin:60px;background:white;width:200px">
    <button>Close</button></div></div>`;
  return cases('C7 scrim', panel('transparent'), panel('rgb(0 0 0 / 40%)'));
});

void test('C7 checks that the scrim covers each viewport edge', () => {
  const panel = (shift: number) =>
    `<div style="position:fixed;inset:0;transform:translateX(${shift}px);background:rgb(0 0 0 / 40%)">
    <div role="dialog" aria-modal="true" aria-label="Channel" style="margin:60px;background:white;width:200px">
    <button>Close</button></div></div>`;
  return cases('C7 scrim', panel(40), panel(0));
});

void test('all rules ignore the page behind the top modal', async () => {
  const under = `<main style="width:660px"><nav aria-label="Task lists" style="display:grid;gap:2px">
    <a href="#upcoming">Upcoming</a><a href="#completed">Completed</a><h3 style="font:inherit;margin:0">Assigned</h3>
    </nav><p style="font-size:13px">Faulty page</p><button style="height:24px">Short action</button></main>
    <footer><h2 style="font:inherit">Faulty footer</h2></footer>`;
  const scope = { phone: true, state: 'public-login' };
  const alone = await measure(under, scope);
  assert.ok(
    (await measure(under)).findings.some(
      (finding) => finding.rule === 'C1 page overflow',
    ),
  );
  for (const rule of [
    'C2 group spacing',
    'C6 footer structure',
    'C9 type role',
    'C10 touch target',
  ])
    assert.ok(
      alone.findings.some((finding) => finding.rule === rule),
      rule,
    );
  const overlay = (
    aria: string,
    content = '',
  ) => `<div style="position:fixed;inset:0;z-index:2">
    <div data-scrim style="position:absolute;inset:0;background:rgb(0 0 0/40%)"></div>
    <div role="dialog" ${aria} style="position:absolute;inset:40px 40px auto;background:white;padding:8px;display:grid;gap:8px">
      <p style="margin:0">Clean modal</p>${content}
    </div></div>`;
  for (const aria of ['aria-modal="true"', '']) {
    assert.deepEqual((await measure(under + overlay(aria))).findings, []);
    const clean = await measure(under + overlay(aria), scope);
    assert.deepEqual(clean.findings, []);
    assert.deepEqual(clean.type['13/400/20px'], undefined);
    const faulty = await measure(
      under +
        overlay(aria, '<button style="height:24px">Modal action</button>'),
      scope,
    );
    assert.deepEqual(
      faulty.findings.map(({ rule, subject }) => [rule, subject]),
      [['C10 touch target', 'Modal action']],
    );
  }
});

void test('hidden and inert content is out of scope without a modal', async () => {
  const report = await measure(
    '<section inert><button style="height:24px">Inert</button></section><section aria-hidden="true"><button style="height:24px">Hidden</button></section>',
    { phone: true },
  );
  assert.deepEqual(report.findings, []);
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

void test('C8 measures a link label against a filled button edge', () => {
  const column = (inset: number) => `<main style="width:300px;text-align:right">
    <button id="add" style="height:32px;padding-inline:12px">Add task</button><br>
    <button id="move" style="height:32px;border:0;padding-right:${inset}px">Move to today</button>
  </main>`;
  return cases('C8 column alignment', column(12), column(0), {
    alignment: [
      {
        scope: 'main',
        reference: '#add',
        targets: '#move',
        edge: 'right',
        targetInk: true,
      },
    ],
  });
});

void test('C9 checks size, line height and weight for declared and inherited roles', async () => {
  const text = (size: number, line: number, weight: number, role = 'body') =>
    `<p ${role ? `data-type-role="${role}"` : ''} style="font-size:${size}px;line-height:${line}px;font-weight:${weight}">A note</p>`;
  const good = text(body.size, body.line, body.weight);
  await cases(
    'C9 type role',
    text(body.size - 1, body.line, body.weight),
    good,
  );
  await cases(
    'C9 type role',
    text(body.size, body.line, body.weight + 100),
    good,
  );
  await cases(
    'C9 type role',
    text(body.size, body.line + 4, body.weight),
    good,
  );
  await cases(
    'C9 type role',
    text(body.size, body.line + 4, body.weight, ''),
    good,
  );
});

void test('C9 keeps normal word and letter spacing in the task name', async () => {
  const title = (css: string) => `<style>
    #task-title { font: inherit; }
    ${css}
    </style><div id="task-line">
    <div aria-hidden="true" data-task-title-mirror>Pay the fine</div>
    <textarea id="task-title" placeholder="Task name"></textarea>
    </div>`;
  for (const css of [
    '#task-title { word-spacing: 4px }',
    '[data-task-title-mirror] { letter-spacing: 2px }',
    '#task-title::placeholder { word-spacing: 4px }',
  ])
    await cases('C9 task title spacing', title(css), title(''));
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

void test('C10 ignores an unchanged decoration around the focused control', () =>
  cases(
    'C10 keyboard focus',
    '<style>div{box-shadow:0 0 4px gray}button{outline:none}</style><div><button>Close</button></div>',
    '<style>div{box-shadow:0 0 4px gray}button{outline:none}div:has(:focus-visible){box-shadow:0 0 0 3px blue}</style><div><button>Close</button></div>',
    { keyboard: true },
  ));

void test('C10 requires a visible shadow when focus adds a ring', () =>
  cases(
    'C10 keyboard focus',
    '<style>button:focus-visible{outline:none;box-shadow:0 0 0 3px transparent}</style><button>Close</button>',
    '<style>button:focus-visible{outline:none;box-shadow:0 0 0 3px blue, 0 0 0 5px transparent}</style><button>Close</button>',
    { keyboard: true },
  ));

void test('baseline rows use the same key as report findings', async () => {
  const report = await measure(
    '<button style="outline:none">Saved at 05:49</button>',
    { keyboard: true },
  );
  const header = 'Mode\tState\tRule\tFinding\tSubject\tMeasurement\tCount\n';
  const row =
    'desktop-light\tstate\tC10 keyboard focus\tV43\tSaved at 05:49\tNo visible focus outline or ring\t1\n';
  assert.deepEqual(compare(report, parseBaseline(header + row)), []);
  assert.throws(
    () => parseBaseline(header + row + row.replace('05:49', '<time>')),
    /Duplicate UI audit baseline entry/,
  );
});

void test('an empty baseline still requires its header', () => {
  assert.deepEqual(
    parseBaseline('Mode\tState\tRule\tFinding\tSubject\tMeasurement\tCount\n'),
    [],
  );
  assert.throws(
    () => parseBaseline('phone-light\ttest\tC10 touch target\tV43\tClose\t1\n'),
    /Invalid UI audit baseline header/,
  );
});

void test('the baseline rejects extra and stale occurrences of a fault', async () => {
  const report = await measure('<button style="height:36px">Close</button>', {
    phone: true,
  });
  const entry: Entry = {
    mode: 'phone-light',
    state: 'test',
    rule: 'C10 touch target',
    subject: 'Close',
    measurement: '60 x 36 px',
    finding: 'V43',
    count: 1,
  };
  assert.deepEqual(compare(report, [entry]), []);
  assert.equal(compare(report, [])[0]?.kind, 'new');
  assert.equal(compare(report, [{ ...entry, count: 2 }])[0]?.kind, 'stale');
  assert.deepEqual(
    compare(report, [{ ...entry, measurement: '60 x 40 px' }]).map(
      ({ kind }) => kind,
    ),
    ['stale', 'new'],
  );
  assert.equal(
    compare({ ...report, findings: [...report.findings, ...report.findings] }, [
      entry,
    ])[0]?.kind,
    'new',
  );
});

void test('C1 finds a curved standalone divider', () =>
  cases(
    'C1 curved divider',
    '<p data-row-divider style="padding-bottom:4px;border-bottom:1px solid;border-radius:8px">Item</p>',
    '<p data-row-divider style="padding-bottom:4px;border-bottom:1px solid">Item</p>',
  ));

void test('C1 finds a horizontal toolbar scroller on touch', () =>
  cases(
    'C1 toolbar overflow',
    '<div role="toolbar" aria-label="Format" style="width:250px;overflow:auto"><div style="width:300px">Tools</div></div>',
    '<div role="toolbar" aria-label="Format" style="width:300px;overflow:auto"><div style="width:300px">Tools</div></div>',
    { phone: true },
  ));

void test('C1 checks ellipsis when a detail value has room to wrap', () =>
  cases(
    'C1 ellipsis',
    '<aside style="height:200px"><span data-wrap-value style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;width:100px">Second Tuesday of each month</span></aside>',
    '<aside style="height:200px"><span data-wrap-value style="display:block;width:100px">Second Tuesday of each month</span></aside>',
    { state: 'tasks-details-recurring' },
  ));

void test('C2 checks equal group gaps and the spacing scale', () =>
  cases(
    'C2 group spacing',
    '<div role="dialog"><div data-ui-layout="stack"><section>One</section><section style="margin-top:10px">Two</section><section style="margin-top:20px">Three</section></div></div>',
    '<div role="dialog"><div data-ui-layout="stack"><section>One</section><section style="margin-top:16px">Two</section><section style="margin-top:16px">Three</section></div></div>',
  ));

void test('C2 checks the gap before the Assigned group', () =>
  cases(
    'C2 group spacing',
    '<nav aria-label="Task lists" style="display:grid;gap:8px"><a href="#">Upcoming</a><a href="#">Completed</a><h3 style="margin:0;font:inherit">Assigned</h3></nav>',
    '<nav aria-label="Task lists" style="display:grid;gap:8px"><a href="#">Upcoming</a><a href="#">Completed</a><h3 style="margin:8px 0 0;font:inherit">Assigned</h3></nav>',
  ));

void test('C2 checks highlight padding and separation', () =>
  cases(
    'C2 mark spacing',
    '<p><mark>Friday</mark> <mark>P1</mark></p>',
    '<p><mark style="padding-inline:1px;margin-inline:-1px">Friday</mark> <mark style="padding-inline:1px;margin-inline:-1px">P1</mark></p>',
  ));

void test('C2 rejects adjacent highlight fills that touch', () =>
  cases(
    'C2 mark spacing',
    '<p><mark style="padding-inline:1px">Friday</mark><mark style="padding-inline:1px">P1</mark></p>',
    '<p><mark style="padding-inline:1px;margin-inline:-1px">Friday</mark> <mark style="padding-inline:1px;margin-inline:-1px">P1</mark></p>',
  ));

void test('C3 finds duplicate Close and Cancel actions', () =>
  cases(
    'C3 duplicate dismiss',
    '<div role="dialog"><button aria-label="Close dialog"><svg width="12" height="12"><path d="M0 0 L12 12"/></svg></button><button>Cancel</button></div>',
    '<div role="dialog"><button>Cancel</button></div>',
  ));

void test('C3 accepts a shared form footer beside a close icon', async () => {
  const report = await measure(`<div data-notes-dialog-root>
    <div role="dialog"><button aria-label="Close dialog"><svg width="12" height="12"><path d="M0 0 L12 12"/></svg></button>
    <footer data-dialog-footer><button>Cancel</button><button type="submit">Save</button></footer></div></div>`);
  assert.deepEqual(report.findings, []);
});

void test('C3 requires the shared footer for dialog actions', () =>
  cases(
    'C3 shared footer',
    '<div data-notes-dialog-root><div role="dialog"><footer><button>Done</button></footer></div></div>',
    '<div data-notes-dialog-root><div role="dialog"><footer data-dialog-footer><button>Done</button></footer></div></div>',
  ));

void test('C3 checks that a sheet footer is visible without scrolling', () => {
  const sheet = (
    top: number,
  ) => `<div role="dialog" data-sheet style="position:relative;height:200px">
    <footer data-phone-sheet-footer style="position:absolute;top:${top}px">
      <button style="height:44px">Done</button>
    </footer></div>`;
  return cases('C3 sheet footer', sheet(210), sheet(150), { phone: true });
});

void test('C4 compares ghost and filled actions in one row', () =>
  cases(
    'C4 control height',
    '<div role="dialog"><footer style="display:flex;align-items:center"><button style="height:32px;border:0;background:transparent">Cancel</button><button style="height:36px;border:0;background:navy">Save</button></footer></div>',
    '<div role="dialog"><footer style="display:flex;align-items:center"><button style="height:32px;border:0;background:transparent">Cancel</button><button style="height:32px;border:0;background:navy">Save</button></footer></div>',
  ));

void test('C4 compares top-aligned actions in one row', () =>
  cases(
    'C4 control height',
    '<footer style="display:flex;align-items:start"><button style="height:32px;border:0;background:transparent">Cancel</button><button style="height:36px">Save</button></footer>',
    '<footer style="display:flex;align-items:start"><button style="height:32px;border:0;background:transparent">Cancel</button><button style="height:32px">Save</button></footer>',
  ));

void test('C3 ignores hidden sheet footer variants', async () => {
  const report = await measure(
    '<div role="dialog" data-sheet style="position:absolute;top:200px;height:200px;width:300px"><footer data-phone-sheet-footer hidden><button>Alternate</button></footer><footer data-phone-sheet-footer><button style="height:44px">Continue</button></footer></div>',
    { phone: true },
  );
  assert.deepEqual(report.findings, []);
});

void test('C1 measures the clearance under a title line', () =>
  cases(
    'C1 rule clearance',
    '<h2 style="font:inherit;margin:0;border-bottom:1px solid">New folder</h2>',
    '<h2 style="font:inherit;margin:0;padding-bottom:4px;border-bottom:1px solid">New folder</h2>',
  ));

void test('C8 compares a page title, group heading, and leading control', () => {
  const body = (
    padding: number,
  ) => `<main data-page-column><header data-page-header>
    <h1 style="font:inherit">Tasks</h1></header><section style="padding-left:${padding}px">
    <h3 style="font:inherit">Today</h3><div data-page-row><button>Start</button></div>
    </section></main>`;
  return cases('C8 column alignment', body(10), body(0));
});

void test('C2 catches a shifted field label and an uneven field gap', () => {
  const form = (margin: number) => `<div role="dialog" data-dialog-inset>
    <h2 style="font:inherit;margin:0 0 24px">New folder</h2>
    <div data-form-column style="display:grid;gap:12px">
      <div class="ui-field-group" style="display:grid"><label style="margin-top:${margin}px">Name</label></div>
      <div class="ui-field-group" style="display:grid"><label>Inside</label></div>
    </div></div>`;
  return cases('C2 group spacing', form(30), form(0));
});

void test('C2 reports an overlap between stacked groups', () => {
  const stack = (margin: number) => `<div role="dialog">
    <div data-ui-layout="stack" style="display:grid;gap:16px">
      <section>First</section><section>Second</section><section style="margin-top:${margin}px">Third</section>
    </div></div>`;
  return cases('C2 group spacing', stack(-24), stack(0));
});

void test('C4 compares a key cap with its containing line', () =>
  cases(
    'C4 key cap',
    '<span><kbd style="font:inherit;display:inline-flex;height:26px">Esc</kbd> closes</span>',
    '<span><kbd style="font:inherit;display:inline-flex;height:20px">Esc</kbd> closes</span>',
  ));

void test('C4 checks the Settings section action recipe and size', () => {
  const action = (size: number, border: string) =>
    `<main><button style="height:${size}px;border:${border}"><svg width="12" height="12"><path d="M1 5 H10"/></svg>Add channel</button></main>`;
  return cases('C4 section action', action(32, '0'), action(28, '1px solid'), {
    state: 'settings-notifications',
  });
});

void test('C8 checks the popover start and the page column end', async () => {
  const view = (left: number, panelWidth: number) =>
    `<main class="ui-page-column" style="width:270px"><button style="margin-left:20px" aria-expanded="true" aria-controls="menu">Priority</button></main>
    <div id="menu" role="menu" data-overlay-align="start" style="position:absolute;left:${left}px;top:60px;width:${panelWidth}px">P1</div>`;
  await cases('C8 overlay edge', view(35, 100), view(20, 100), {
    state: 'tasks-composer-priority',
  });
  await cases('C8 overlay edge', view(20, 270), view(20, 100), {
    state: 'tasks-row-menu',
  });
});

void test('C8 requires shared placement for visible overlay panels', async () => {
  const view = (kind: string, marker: string, trigger: boolean) =>
    `${trigger ? '<button style="margin-left:20px" aria-controls="overlay">Choose</button>' : ''}
    <div id="overlay" ${kind} ${marker} style="position:absolute;left:20px;top:60px;width:100px;margin:0">Options</div>
    ${kind === 'popover' ? '<script>document.getElementById("overlay").showPopover()</script>' : ''}`;
  for (const kind of [
    'role="menu"',
    'role="listbox"',
    'popover',
    'role="dialog"',
  ]) {
    const anchored = kind === 'role="dialog"';
    const faulty = await measure(view(kind, '', anchored));
    assert.deepEqual(faulty.findings, [
      {
        rule: 'C8 overlay edge',
        subject: anchored ? 'Choose' : 'Options',
        measurement: 'Overlay does not use the shared recipe',
      },
    ]);
    assert.deepEqual(
      (await measure(view(kind, 'data-overlay-align="start"', anchored)))
        .findings,
      [],
    );
  }
});

void test('C8 checks positioned menus inside a dialog', async () => {
  const result = await measure(
    '<section role="dialog"><div role="menu">Inline choices</div><div role="menu" style="position:absolute;left:32px;top:40px">Popup choices</div></section>',
  );
  assert.deepEqual(
    result.findings.filter(({ rule }) => rule === 'C8 overlay edge'),
    [
      {
        rule: 'C8 overlay edge',
        subject: 'Popup choices',
        measurement: 'Overlay does not use the shared recipe',
      },
    ],
  );
});

void test('C8 checks the selected indicator edge', () => {
  const choice = (gap: number) =>
    `<div role="dialog" aria-label="Repeat"><button aria-pressed="true" style="display:flex;width:200px;padding:0;border:0;justify-content:${gap === 8 ? 'start' : 'space-between'};gap:8px">None<span data-menu-check>✓</span></button></div>`;
  return cases('C8 indicator edge', choice(8), choice(146));
});

void test('C8 checks the same icon column across option rows', () => {
  const choices = (
    inset: number,
  ) => `<div role="dialog" aria-label="Assignee"><div>
    <button data-ui-row="menu" style="display:flex;padding-left:6px"><span class="ui-settings-copy">Me</span></button>
    <button data-ui-row="menu" style="display:flex;padding-left:${inset}px"><span class="ui-settings-copy">Unassigned</span></button>
    </div></div>`;
  return cases('C8 icon column', choices(12), choices(6));
});

void test('C6 compares the public footer columns', () =>
  cases(
    'C6 footer structure',
    '<footer style="font:inherit"><h2 style="font:inherit">Resources</h2><h2 style="font:inherit">Open source</h2></footer>',
    '<footer style="font:inherit"><h2 style="font:inherit">Product</h2><h2 style="font:inherit">Resources</h2><h2 style="font:inherit">Open source</h2></footer>',
    { state: 'public-login' },
  ));

void test('C6 requires the footer on public pages', () =>
  cases(
    'C6 footer structure',
    '<main>Sign in</main>',
    '<footer><h2 style="font:inherit">Product</h2><h2 style="font:inherit">Resources</h2><h2 style="font:inherit">Open source</h2></footer>',
    { state: 'public-login' },
  ));

void test('C7 checks the painted track behind the reminder segments', () => {
  const segment = (
    fill: string,
  ) => `<div role="dialog" aria-label="Add reminder">
    <div style="background:${fill}"><button aria-pressed="false">Before the deadline</button>
    <button aria-pressed="true">At a time</button></div></div>`;
  return cases('C7 segment track', segment('transparent'), segment('gray'));
});

void test('C5 checks the glyphs of different channel options', () => {
  const channels = (
    path: string,
  ) => `<div role="dialog" aria-label="Add channel">
    <div data-ui-row><svg width="12" height="12"><path d="M0 0 H10"/></svg><span>Browser</span></div>
    <div data-ui-row><svg width="12" height="12"><path d="${path}"/></svg><span>ntfy</span></div></div>`;
  return cases('C5 duplicate icon', channels('M0 0 H10'), channels('M0 0 V10'));
});

void test('C5 checks the member avatar fill', () => {
  const avatar = (fill: string) =>
    `<div id="task-line"><span class="rounded-full bg-sample" style="display:inline-block;background:${fill}">A</span></div>`;
  return cases('C5 avatar style', avatar('gray'), avatar('purple'), {
    state: 'tasks-composer-assignee',
  });
});

void test('C10 rejects command roles beside a checked choice in the accessibility tree', async () => {
  const page = await browser.newPage();
  try {
    const snapshot = async (role: string) => {
      await page.setContent(`<div role="menu" aria-label="Workspace">
        <button role="menuitemradio" aria-checked="true">Studio</button>
        <button role="${role}" aria-checked="false">Rename workspace</button></div>`);
      return page.getByRole('menu').ariaSnapshot();
    };
    assert.deepEqual(
      checkCommandRoles(await snapshot('menuitemradio'), [
        'Rename workspace',
      ]).map(({ subject }) => subject),
      ['Rename workspace'],
    );
    assert.deepEqual(
      checkCommandRoles(await snapshot('menuitem'), ['Rename workspace']),
      [],
    );
  } finally {
    await page.close();
  }
});

void test('C10 checks focus-visible after a pointer opens a menu', () => {
  const open = (
    focus: string,
  ) => `<button onmousedown="event.preventDefault()" onclick="menu.hidden=false; ${focus}">Open</button>
    <div id="menu" role="menu" data-overlay-align="start" hidden><button id="item" role="menuitem">Action</button></div>`;
  return cases('C10 pointer focus', open('item.focus()'), open(''), {
    pointerMenu: true,
  });
});

void test('C1 needs four pixels between a row action and its divider', () => {
  const row = (padding: number) =>
    `<div data-task-row style="padding-bottom:${padding}px;border-bottom:1px solid"><button aria-label="Change order of Draft">Order</button></div>`;
  return cases('C1 rule clearance', row(2), row(5));
});

void test('C2 checks the heading gap for a Settings group', () =>
  cases(
    'C2 group spacing',
    '<div class="ui-settings-content"><section aria-label="Topic"><h3 style="font:inherit;margin:0">Topic</h3><p style="margin:0">Rows</p></section></div>',
    '<div class="ui-settings-content"><section aria-label="Topic"><h3 style="font:inherit;margin:0">Topic</h3><p style="margin:8px 0 0">Rows</p></section></div>',
  ));

void test('C2 measures a Settings picker separately from group headings', async () => {
  const result = await measure(
    '<div class="ui-settings-content"><section class="ui-settings-action" aria-label="Picker"><div><h3 style="font:inherit;margin:0">Preview</h3></div><div>Actions</div></section></div>',
  );
  assert.deepEqual(result.findings, []);
});

void test('C4 compares property buttons separately from form actions', async () => {
  const result = await measure(
    '<main><button style="height:32px">Add task</button><button data-button-role="property" style="height:28px">Deadline</button><button data-button-role="property" style="height:28px">Repeat</button></main>',
  );
  assert.deepEqual(result.findings, []);
});
