import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  linkedMathPath,
  nextLinkPath,
  shortMathStaysOnOneLine,
} from './inline-math-cases.ts';

const origin = process.env.BROWSER_TEST_ORIGIN ?? 'http://127.0.0.1:3019';
const session = `inline-math-${process.pid}`;
function browser(...args: string[]): string {
  return execFileSync('agent-browser', ['--session', session, ...args], {
    encoding: 'utf8',
    timeout: 15_000,
  }).trim();
}

const wide = {
  editor: '#editor .cm-line:last-child .notes-math-inline',
  preview: '#preview p:last-child > .notes-math-inline',
};

function checkWidths(width: number, scrolls: boolean): void {
  browser('set', 'viewport', String(width), '900');
  for (const [surface, selector] of Object.entries(wide)) {
    const formula = `document.querySelector(${JSON.stringify(selector)})`;
    browser(
      'wait',
      '--fn',
      `(() => {
        const formula = ${formula};
        return formula !== null && (formula.scrollWidth > formula.clientWidth) === ${scrolls}
          && formula.hasAttribute('tabindex') === ${scrolls}
          && getComputedStyle(formula).display === 'inline-block';
      })()`,
      '--timeout',
      '5000',
    );
    assert.equal(
      browser(
        'eval',
        `(${shortMathStaysOnOneLine.toString()})(document.querySelector('#${surface} .notes-math-inline'))`,
      ),
      'true',
      `The short formula must stay inline in the ${surface}.`,
    );
  }
  assert.equal(
    browser(
      'eval',
      `(() => {
      const editor = document.querySelector('#editor .cm-scroller');
      const preview = document.querySelector('#preview [aria-label="Template preview"]');
      const page = document.documentElement;
      return innerWidth === ${width} && [editor, preview, page].every(node => node.scrollWidth === node.clientWidth);
    })()`,
    ),
    'true',
    `The note surfaces must fit at ${width} px.`,
  );
}

try {
  browser('set', 'viewport', '360', '900');
  browser(
    'open',
    new URL('/tests/browser/fixtures/inline-math.html', origin).href,
  );
  browser(
    'wait',
    '[aria-label="Template preview"][aria-busy="false"]',
    '--timeout',
    '10000',
  );
  browser('eval', 'document.fonts.ready.then(() => true)');
  checkWidths(360, true);
  const linked = `#preview a[href="${linkedMathPath}"]`;
  assert.equal(
    browser(
      'eval',
      `(() => {
      const link = document.querySelector(${JSON.stringify(linked)});
      const formula = link?.querySelector('.notes-math-inline');
      return formula && !formula.hasAttribute('tabindex') && !formula.hasAttribute('role') &&
        getComputedStyle(formula).overflowX === 'visible' && link.scrollWidth > link.clientWidth;
    })()`,
    ),
    'true',
    'The link must own its formula scroll area.',
  );
  for (const selector of [
    linked,
    `#preview a[href="${nextLinkPath}"]`,
    wide.preview,
    '#editor .cm-content',
    wide.editor,
  ]) {
    browser('press', 'Tab');
    assert.equal(
      browser(
        'eval',
        `document.activeElement.matches(${JSON.stringify(selector)})`,
      ),
      'true',
      `Tab must reach ${selector}.`,
    );
    if (
      selector === linked ||
      selector === wide.preview ||
      selector === wide.editor
    ) {
      browser('press', 'ArrowRight');
      browser(
        'wait',
        '--fn',
        'document.activeElement.scrollLeft > 0 && scrollX === 0',
        '--timeout',
        '2000',
      );
    }
  }
  checkWidths(1000, false);
  checkWidths(360, true);
  process.stdout.write(
    'PASS editor and template inline math, resize, and tab order\n',
  );
} finally {
  browser('close');
}
