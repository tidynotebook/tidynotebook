/** The characters behind the symbol fonts that Word uses. */

/** The Symbol font from 0x20 on. A space is a sign that text does not have. */
const symbolFont =
  ' !∀#∃%&∋()∗+,−./0123456789:;<=>?≅ΑΒΧΔΕΦΓΗΙϑΚΛΜΝΟΠΘΡΣΤΥςΩΞΨΖ[∴]⊥_ αβχδεφγηιϕκλμνοπθρστυϖωξψζ{|}∼' +
  ' '.repeat(33) +
  '€ϒ′≤⁄∞ƒ♣♦♥♠↔←↑→↓°±″≥×∝∂•÷≠≡≈…  ↵ℵℑℜ℘⊗⊕∅∩∪⊃⊇⊄⊂⊆∈∉∠∇®©™∏√⋅¬∧∨⇔⇐⇑⇒⇓◊⟨®©™∑           ⟩∫';

/** The common signs of the other fonts: a first code, then the signs. */
const pictureFonts: Readonly<
  Record<string, readonly (readonly [number, string])[]>
> = {
  wingdings: [
    [0x22, '✂'],
    [0x28, '☎✆✉'],
    [0x36, '⌛'],
    [0x3f, '✍'],
    [0x41, '✌👌👍👎☜☞☝☟✋☺😐☹💣☠⚐'],
    [0x51, '✈☼💧❄'],
    [0x58, '✠✡☪☯ॐ☸♈♉♊♋♌♍♎♏♐♑♒♓'],
    [0x6c, '●❍■☐'],
    [0x71, '❑❒⬧⧫◆❖⬥☒'],
    [0x7d, '❝❞'],
    [0x80, '⓪①②③④⑤⑥⑦⑧⑨⑩⓿❶❷❸❹❺❻❼❽❾❿'],
    [0x9e, '·•'],
    [0xa1, '○'],
    [0xa4, '◉◎'],
    [0xa7, '▪☐'],
    [0xaa, '✦★✶✴✹'],
    [0xb5, '✪✰'],
    [0xd8, '➢'],
    [0xdc, '➲'],
    [0xdf, '←→↑↓↖↗↙↘←→↑↓↖↗↙↘⇦⇨⇧⇩'],
    [0xfb, '✗✓☒☑'],
  ],
  'wingdings 2': [
    [0x4f, '✗✓☒☑☒☒'],
    [0xa3, '☐'],
  ],
  webdings: [[0x61, '✓']],
};

function signsOf(font: string): ReadonlyMap<number, string> | undefined {
  if (font === 'symbol')
    return new Map(
      Array.from(symbolFont, (sign, at) => [at + 0x20, sign] as const).filter(
        ([code, sign]) => code === 0x20 || sign !== ' ',
      ),
    );
  const ranges = pictureFonts[font];
  return (
    ranges &&
    new Map([
      [0x20, ' '],
      ...ranges.flatMap(([first, signs]) =>
        Array.from(signs, (sign, at) => [first + at, sign] as const),
      ),
    ])
  );
}

const known = new Map<string, ReadonlyMap<number, string> | undefined>();

/** The signs of a font, or `undefined` for a font of letters. */
function fontOf(name: string): ReadonlyMap<number, string> | undefined {
  const font = name.toLowerCase();
  if (font !== 'symbol' && !Object.hasOwn(pictureFonts, font)) return undefined;
  const signs = known.get(font) ?? signsOf(font);
  known.set(font, signs);
  return signs;
}

/** Word moves the codes of a symbol font to this private place. */
const isMoved = (code: number) => code >= 0xf020 && code <= 0xf0ff;

/**
 * The words of a run in this font. A sign that has no character is `null`. The
 * letters of all other fonts stay as they are.
 */
export function wordsInFont(
  text: string,
  name: string,
): readonly (string | null)[] {
  const signs = fontOf(name);
  if (signs === undefined) return [text];
  const words: (string | null)[] = [];
  let line = '';
  for (const letter of text) {
    const code = letter.codePointAt(0) ?? 0;
    const sign =
      isMoved(code) || (code >= 0x20 && code <= 0xff)
        ? signs.get(code & 0xff)
        : letter;
    if (sign !== undefined) {
      line += sign;
      continue;
    }
    words.push(line, null);
    line = '';
  }
  return [...words, line];
}

/** The character of a `w:sym` element, or `null` for one that has none. */
export function signOf(font: string, hex: string): string | null {
  const code = /^[\da-f]{1,6}$/i.test(hex) ? parseInt(hex, 16) : 0;
  if (code < 0x20 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff))
    return null;
  const signs = fontOf(font);
  if (signs !== undefined && (isMoved(code) || code <= 0xff))
    return signs.get(code & 0xff) ?? null;
  return code >= 0xe000 && code <= 0xf8ff ? null : String.fromCodePoint(code);
}

const plain = '0123456789+-−=()aeinox';
const raised = '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁻⁼⁽⁾ᵃᵉⁱⁿᵒˣ';
const lowered = '₀₁₂₃₄₅₆₇₈₉₊₋₋₌₍₎ₐₑᵢₙₒₓ';

/** Raised words that say the same on the line. */
const trade: Readonly<Record<string, string>> = { TM: '™', SM: '℠' };
const ordinal = /^(?:st|nd|rd|th|er|re|nde|[eè]me|ère)$/i;

/**
 * Raised or lowered words, which Markdown does not have. Some characters have a
 * small form. For the others a sign says that 10 with a raised 5.2 is not 105.2.
 */
export function smallWords(
  words: string,
  isRaised: boolean,
  before: string,
): string {
  const core = words.trim();
  const touches =
    /[\p{L}\p{N})\]\ue003]$/u.test(before) && words.startsWith(core);
  if (isRaised && Object.hasOwn(trade, core))
    return words.replace(core, trade[core] ?? core);
  if (!touches && /\p{L}/u.test(core)) return words;
  const places = Array.from(core, (letter) => plain.indexOf(letter));
  if (!places.includes(-1)) {
    const forms = Array.from(isRaised ? raised : lowered);
    return words.replace(core, places.map((at) => forms[at]).join(''));
  }
  const isPlain =
    !touches ||
    !/[\p{L}\p{N}]/u.test(core) ||
    /^[([].*[)\]]$/.test(core) ||
    (isRaised && /\d$/.test(before) && ordinal.test(core));
  return isPlain
    ? words
    : words.replace(core, () => `${isRaised ? '^' : '_'}(${core})`);
}
