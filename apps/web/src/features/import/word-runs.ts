/** The HTML of the runs of a paragraph, with no more signs than a note holds. */
import { inlineMarks, markdownLimits } from '@tidynotebook/markdown';
import type { RunMark } from './word-styles.ts';
import { XmlSizeError } from './xml.ts';

export type Run = {
  readonly html: string;
  readonly marks: ReadonlySet<RunMark>;
  readonly link: string | undefined;
};

export const escapedHtml = (text: string) =>
  text
    .replace(/[\ue000-\ue003]/g, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('"', '&quot;');

export const markOrder: readonly RunMark[] = [
  'strong',
  'em',
  'del',
  'u',
  'mark',
  'code',
];

/** Runs that stand together and have one look become one element. */
function grouped<T>(
  runs: readonly Run[],
  look: (run: Run) => T,
  write: (runs: readonly Run[], look: T) => string,
): string {
  let html = '';
  let from = 0;
  for (let at = 1; at <= runs.length; at += 1) {
    const [first, next] = [runs[from], runs[at]];
    if (first === undefined) break;
    if (next !== undefined && look(next) === look(first)) continue;
    html += write(runs.slice(from, at), look(first));
    from = at;
  }
  return html;
}

function markedHtml(
  runs: readonly Run[],
  [mark, ...rest]: readonly RunMark[],
): string {
  if (mark === undefined) return runs.map(({ html }) => html).join('');
  return grouped(
    runs,
    (run) => run.marks.has(mark),
    (part, on) =>
      on
        ? `<${mark}>${markedHtml(part, rest)}</${mark}>`
        : markedHtml(part, rest),
  );
}

const runsHtml = (runs: readonly Run[], marks: readonly RunMark[]) =>
  grouped(
    runs,
    (run) => run.link,
    (part, link) =>
      link === undefined
        ? markedHtml(part, marks)
        : `<a href="${escapedHtml(link)}">${markedHtml(part, marks)}</a>`,
  );

/** The most signs of a paragraph, a heading or a cell. */
export const maxSigns = markdownLimits.maxBlockMarks;

/** The signs that the Markdown of this HTML has. */
export function signsIn(html: string, equations: readonly string[]): number {
  let signs = 0;
  for (const [found, number, code] of html.matchAll(
    /<(?:strong|em|del|u|mark|a|img)\b|\ue000|\ue002(\d+)|<code>([^]*?)<\/code>|\]/g,
  ))
    if (number !== undefined)
      signs += 2 + inlineMarks(equations[Number(number) - 1] ?? '');
    else if (code !== undefined)
      signs += code.match(/[*_~[\]$]|&lt;|==/g)?.length ?? 0;
    else
      signs +=
        found === ']' ? 1 : found === '<strong' || found === '<del' ? 4 : 2;
  return signs;
}

/** The time to write a paragraph grows with the square of these signs. */
const maxEscapes = 20_000;

/** The HTML with the most styles that fit, or `undefined` if none do. */
function fittingHtml(
  runs: readonly Run[],
  marks: readonly RunMark[],
  room: number,
  equations: readonly string[],
): string | undefined {
  for (const styles of [marks, ['code'] as const, []]) {
    const html = runsHtml(runs, styles);
    if ((html.match(/[*_~[\]$`|\\=]/g)?.length ?? 0) > maxEscapes)
      throw new XmlSizeError('A paragraph has too many signs.');
    if (signsIn(html, equations) <= room) return html;
  }
  return undefined;
}

/** The runs as one paragraph, or as more where one would have too many signs. */
export function paragraphsOf(
  runs: readonly Run[],
  equations: readonly string[],
): readonly string[] {
  const whole = fittingHtml(runs, markOrder, maxSigns, equations);
  if (whole !== undefined) return [whole];
  const signsOf = (run: Run) => signsIn(runsHtml([run], markOrder), equations);
  const paragraphs: Run[][] = [[]];
  let room = maxSigns;
  const add = (run: Run, signs: number) => {
    if (signs > room) {
      paragraphs.push([]);
      room = maxSigns;
    }
    paragraphs.at(-1)?.push(run);
    room -= signs;
  };
  for (const run of runs) {
    const signs = signsOf(run);
    if (signs <= maxSigns || run.html.startsWith('<')) add(run, signs);
    else
      for (const html of run.html.split(/(?<=\])/)) {
        const piece = { ...run, html, marks: new Set<RunMark>() };
        add(piece, signsOf(piece));
      }
  }
  return paragraphs
    .map((part) => runsHtml(part, markOrder))
    .filter((html) => html.trim() !== '');
}

/** What a heading or a cell loses, because it cannot become more blocks. */
type Lost = 'some equations' | 'some links';

/** The words of a run, and words for the parts that need signs. */
function inWords(run: Run, lose: (what: Lost) => void): Run {
  if (run.link !== undefined) lose('some links');
  if (run.html.includes('\ue002')) lose('some equations');
  const html = run.html
    .replace(/\ue000(\d+)\ue001/g, ' (note $1)')
    .replace(/\ue002\d+\ue003/g, '(Equation left out)')
    .replace(/<img\b[^>]*>/g, '(Image left out)')
    .replace(/<\/?em>/g, '');
  return { html, marks: new Set(), link: undefined };
}

/** The runs as one block. Words stand for what has too many signs. */
export function blockOf(
  runs: readonly Run[],
  marks: readonly RunMark[],
  room: number,
  equations: readonly string[],
  lose: (what: Lost) => void,
): string {
  const whole = fittingHtml(runs, marks, room, equations);
  if (whole !== undefined) return whole;
  let left = room;
  const fitting = runs.map((run) => {
    const signs = signsIn(runsHtml([run], []), equations);
    if (signs > left) return inWords(run, lose);
    left -= signs;
    return run;
  });
  return runsHtml(fitting, []);
}
