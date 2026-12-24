/** Short parts of a note that show an AI app how to correct a failed match. */

const maxHints = 40;
const maxHintUnits = 160;
const maxHintsUnits = 2000;

/**
 * Removes the marks of a heading, so `## Plan ##` and `Plan` are one name.
 * A heading with text on more than one line has no such name.
 */
export function headingName(heading: string): string | null {
  const line = heading.replace(/(?:\r\n|[\r\n])[ \t]*(?:=+|-+)[ \t]*$/, '');
  if (/[\r\n]/.test(line)) return null;
  const name = line
    .replace(/^\s{0,3}#{1,6}(?=\s|$)/, '')
    .replace(/\s#+\s*$/, '')
    .trim()
    .toLowerCase();
  return name === '' ? null : name;
}

function cut(text: string): string {
  const points = Array.from(text.trim().slice(0, 2 * maxHintUnits + 2));
  return points.length > maxHintUnits
    ? `${points.slice(0, maxHintUnits).join('')}...`
    : points.join('');
}

/** A bounded list, with the number of items that it leaves out. */
export function hintList(items: readonly string[]): string {
  const shown: string[] = [];
  let units = 0;
  for (const item of items.slice(0, maxHints)) {
    const hint = JSON.stringify(cut(item));
    if (units + hint.length > maxHintsUnits) break;
    units += hint.length;
    shown.push(hint);
  }
  const rest = items.length - shown.length;
  return `${shown.join(', ')}${rest === 0 ? '' : ` and ${String(rest)} more`}`;
}

const maxLineWords = 32;
const maxClosestLines = 3;
export const maxComparedParts = 20_000;
export const maxComparedUnits = 256 * 1024;

/** The words that the comparison read, and the units of text that it saw. */
export type HintWork = { parts: number; units: number };

function firstWords(text: string): Set<string> {
  const line =
    text
      .trimStart()
      .slice(0, 2000)
      .split(/[\r\n]/, 1)[0] ?? '';
  const words = line.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  return new Set(words.slice(0, maxLineWords));
}

/**
 * The lines that share at least half of the words of a missing text. The work
 * has a limit, so a long note shows the closest lines of its first part.
 */
export function closestLines(
  source: string,
  missing: string,
  work: HintWork = { parts: 0, units: 0 },
): string[] {
  const wanted = firstWords(missing);
  if (wanted.size === 0) return [];
  const part = source.slice(0, maxComparedUnits);
  work.units += part.length;
  const best: { line: string; share: number }[] = [];
  const words = new Set<string>();
  let shared = 0;
  let start = 0;
  function endLine(end: number): void {
    const share = shared / Math.max(wanted.size, words.size);
    if (share >= 0.5 && share > (best[maxClosestLines - 1]?.share ?? 0)) {
      best.push({ line: part.slice(start, end), share });
      best.sort((left, right) => right.share - left.share);
      best.length = Math.min(best.length, maxClosestLines);
    }
    words.clear();
    shared = 0;
  }
  for (const { 0: found, index } of part.matchAll(/[\p{L}\p{N}]+|[\r\n]/gu)) {
    if (work.parts >= maxComparedParts) return best.map(({ line }) => line);
    work.parts += 1;
    if (found === '\n' || found === '\r') {
      endLine(index);
      start = index + 1;
    } else if (words.size < maxLineWords) {
      const word = found.toLowerCase();
      if (!words.has(word) && wanted.has(word)) shared += 1;
      words.add(word);
    }
  }
  if (part.length === source.length) endLine(part.length);
  return best.map(({ line }) => line);
}

/** The first complete lines that hold a repeated text. */
export function linesWith(source: string, text: string, max: number): string[] {
  if (/[\r\n]/.test(text)) return [];
  const lines: string[] = [];
  const breaks = /[\r\n]/g;
  let from = 0;
  while (lines.length < max) {
    const at = source.indexOf(text, from);
    if (at < 0) break;
    const start =
      Math.max(source.lastIndexOf('\n', at), source.lastIndexOf('\r', at)) + 1;
    breaks.lastIndex = at + text.length;
    from = breaks.exec(source)?.index ?? source.length;
    lines.push(source.slice(start, from));
  }
  return lines;
}
