/** Short parts of a note that show an AI app how to correct a failed match. */

const maxHints = 40;
const maxHintUnits = 160;
const maxHintsUnits = 2000;

/** Removes the marks of a heading, so `## Plan ##` and `Plan` are one name. */
export function headingName(line: string): string {
  return (line.split(/[\r\n]/, 1)[0] ?? '')
    .replace(/^\s{0,3}#{1,6}(?=\s|$)/, '')
    .replace(/\s#+\s*$/, '')
    .trim()
    .toLowerCase();
}

function cut(text: string): string {
  const points = Array.from(text.trim());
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

const wordsOf = (text: string): Set<string> =>
  new Set(text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);

/** The lines that share at least half of the words of a missing text. */
export function closestLines(source: string, missing: string): string[] {
  const wanted = wordsOf(missing.trim().split(/[\r\n]/, 1)[0] ?? '');
  if (wanted.size === 0) return [];
  return source
    .split(/\r\n|[\r\n]/)
    .map((line) => {
      const words = wordsOf(line);
      const shared = [...wanted].filter((word) => words.has(word)).length;
      return { line, share: shared / Math.max(wanted.size, words.size) };
    })
    .filter(({ share }) => share >= 0.5)
    .sort((left, right) => right.share - left.share)
    .slice(0, 3)
    .map(({ line }) => line);
}

/** The complete lines that hold a repeated text. */
export function linesWith(source: string, text: string): string[] {
  return source.split(/\r\n|[\r\n]/).filter((line) => line.includes(text));
}
