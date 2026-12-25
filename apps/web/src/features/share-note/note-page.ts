/**
 * The HTML file of one note.
 *
 * The file holds all that it shows. Its policy lets a browser run no script
 * and ask no server, so a person can open it in private and without a network.
 */

/** The name and the value of each colour of a theme. */
export type Colours = readonly (readonly [string, string])[];

const policy =
  "default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";

function escaped(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

/** The colours that the styles name, for a light and for a dark device. */
function coloursFor(css: string, light: Colours, dark: Colours): string {
  const names = new Set(css.match(/--notes-[\w-]+/g));
  const used = (colours: Colours): string =>
    colours
      .filter(([name]) => names.has(name))
      .map(([name, value]) => `${name}:${value}`)
      .join(';');
  return `:root{color-scheme:light dark;${used(light)}}@media screen and (prefers-color-scheme:dark){:root{${used(dark)}}}`;
}

const wordsOf = (html: string): string =>
  html
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** Whether the note starts with its own name as a heading. */
function startsWithName(body: string, name: string): boolean {
  const heading = /^\s*<h1\b[^>]*>([\s\S]*?)<\/h1>/.exec(body)?.[1];
  return (
    heading !== undefined &&
    wordsOf(heading).toLowerCase() === wordsOf(escaped(name)).toLowerCase()
  );
}

export function notePage({
  name,
  body,
  css,
  look,
  light,
  dark,
}: {
  readonly name: string;
  readonly body: string;
  readonly css: string;
  /** The classes of the three elements that this file writes. */
  readonly look: Readonly<Record<'body' | 'note' | 'name', string>>;
  readonly light: Colours;
  readonly dark: Colours;
}): string {
  const heading = startsWithName(body, name)
    ? ''
    : `<h1 class="${look.name}">${escaped(name)}</h1>\n`;
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${escaped(name)}</title>
<style>${coloursFor(css, light, dark)}
${css}</style>
</head>
<body class="${look.body}">
<main dir="auto" class="${look.note}">
${heading}${body}
</main>
</body>
</html>
`;
}
