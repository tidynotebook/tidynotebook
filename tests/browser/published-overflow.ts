import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  configureClient,
  createFile,
  createPublishedLink,
  createWorkspace,
  deleteWorkspace,
  finalizeAttachment,
  uploadAttachment,
} from '@tidynotebook/api-client';
import sharp from 'sharp';
import { firstSave } from '../integration/support/documents.ts';
import { data, signIn } from './account-fixture.ts';
import {
  linkedFormulaLine,
  linkedMathPath,
  nextLinkPath,
  shortFormulaLine,
  shortMathStaysOnOneLine,
} from './inline-math-cases.ts';

const origin = process.env.BROWSER_TEST_ORIGIN ?? 'http://localhost:3000';
const output = process.env.PUBLISHED_OVERFLOW_OUTPUT;
const session = `published-overflow-${process.pid}`;
const token = 'LongUnbrokenExample'.repeat(10);
const url = `https://example.com/${token}`;
const columns = Array.from({ length: 18 }, (_, index) => `Field ${index + 1}`);
const row = (cells: string[]) => `| ${cells.join(' | ')} |`;
const quoteDepth = 24;
const scrollRegions = [
  'pre[data-frontmatter]',
  'p > strong + .notes-math-inline',
  '.notes-math-display',
  'figure.notes-code > pre',
  '.notes-table-scroll',
  'pre[data-diagram]:not([hidden])',
];
const text = [
  `---\nlayout: ${token}\n---`,
  '# Published note layout',
  token,
  `<${url}>`,
  shortFormulaLine,
  linkedFormulaLine,
  `[Next link](${nextLinkPath})`,
  String.raw`**Inline formula** $\text{${token}}$ in a sentence.`,
  '`' + token + '`',
  `## ${token}`,
  `- ${token}`,
  `> ${token}`,
  `> [!NOTE]\n> ${token}`,
  '> '.repeat(quoteDepth) + token,
  Array.from(
    { length: 21 },
    (_, depth) =>
      '  '.repeat(depth) +
      (depth === 20 ? `- [x] ${token}` : `- Level ${depth + 1}`),
  ).join('\n'),
  '$$\n' + String.raw`\smash[t]{\rule{50em}{8em}} + \frac{1}{2}` + '\n$$',
  '```text\n' + token + '\n```',
  [
    row(columns),
    row(columns.map(() => '---')),
    row(columns.map((name, index) => (index === 0 ? token : name))),
  ].join('\n'),
  '![Wide synthetic image](attachments/wide.png)',
  '```mermaid\nflowchart LR\nA[Start] --> B[Plan] --> C[Review] --> D[Finish]\n```',
  '```mermaid\n' + token.repeat(110) + '\n```',
  'See the footnote.[^layout]',
  `[^layout]: ${token}`,
].join('\n\n');

function browser(...args: string[]): string {
  return execFileSync('agent-browser', ['--session', session, ...args], {
    encoding: 'utf8',
    timeout: 15_000,
  }).trim();
}

function layoutProblems(
  width: number,
  quoteDepth: number,
  scrollRegions: string[],
): string[] {
  const problems: string[] = [];
  const article = document.querySelector('main article');
  if (article === null) return ['Published article is missing.'];
  const bounds = article.getBoundingClientRect();
  const insideArticle = (box: DOMRect) =>
    box.left >= bounds.left - 1 && box.right <= bounds.right + 1;

  for (const selector of [
    ':scope > p:first-of-type',
    ':scope > p > a',
    ':scope > p > code',
    'h2',
    'li',
    'blockquote:not(.notes-alert) > p',
    '.notes-alert > p:not(.notes-alert-title)',
    'blockquote '.repeat(quoteDepth) + 'p',
    'li.task-list-item',
    '.footnotes li > p',
  ]) {
    const element = article.querySelector(selector);
    if (element === null) {
      problems.push(`Missing ${selector}.`);
      continue;
    }
    const range = document.createRange();
    range.selectNodeContents(element);
    const lines = Array.from(range.getClientRects());
    if (lines.length < 2 || !lines.every(insideArticle))
      problems.push(`Text in ${selector} does not wrap inside the article.`);
  }

  const task = article.querySelector('li.task-list-item');
  if (task === null || !task.matches('ul '.repeat(21) + 'li')) {
    problems.push('The task is missing from the deepest list.');
  } else {
    const checkbox = task.querySelector('input[type="checkbox"]:checked');
    if (checkbox === null || !insideArticle(checkbox.getBoundingClientRect()))
      problems.push('The nested task marker is outside the article.');
  }

  for (const selector of scrollRegions) {
    const region = article.querySelector(selector);
    if (region === null) {
      problems.push(`Missing ${selector}.`);
      continue;
    }
    const regionBounds = region.getBoundingClientRect();
    if (region.matches('.notes-math')) {
      const formula = region.querySelector('.katex-html .katex-base');
      if (
        formula === null ||
        formula.getBoundingClientRect().left < regionBounds.left - 1
      )
        problems.push(`The start of ${selector} cannot be reached.`);
    }
    if (region.matches('.notes-math-display')) {
      const rule = region.querySelector('.katex-rule')?.getBoundingClientRect();
      if (
        !rule ||
        rule.height < 100 ||
        rule.top < regionBounds.top ||
        rule.bottom > regionBounds.bottom
      )
        problems.push('The tall part of the formula is clipped.');
    }
    if (
      !insideArticle(regionBounds) ||
      region.scrollWidth <= region.clientWidth
    )
      problems.push(`Cannot scroll ${selector} inside the article.`);
  }

  const image = article.querySelector('img');
  if (
    image === null ||
    image.naturalWidth <= bounds.width ||
    !insideArticle(image.getBoundingClientRect())
  )
    problems.push('The wide image does not fit inside the article.');
  const diagram = article.querySelector('[data-diagram-scroll]');
  if (diagram === null || !insideArticle(diagram.getBoundingClientRect()))
    problems.push('The diagram does not fit inside the article.');

  if (innerWidth !== width)
    problems.push(`Viewport width is ${innerWidth} px. Expected ${width} px.`);
  const { scrollWidth, clientWidth } = document.documentElement;
  if (scrollWidth > clientWidth)
    problems.push(
      `Page width is ${scrollWidth} px, with ${clientWidth} px available.`,
    );
  return problems;
}

