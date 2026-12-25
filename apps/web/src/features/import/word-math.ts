/** The LaTeX of the equations of Word, which a note writes between dollars. */
import { mathLimits } from '@tidynotebook/markdown';
import { switched } from './word-styles.ts';
import { childOf, elementsIn, textOf, type XmlElement } from './xml.ts';

/** A part of an equation that has no sure form in LaTeX. */
class NoFormError extends Error {}

/** The commands, where an operator counts for each of its three steps. */
const commandsIn = (latex: string) =>
  (latex.match(/\\[a-zA-Z]+/g)?.length ?? 0) +
  2 * (latex.match(/\\operatorname/g)?.length ?? 0);

/** Signs that LaTeX reads as an instruction, or that a note reads. */
const inMath: Readonly<Record<string, string>> = {
  '\\': '\\backslash ',
  '{': '\\{',
  '}': '\\}',
  $: '\\$',
  '&': '\\&',
  '#': '\\#',
  '%': '\\%',
  _: '\\_',
  '~': '\\sim ',
  '|': '\\vert ',
  '‖': '\\Vert ',
  '√': '\\surd ',
  '−': '-',
  '′': "'",
  '″': "''",
  ' ': '\\ ',
  '\u2061': '',
  '\u2062': '',
  '\u2063': '',
  '\u200b': '',
};

const inWords: Readonly<Record<string, string>> = {
  ...inMath,
  '\\': '\\textbackslash ',
  '~': '\\textasciitilde ',
  '|': '\\textbar ',
  ' ': ' ',
};

