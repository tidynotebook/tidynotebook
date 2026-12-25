import assert from 'node:assert/strict';
import test from 'node:test';
import { renderMath } from '@tidynotebook/markdown';
import katex from 'katex';
import { latexOf } from './word-math.ts';
import { signOf } from './word-symbols.ts';
import { readXml } from './xml.ts';

const r = (text: string, look = '') =>
  `<m:r><m:rPr>${look}</m:rPr><m:t>${text}</m:t></m:r>`;
const part = (name: string, inner: string) => `<m:${name}>${inner}</m:${name}>`;
const has = (name: string, value: string) => `<m:${name} m:val="${value}"/>`;

const fraction = (type: string, above: string, below: string) =>
  part(
    'f',
    part('fPr', has('type', type)) +
      part('num', r(above)) +
      part('den', r(below)),
  );
const root = part('rad', part('deg', '') + part('e', r('x')));
const sine = part(
  'func',
  part('fName', r('sin', has('sty', 'p'))) + part('e', r('x')),
);

const cases: readonly (readonly [string, string | null])[] = [
  // xy² = 1/2 √3
  [
    r('x') +
      part('sSup', part('e', r('y')) + part('sup', r('2'))) +
      r('=') +
      part('f', part('num', r('1')) + part('den', r('2'))) +
      part(
        'rad',
        part('radPr', has('degHide', '1')) +
          part('deg', '') +
          part('e', r('3')),
      ),
    'xy^2=\\frac{1}{2}\\sqrt{3}',
  ],
  [part('rad', part('deg', r('3')) + part('e', r('x'))), '\\sqrt[{3}]{x}'],
  [
    part(
      'sSubSup',
      part('e', r('x')) + part('sub', r('i+1')) + part('sup', r('n')),
    ),
    'x_{i+1}^n',
  ],
  [
    part(
      'nary',
      part('naryPr', has('chr', '∑') + has('limLoc', 'undOvr')) +
        part('sub', r('i=1')) +
        part('sup', r('n')) +
        part('e', r('i')),
    ),
    '\\sum\\limits_{i=1}^n{i}',
  ],
  [
    part(
      'nary',
      part('naryPr', has('subHide', '1') + has('supHide', '1')) +
        part('e', r('x')),
    ),
    '\\int{x}',
  ],
  [
    part(
      'd',
      part('dPr', has('begChr', '{') + has('endChr', '')) +
        part(
          'e',
          part('eqArr', part('e', r('x&amp;, a')) + part('e', r('y&amp;, b'))),
        ),
    ),
    '\\left\\{\\begin{array}{l}x,\\ a\\\\ y,\\ b\\end{array}\\right.',
  ],
  [
    part('d', part('e', r('a')) + part('e', r('b'))),
    '\\left(a\\middle\\vert b\\right)',
  ],
  [
    part('func', part('fName', r('sin', has('sty', 'p'))) + part('e', r('θ'))),
    '\\operatorname{sin}{θ}',
  ],
  [
    part(
      'func',
      part(
        'fName',
        part(
          'limLow',
          part('e', r('lim', has('sty', 'p'))) + part('lim', r('n→∞')),
        ),
      ) + part('e', r('a')),
    ),
    '\\underset{n→∞}{\\mathrm{lim}}{a}',
  ],
  [
    part(
      'm',
      part('mr', part('e', r('a')) + part('e', r('b'))) +
        part('mr', part('e', r('c')) + part('e', r('d'))),
    ),
    '\\begin{matrix}a&b\\\\ c&d\\end{matrix}',
  ],
  [
    part('acc', part('accPr', has('chr', '\u20d7')) + part('e', r('v'))),
    '\\overrightarrow{v}',
  ],
  [
    r('R', has('scr', 'double-struck')) + r(' if 5% ', '<m:nor/>'),
    '\\mathbb{R}\\text{ if 5\\% }',
  ],
  [r('{a}_b#$\\ '), '\\{a\\}\\_b\\#\\$\\backslash'],
  [part('phant', part('e', r('x'))), null],
  [part('nary', part('naryPr', has('chr', 'Q')) + part('e', r('x'))), null],
  // 2 ½, which is not 21/2
  [r('2') + fraction('skw', '1', '2'), '2\\frac{1}{2}'],
  [fraction('lin', 'a+b', 'c+d'), '\\frac{a+b}{c+d}'],
  [fraction('noBar', 'n', 'k'), '\\genfrac{}{}{0pt}{}{n}{k}'],
  [
    part('sSup', part('e', r('y')) + part('sup', r('2'))) +
      r('′') +
      r('+f') +
      r('′'),
    "y^2{}'+f'",
  ],
  [r('x'.repeat(2001)), null],
  [root.repeat(101), null],
  [sine.repeat(34), null],
];

await test('an equation has a LaTeX form that the app can show', async () => {
  for (const [xml, latex] of cases) {
    const formula = latexOf(await readXml(part('oMath', xml)));
    assert.equal(formula, latex);
    if (formula === null) continue;
    katex.renderToString(formula, { throwOnError: true, strict: 'error' });
    renderMath(formula, false);
  }
  for (const most of ['x'.repeat(2000), root.repeat(100), sine.repeat(33)]) {
    const xml = most.startsWith('<') ? most : r(most);
    const formula = latexOf(await readXml(part('oMath', xml)));
    renderMath(formula ?? assert.fail(), true);
  }
});

await test('the signs of the symbol fonts have their characters', () => {
  const signs = (font: string, codes: readonly string[]) =>
    codes.map((code) => signOf(font, code)).join('');
  assert.equal(
    signs('Symbol', [
      'F061',
      '77',
      'F0A3',
      'F0B4',
      'F0C6',
      'F0D6',
      'F0E5',
      'F0F1',
      'F0F2',
    ]),
    'αω≤×∅√∑⟩∫',
  );
  assert.equal(
    signs('Wingdings', [
      'F04A',
      'F069',
      'F08B',
      'F095',
      'F0E0',
      'F0F0',
      'F0FC',
    ]),
    '☺♓⓿❿→⇨✓',
  );
  assert.equal(signs('Wingdings 2', ['F050', 'F052', 'F0A3']), '✓☑☐');
  for (const [font, code] of [
    ['Symbol', 'F0E6'],
    ['Webdings', 'F0FF'],
    ['Wingdings', ''],
    ['Arial', 'D800'],
    ['Arial', 'F0E0'],
  ] as const)
    assert.equal(signOf(font, code), null);
});