function keyboardProblems(): string[] {
  const problems: string[] = [];
  for (const [index, selector] of scrollRegions.entries()) {
    if (index === 1) {
      for (const href of [url, linkedMathPath, nextLinkPath]) {
        browser('press', 'Tab');
        if (
          browser(
            'eval',
            `document.activeElement.getAttribute('href') === ${JSON.stringify(href)}`,
          ) !== 'true'
        )
          problems.push(`Tab did not reach the link to ${href}.`);
      }
    }
    const focused = `document.activeElement.matches(${JSON.stringify(selector)})`;
    browser('press', 'Tab');
    // A link or a control can stand between two scroll areas.
    for (
      let step = 0;
      index > 1 && step < 3 && browser('eval', focused) !== 'true';
      step++
    )
      browser('press', 'Tab');
    const namedRegion =
      `${focused} && document.activeElement.getAttribute('role') === 'region' && ` +
      `Boolean(document.activeElement.getAttribute('aria-label'))`;
    if (browser('eval', namedRegion) !== 'true') {
      problems.push(`Tab did not reach a named region for ${selector}.`);
      continue;
    }
    browser('press', 'ArrowRight');
    browser(
      'wait',
      '--fn',
      `${focused} && document.activeElement.scrollLeft > 0 && scrollX === 0`,
      '--timeout',
      '2000',
    );
  }
  return problems;
}

configureClient(origin, undefined);
const headers = await signIn(origin);
const { workspaceId } = data(
  await createWorkspace({ headers, body: { name: 'Published overflow test' } }),
);
const path = { workspaceId };
const ids = () => ({
  revisionId: randomUUID(),
  mutationId: randomUUID(),
  deviceId: 'published-overflow-test',
});
try {
  const bytes = await sharp({
    create: { width: 1600, height: 150, channels: 3, background: '#507790' },
  })
    .png()
    .toBuffer();
  const image = data(
    await uploadAttachment({
      headers,
      path,
      body: { file: new File([bytes], 'wide.png', { type: 'image/png' }) },
    }),
  );
  data(
    await finalizeAttachment({
      headers,
      path: { ...path, objectId: image.objectId },
      body: {
        fileId: randomUUID(),
        path: 'attachments/wide.png',
        digest: image.digest,
        ...ids(),
      },
    }),
  );
  const fileId = randomUUID();
  data(
    await createFile({
      headers,
      path,
      body: {
        fileId,
        path: 'Layout.md',
        document: firstSave(text),
        ...ids(),
      },
    }),
  );
  const publication = data(
    await createPublishedLink({
      headers,
      path,
      body: { scope: { kind: 'note', fileId } },
    }),
  );
  if (output) mkdirSync(output, { recursive: true });
  const failures: string[] = [];
  for (const width of [360, 390, 768, 1440]) {
    browser('set', 'viewport', String(width), '900');
    browser('open', new URL(`/published/${publication.token}`, origin).href);
    browser('wait', 'main article', '--timeout', '10000');
    browser(
      'eval',
      'document.querySelector("main article img").loading = "eager"',
    );
    browser(
      'wait',
      '--fn',
      'document.querySelector("main article img")?.naturalWidth > 0',
      '--timeout',
      '10000',
    );
    browser(
      'wait',
      '--fn',
      'document.querySelector("[data-diagram-action]:enabled") !== null',
      '--timeout',
      '10000',
    );
    browser('eval', 'document.fonts.ready.then(() => true)');
    if (output)
      browser('screenshot', resolve(output, `published-${width}.png`));
    const problems: unknown = JSON.parse(
      browser(
        'eval',
        `(${layoutProblems.toString()})(${width}, ${quoteDepth}, ${JSON.stringify(scrollRegions)})`,
      ),
    );
    assert.ok(
      Array.isArray(problems) &&
        problems.every((problem: unknown) => typeof problem === 'string'),
      'The browser did not return layout problems as strings.',
    );
    if (
      browser(
        'eval',
        `(${shortMathStaysOnOneLine.toString()})(document.querySelector('main article p > .notes-math-inline'))`,
      ) !== 'true'
    )
      problems.push(
        'Short inline math did not stay on one line outside the tab order.',
      );
    if (
      browser(
        'eval',
        `(() => {
      const link = document.querySelector(${JSON.stringify(`a[href="${linkedMathPath}"]`)});
      const formula = link?.querySelector('.notes-math-inline');
      return formula !== null && formula !== undefined && !formula.hasAttribute('tabindex') &&
        getComputedStyle(formula).overflowX === 'visible' && link.scrollWidth > link.clientWidth;
    })()`,
      ) !== 'true'
    )
      problems.push('The link did not own the scroll area of its formula.');
    problems.push(...keyboardProblems());
    if (problems.length === 0) process.stdout.write(`PASS ${width} px\n`);
    failures.push(...problems.map((problem) => `${width} px: ${problem}`));
  }
  assert.deepEqual(failures, []);
} finally {
  try {
    browser('close');
  } finally {
    const result = await deleteWorkspace({ headers, path });
    assert.equal(result.error, undefined, JSON.stringify(result.error));
  }
}