const special = /[\\{}$&#%_~|‖√−′″\s\u2061-\u2063\u200b^]/gu;

function escaped(text: string, signs: Readonly<Record<string, string>>) {
  return text.replace(special, (sign) => {
    const form = signs[/\s/.test(sign) ? ' ' : sign];
    if (form === undefined) throw new NoFormError();
    return form;
  });
}

const braced = (latex: string) =>
  /^[\p{L}\d]$/u.test(latex) ? latex : `{${latex}}`;

/** What the properties of a part say, such as the sign of a sum. */
function property(element: XmlElement, name: string): string | undefined {
  const found = childOf(childOf(element, `${element.name}Pr`), name);
  return found === undefined
    ? undefined
    : (found.attributes.get('m:val') ?? '');
}

const isOn = (value: string | undefined) =>
  value !== undefined && !/^(?:0|off|false)$/.test(value);

/** The first word of each name that Word gives to an alphabet. */
const alphabets: Readonly<Record<string, string>> = {
  double: 'mathbb',
  script: 'mathcal',
  fraktur: 'mathfrak',
  sans: 'mathsf',
  monospace: 'mathtt',
};
const weights: Readonly<Record<string, string>> = {
  p: 'mathrm',
  b: 'mathbf',
  bi: 'boldsymbol',
};

function run(element: XmlElement): string {
  if (switched(childOf(element, 'w:rPr'), 'w:vanish') === true) return '';
  let text = '';
  for (const part of elementsIn(element))
    if (part.name === 'm:t') text += textOf(part);
    else if (!/^(?:[mw]:rPr|w:lastRenderedPageBreak)$/.test(part.name))
      throw new NoFormError();
  if (text.length > mathLimits.maxSourceChars) throw new NoFormError();
  const look = childOf(element, 'm:rPr');
  const value = (name: string) => childOf(look, name)?.attributes.get('m:val');
  const words = childOf(look, 'm:nor');
  if (words !== undefined && isOn(words.attributes.get('m:val') ?? ''))
    return text === '' ? '' : `\\text{${escaped(text, inWords)}}`;
  const latex = escaped(text, inMath);
  if (!/[\p{L}\d]/u.test(text)) return latex;
  const alphabet = alphabets[(value('m:scr') ?? '').replace(/-.*/, '')];
  const weight = weights[value('m:sty') ?? ''];
  if (alphabet !== undefined) return `\\${alphabet}{${latex}}`;
  return weight === undefined || (weight === 'mathrm' && !/\p{L}/u.test(text))
    ? latex
    : `\\${weight}{${latex}}`;
}

const sums: Readonly<Record<string, string>> = {
  '∑': 'sum',
  '∏': 'prod',
  '∐': 'coprod',
  '∫': 'int',
  '∬': 'iint',
  '∭': 'iiint',
  '∮': 'oint',
  '∯': 'oiint',
  '∰': 'oiiint',
  '⋃': 'bigcup',
  '⋂': 'bigcap',
  '⋁': 'bigvee',
  '⋀': 'bigwedge',
  '⨁': 'bigoplus',
  '⨂': 'bigotimes',
  '⨀': 'bigodot',
};

const accents: Readonly<Record<string, string>> = {
  '\u0300': 'grave',
  '\u0301': 'acute',
  '\u0302': 'widehat',
  '\u0303': 'widetilde',
  '\u0304': 'overline',
  '\u0305': 'overline',
  '\u00af': 'overline',
  '\u0306': 'breve',
  '\u0307': 'dot',
  '\u0308': 'ddot',
  '\u030c': 'check',
  '\u0332': 'underline',
  '\u20d6': 'overleftarrow',
  '\u20d7': 'overrightarrow',
  '\u20db': 'dddot',
  '\u20e1': 'overleftrightarrow',
};

const brackets: Readonly<Record<string, string>> = {
  '': '.',
  '(': '(',
  ')': ')',
  '[': '[',
  ']': ']',
  '{': '\\{',
  '}': '\\}',
  '|': '\\vert ',
  '‖': '\\Vert ',
  '⟨': '\\langle ',
  '⟩': '\\rangle ',
  '〈': '\\langle ',
  '〉': '\\rangle ',
  '⌊': '\\lfloor ',
  '⌋': '\\rfloor ',
  '⌈': '\\lceil ',
  '⌉': '\\rceil ',
};

function known(forms: Readonly<Record<string, string>>, sign: string): string {
  const form = Object.hasOwn(forms, sign) ? forms[sign] : undefined;
  if (form === undefined) throw new NoFormError();
  return form;
}

const part = (element: XmlElement, name: string) => row(childOf(element, name));

/** A small part below or above, unless it is empty. */
const script = (sign: string, latex: string) =>
  latex === '' ? '' : `${sign}${braced(latex)}`;

/** On one line, 2 before 1/2 looks like 21/2, so each fraction has a bar. */
function fraction(element: XmlElement): string {
  const sign =
    property(element, 'm:type') === 'noBar' ? 'genfrac{}{}{0pt}{}' : 'frac';
  return `\\${sign}{${part(element, 'm:num')}}{${part(element, 'm:den')}}`;
}

function root(element: XmlElement): string {
  const degree = isOn(property(element, 'm:degHide'))
    ? ''
    : part(element, 'm:deg');
  return `\\sqrt${degree === '' ? '' : `[{${degree}}]`}{${part(element, 'm:e')}}`;
}

function sum(element: XmlElement): string {
  const sign = known(sums, property(element, 'm:chr') ?? '∫');
  const place = property(element, 'm:limLoc');
  const below = isOn(property(element, 'm:subHide'))
    ? ''
    : part(element, 'm:sub');
  const above = isOn(property(element, 'm:supHide'))
    ? ''
    : part(element, 'm:sup');
  const limits =
    below + above === '' || place === undefined
      ? ''
      : place === 'undOvr'
        ? '\\limits'
        : '\\nolimits';
  return `\\${sign}${limits}${script('_', below)}${script('^', above)}{${part(element, 'm:e')}}`;
}

function inBrackets(element: XmlElement): string {
  const start = known(brackets, property(element, 'm:begChr') ?? '(');
  const end = known(brackets, property(element, 'm:endChr') ?? ')');
  const sign = property(element, 'm:sepChr') ?? '|';
  const between = sign === '|' ? '\\middle\\vert ' : escaped(sign, inMath);
  const parts = elementsIn(element).filter(({ name }) => name === 'm:e');
  return `\\left${start}${parts.map(row).join(between)}\\right${end}`;
}

/** Rows of cells, or rows of one cell each. */
const rows = (
  lines: readonly (readonly string[])[],
  kind: string,
  columns = '',
) =>
  `\\begin{${kind}}${columns}${lines.map((line) => line.join('&')).join('\\\\ ')}\\end{${kind}}`;

const cellsIn = (element: XmlElement) =>
  elementsIn(element)
    .filter(({ name }) => name === 'm:e')
    .map(row);

const forms: Readonly<Record<string, (element: XmlElement) => string>> = {
  'm:r': run,
  'm:oMath': row,
  'w:ins': row,
  'w:moveTo': row,
  'm:box': (element) => part(element, 'm:e'),
  'm:sSup': (element) =>
    `${braced(part(element, 'm:e'))}^${braced(part(element, 'm:sup'))}`,
  'm:sSub': (element) =>
    `${braced(part(element, 'm:e'))}_${braced(part(element, 'm:sub'))}`,
  'm:sSubSup': (element) =>
    `${braced(part(element, 'm:e'))}_${braced(part(element, 'm:sub'))}^${braced(part(element, 'm:sup'))}`,
  'm:sPre': (element) =>
    `{}_${braced(part(element, 'm:sub'))}^${braced(part(element, 'm:sup'))}{${part(element, 'm:e')}}`,
  'm:f': fraction,
  'm:rad': root,
  'm:nary': sum,
  'm:d': inBrackets,
  'm:func': (element) =>
    `${part(element, 'm:fName').replace(/^\\mathrm\{([^{}]*)\}$/, '\\operatorname{$1}')}{${part(element, 'm:e')}}`,
  'm:acc': (element) =>
    `\\${known(accents, property(element, 'm:chr') ?? '\u0302')}{${part(element, 'm:e')}}`,
  'm:bar': (element) =>
    `\\${property(element, 'm:pos') === 'top' ? 'overline' : 'underline'}{${part(element, 'm:e')}}`,
  'm:groupChr': (element) =>
    `\\${known({ '⏟': 'underbrace', '⏞': 'overbrace' }, property(element, 'm:chr') ?? '⏟')}{${part(element, 'm:e')}}`,
  'm:limLow': (element) =>
    `\\underset{${part(element, 'm:lim')}}{${part(element, 'm:e')}}`,
  'm:limUpp': (element) =>
    `\\overset{${part(element, 'm:lim')}}{${part(element, 'm:e')}}`,
  'm:m': (element) =>
    rows(
      elementsIn(element)
        .filter(({ name }) => name === 'm:mr')
        .map(cellsIn),
      'matrix',
    ),
  // An ampersand is the place where the lines of Word stand under each other.
  'm:eqArr': (element) =>
    rows(
      cellsIn(element).map((line) => [line.replaceAll('\\&', '')]),
      'array',
      '{l}',
    ),
};

/** Parts with no sign of their own, and text that was deleted. */
const unseen =
  /^(?:[mw]:\w+Pr|w:(?:del|moveFrom|proofErr|bookmark(?:Start|End)|commentRange(?:Start|End)|(?:moveFrom|moveTo)Range(?:Start|End)))$/;

function row(element: XmlElement | undefined): string {
  let latex = '';
  let before = 'm:r';
  for (const child of elementsIn(element)) {
    if (unseen.test(child.name)) continue;
    const form = Object.hasOwn(forms, child.name)
      ? forms[child.name]
      : undefined;
    if (form === undefined) throw new NoFormError();
    const next = form(child);
    // A prime is a power, and LaTeX refuses a power after a power.
    latex += next.startsWith("'") && before !== 'm:r' ? `{}${next}` : next;
    before = child.name;
    if (latex.length > mathLimits.maxSourceChars) throw new NoFormError();
  }
  return latex;
}

/** The LaTeX of an equation, or `null` for one that a note cannot write. */
export function latexOf(element: XmlElement): string | null {
  try {
    const latex = row(element).replace(/^(?:\\ |\s)+|(?:\\ |\s)+$/g, '');
    return commandsIn(latex) > mathLimits.maxMacros ? null : latex;
  } catch (error) {
    if (error instanceof NoFormError) return null;
    throw error;
  }
}
