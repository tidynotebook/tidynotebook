/**
 * Builds the proof of one pull request as a single HTML page and publishes it
 * as the pull request artifact `proof`.
 *
 * GitHub shows the page in a sandboxed frame that blocks `<script>` elements
 * and every request to another host, and it refuses a page of 16 MiB or more.
 * So the page holds its images and videos as data, and it needs no script.
 *
 * The file has no dependency outside this directory, because other
 * repositories run it from a checkout with no installed packages.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, resolve } from 'node:path';
import process from 'node:process';
import { stripVTControlCharacters } from 'node:util';
import { record } from '../workspace.mjs';

export const artifactName = 'proof';
export const maximumBytes = 16 * 1024 * 1024 - 1;

/** The title of each type of change. */
export const changeTypes = {
  look: 'Look of the UI',
  flow: 'UI flow',
  fix: 'Bug fix',
  api: 'API, query, auth or command',
  sync: 'Sync or offline',
  performance: 'Performance',
  migration: 'Migration',
  none: 'No change of behavior',
};

/** The label of each thing that one evidence file can show. */
const shownTitles = {
  before: 'Before',
  after: 'After',
  start: 'Start',
  action: 'Action',
  result: 'Result',
  flow: 'Full flow',
  stored: 'Stored result, second view',
  base: 'Base',
  branch: 'Branch',
};

const viewTitles = {
  phone: 'Phone width',
  desktop: 'Desktop width',
  schema: 'Schema',
  rows: 'Row counts',
};

const mediaTypes = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.webm': 'video/webm',
  '.mp4': 'video/mp4',
};

/** @typedef {keyof typeof changeTypes} ChangeType */
/** @typedef {keyof typeof shownTitles} Shown */
/** @typedef {keyof typeof viewTitles} View */
/**
 * @typedef {object} Evidence
 * @property {Shown} shows
 * @property {View | undefined} view
 * @property {'image' | 'video' | 'text' | 'absent'} kind
 * @property {string} content A data address, raw text, or the reason that
 *   nothing exists.
 * @property {string | undefined} caption
 * @property {string | undefined} command
 * @property {string | undefined} value
 */
/** @typedef {{ type: ChangeType; claim: string; evidence: Evidence[] }} Claim */
/**
 * @typedef {object} Proof
 * @property {ChangeType} type
 * @property {string | undefined} statement
 * @property {Claim[]} claims
 * @property {string[]} notVerified
 */
/** @typedef {{ url: string; title: string; commit: string; date: string }} PullRequest */

export const help = `Usage: node tools/local/proof.mjs <pull request URL> <manifest.json> [--out <page.html>]

Checks the manifest, builds one HTML page, and publishes it as the artifact
"${artifactName}" on the head commit of the pull request. A second run replaces the first.
Run it again after each push, because GitHub hides an artifact of an old commit.
--out writes the page to a file and does not publish it.
The command needs an authenticated gh. An artifact of a public repository is
public: keep secrets and private data out of the files.

Manifest:
{
  "type": "flow",
  "claims": [
    {
      "claim": "A renamed note keeps its new name.",
      "stores": true,
      "evidence": [
        { "shows": "flow", "file": "rename.webm", "caption": "Rename from the tree" },
        { "shows": "stored", "file": "row.txt", "command": "psql -c 'select title from notes'" }
      ]
    }
  ],
  "notVerified": ["Safari on iOS"]
}

type         The main type of the change. At least one claim must have it.
claims       One entry for each behavior that the reviewer must believe.
  claim      One sentence.
  type       Optional. The type of this claim, when it is not the main type.
  stores     true or false. Necessary for flow, fix, api and sync. When it is
             true, add evidence that shows "stored": the view after a reload,
             a second read, or the row.
  evidence   The files. Each entry has "shows" and "file", and can have:
    caption  One line about the file.
    command  The command that wrote the file. Necessary for each text file.
    view     "phone" or "desktop" for look, "schema" or "rows" for migration.
    value    The measured number with its unit, for performance.
    absent   In place of "file", only with "shows": "before": the reason that
             no earlier state exists, for example "The screen is new."
notVerified  What you did not check. Necessary, and [] when nothing is left.
statement    Only for none: why the behavior stays the same. none has no claims.

Types and the evidence that each claim must show:
  look         "before" and "after" images, at view "phone" and view "desktop".
  flow         "flow" as a video, or "start", "action" and "result".
  fix          "base" with the failure and "branch" with the correct result,
               from the same command when they are text.
  api          "result" as the raw output of "command", for an API, a query,
               auth or a command line tool.
  sync         "flow" as a video, or "start", "action" and "result".
  performance  "before" and "after" as raw output of the same command, each
               with "value". The number must be in the file.
  migration    "before" and "after" as raw output, at view "schema" and "rows".
  none         "statement" only: a refactor, a dependency or a text change.

Files: paths are relative to the manifest. Images are PNG, JPEG, GIF or WebP.
Videos are WebM or MP4. Every other file is raw UTF-8 text: terminal output, a
response body, a log, a query result. Do not write a summary into a file.
The page must be smaller than 16 MiB, so all files together can hold about
11 MB. To make a video smaller: ffmpeg -i in.webm -crf 45 -b:v 0 -r 15 out.webm
`;

/**
 * @template {object} Table
 * @param {Table} table
 * @param {unknown} key
 * @returns {key is keyof Table}
 */
function isKey(table, key) {
  return typeof key === 'string' && Object.hasOwn(table, key);
}

/** @param {unknown} value @returns {string | undefined} */
function text(value) {
  return typeof value === 'string' && value.trim() !== ''
    ? value.trim()
    : undefined;
}

/** @param {object} table */
const choices = (table) =>
  Object.keys(table)
    .map((key) => `"${key}"`)
    .join(', ');

/**
 * Raw output without the escape sequences and control characters of a
 * terminal.
 *
 * @param {string} value
 */
export function plainText(value) {
  return Array.from(stripVTControlCharacters(value).replaceAll('\r\n', '\n'))
    .filter(
      (character) =>
        character === '\n' ||
        character === '\t' ||
        (character >= ' ' && character !== '\u007f'),
    )
    .join('');
}

/**
 * Reads one evidence entry. It adds each problem to the list, and returns
 * undefined when the entry cannot be used.
 *
 * @param {unknown} input
 * @param {string} at
 * @param {(file: string) => Buffer} read
 * @param {string[]} problems
 * @returns {Evidence | undefined}
 */
function readEvidence(input, at, read, problems) {
  if (typeof input === 'string') {
    problems.push(
      `${at}: a sentence is not evidence. Add an object with "shows" and "file".`,
    );
    return undefined;
  }
  const entry = record(input);
  const known = [
    'shows',
    'file',
    'caption',
    'command',
    'view',
    'value',
    'absent',
  ];
  for (const key of Object.keys(entry))
    if (!known.includes(key))
      problems.push(
        `${at}: "${key}" is not known. Put raw output in a "file".`,
      );
  const { shows, view } = entry;
  if (!isKey(shownTitles, shows)) {
    problems.push(`${at}: add "shows" with one of ${choices(shownTitles)}.`);
    return undefined;
  }
  if (view !== undefined && !isKey(viewTitles, view)) {
    problems.push(`${at}: "view" must be one of ${choices(viewTitles)}.`);
    return undefined;
  }
  const common = {
    shows,
    view,
    caption: text(entry.caption),
    command: text(entry.command),
    value: text(entry.value),
  };
  const absent = text(entry.absent);
  if (absent !== undefined) {
    if (shows === 'before' && entry.file === undefined)
      return { ...common, kind: 'absent', content: absent };
    problems.push(
      `${at}: "absent" is only for "shows": "before" with no "file". Add the file.`,
    );
    return undefined;
  }
  const file = text(entry.file);
  if (file === undefined) {
    problems.push(`${at}: add "file" with a captured file or raw output.`);
    return undefined;
  }
  /** @type {Buffer} */
  let bytes;
  try {
    bytes = read(file);
  } catch {
    problems.push(
      `${at}: the file "${file}" cannot be read. Capture it first.`,
    );
    return undefined;
  }
  if (bytes.length === 0) {
    problems.push(`${at}: the file "${file}" is empty. Capture it again.`);
    return undefined;
  }
  const extension = extname(file).toLowerCase();
  if (isKey(mediaTypes, extension)) {
    const media = mediaTypes[extension];
    return {
      ...common,
      kind: media.startsWith('image/') ? 'image' : 'video',
      content: `data:${media};base64,${bytes.toString('base64')}`,
    };
  }
  if (extension === '.md' || extension === '.mdx') {
    problems.push(
      `${at}: "${file}" is a written summary. Add the raw output of the command.`,
    );
    return undefined;
  }
  /** @type {string} */
  let raw;
  try {
    raw = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    problems.push(
      `${at}: "${file}" is not an image, a video or UTF-8 text. Convert it.`,
    );
    return undefined;
  }
  if (common.command === undefined)
    problems.push(
      `${at}: add "command" with the command that wrote "${file}".`,
    );
  return { ...common, kind: 'text', content: plainText(raw) };
}

/**
 * The evidence that a claim does not have, as instructions to add it.
 *
 * @param {ChangeType} type
 * @param {readonly Evidence[]} evidence
 * @returns {string[]}
 */
function missingEvidence(type, evidence) {
  /** @type {string[]} */
  const missing = [];
  /** @param {Shown} shows @param {View} [view] */
  const find = (shows, view) =>
    evidence.find(
      (item) =>
        item.shows === shows && (view === undefined || item.view === view),
    );
  /**
   * @param {readonly [Shown, Shown]} pair
   * @param {Evidence['kind']} kind
   * @param {View} [view]
   */
  const needPair = (pair, kind, view) => {
    const items = pair.map((shows) => {
      const item = find(shows, view);
      const at = view === undefined ? '' : ` at "view": "${view}"`;
      if (item === undefined)
        missing.push(`add evidence that shows "${shows}"${at}`);
      else if (item.kind !== kind && item.kind !== 'absent')
        missing.push(
          `the evidence that shows "${shows}"${at} must be ${kind === 'text' ? 'raw text output' : 'an image'}`,
        );
      return item;
    });
    const [first, second] = items;
    if (first?.kind !== 'text' || second?.kind !== 'text') return undefined;
    if (first.command !== second.command)
      missing.push(
        `"${pair[0]}" and "${pair[1]}" must come from the same "command"`,
      );
    return { first, second };
  };
  if (type === 'look')
    for (const view of /** @type {const} */ (['phone', 'desktop']))
      needPair(['before', 'after'], 'image', view);
  if (type === 'flow' || type === 'sync') {
    const flow = find('flow');
    if (flow !== undefined && flow.kind !== 'video')
      missing.push('the evidence that shows "flow" must be a video');
    if (flow === undefined)
      for (const shows of /** @type {const} */ (['start', 'action', 'result']))
        if (find(shows) === undefined)
          missing.push(
            `add evidence that shows "${shows}", or a video that shows "flow"`,
          );
  }
  if (type === 'fix') {
    const kind = find('base')?.kind ?? find('branch')?.kind ?? 'text';
    const runs = needPair(['base', 'branch'], kind);
    if (runs !== undefined && runs.first.content === runs.second.content)
      missing.push(
        '"base" and "branch" have the same output, so the failure is not shown',
      );
  }
  if (type === 'api' && find('result')?.kind !== 'text')
    missing.push(
      'add evidence that shows "result" with the raw output and its "command"',
    );
  if (type === 'performance') {
    const runs = needPair(['before', 'after'], 'text');
    for (const run of runs === undefined ? [] : [runs.first, runs.second]) {
      const number = /\d[\d.,]*/.exec(run.value ?? '')?.[0];
      if (number === undefined)
        missing.push(`add "value" with the number to the "${run.shows}" run`);
      else if (!run.content.includes(number))
        missing.push(
          `the number ${number} is not in the raw output of the "${run.shows}" run`,
        );
    }
    if (find('before')?.kind === 'absent')
      missing.push('"before" must be a measured run, not "absent"');
  }
  if (type === 'migration')
    for (const view of /** @type {const} */ (['schema', 'rows']))
      needPair(['before', 'after'], 'text', view);
  return missing;
}

/**
 * Reads a manifest and its files, and refuses a proof that does not prove.
 *
 * @param {unknown} input
 * @param {(file: string) => Buffer} read
 * @returns {{ proof: Proof; problems: string[] }}
 */
export function readProof(input, read) {
  const manifest = record(input);
  /** @type {string[]} */
  const problems = [];
  for (const key of Object.keys(manifest))
    if (!['type', 'claims', 'notVerified', 'statement'].includes(key))
      problems.push(`"${key}" is not known.`);
  /** @type {ChangeType} */
  let type = 'none';
  if (isKey(changeTypes, manifest.type)) type = manifest.type;
  else problems.push(`Add "type" with one of ${choices(changeTypes)}.`);

  const notVerified = Array.isArray(manifest.notVerified)
    ? manifest.notVerified.map(text).filter((item) => item !== undefined)
    : [];
  if (
    !Array.isArray(manifest.notVerified) ||
    notVerified.length !== manifest.notVerified.length
  )
    problems.push(
      'Add "notVerified" with a list of sentences. Use [] when nothing is left.',
    );

  const statement = text(manifest.statement);
  const inputs = Array.isArray(manifest.claims) ? manifest.claims : [];
  /** @type {Claim[]} */
  const claims = [];
  if (manifest.type === 'none') {
    if (statement === undefined)
      problems.push(
        'Add "statement" with the reason that the behavior stays the same.',
      );
    if (inputs.length > 0)
      problems.push(
        'A change of type "none" has no claims. Use the type of the changed behavior.',
      );
  } else {
    if (statement !== undefined)
      problems.push('"statement" is only for "none". Write a claim instead.');
    if (inputs.length === 0)
      problems.push('Add "claims" with one entry for each changed behavior.');
    for (const [index, input_] of inputs.entries()) {
      const entry = record(input_);
      const at = `claims[${index}]`;
      for (const key of Object.keys(entry))
        if (!['claim', 'type', 'stores', 'evidence'].includes(key))
          problems.push(`${at}: "${key}" is not known.`);
      const claim = text(entry.claim);
      if (claim === undefined)
        problems.push(`${at}: add "claim" with one sentence.`);
      let claimType = type;
      if (isKey(changeTypes, entry.type) && entry.type !== 'none')
        claimType = entry.type;
      else if (entry.type !== undefined)
        problems.push(`${at}: "type" must be a type of changed behavior.`);
      const entries = Array.isArray(entry.evidence) ? entry.evidence : [];
      if (entries.length === 0) {
        problems.push(
          `${at}: a sentence alone is not evidence. Add "evidence" with files.`,
        );
        continue;
      }
      const count = problems.length;
      const evidence = entries
        .map((item, position) =>
          readEvidence(item, `${at}.evidence[${position}]`, read, problems),
        )
        .filter((item) => item !== undefined);
      if (problems.length === count)
        for (const missing of missingEvidence(claimType, evidence))
          problems.push(`${at} (${claimType}): ${missing}.`);
      const asks = ['flow', 'fix', 'api', 'sync'].includes(claimType);
      if (
        typeof entry.stores !== 'boolean' &&
        (asks || entry.stores !== undefined)
      )
        problems.push(
          `${at}: add "stores" with true when the change stores data, or false.`,
        );
      if (
        entry.stores === true &&
        !evidence.some((item) => item.shows === 'stored')
      )
        problems.push(
          `${at}: add evidence that shows "stored": the view after a reload, a second read, or the row.`,
        );
      claims.push({ type: claimType, claim: claim ?? '', evidence });
    }
    if (claims.length > 0 && !claims.some((claim) => claim.type === type))
      problems.push(`Add a claim of the main type "${type}".`);
  }
  return { proof: { type, statement, claims, notVerified }, problems };
}

/** @param {string} value */
function escape(value) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

const styles = `
:root { color-scheme: light dark; --page: #fff; --ink: #1f2328; --soft: #59636e;
  --line: #d1d9e0; --fill: #f6f8fa; --mark: #0969da; --gap: #9a6700; }
@media (prefers-color-scheme: dark) { :root { --page: #0d1117; --ink: #f0f6fc;
  --soft: #9198a1; --line: #3d444d; --fill: #151b23; --mark: #4493f8; --gap: #d29922; } }
* { box-sizing: border-box; }
body { margin: 0 auto; max-width: 76rem; padding: 1.25rem; background: var(--page);
  color: var(--ink); font: 15px/1.5 system-ui, sans-serif; overflow-wrap: anywhere; }
h1 { font-size: 1.35rem; line-height: 1.3; margin: 0 0 .25rem; }
h2 { font-size: 1.1rem; line-height: 1.4; margin: 0 0 .75rem; }
p { margin: 0; }
a { color: var(--mark); }
code, pre { font: 12.5px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace; }
.facts, figcaption, .type { color: var(--soft); font-size: .875rem; }
.facts span { white-space: nowrap; margin-right: 1rem; }
section { border-top: 1px solid var(--line); margin-top: 1.5rem; padding-top: 1.25rem; }
h3 { font-size: .875rem; font-weight: 600; margin: 1rem 0 .5rem; }
.row { display: grid; gap: 1rem; margin-bottom: 1rem; align-items: start;
  grid-template-columns: repeat(var(--columns), minmax(0, 1fr)); }
.phone { grid-template-columns: repeat(var(--columns), minmax(0, 390px)); }
figure { margin: 0; min-width: 0; }
figcaption { margin-bottom: .375rem; }
figcaption b { color: var(--ink); }
img, video { display: block; max-width: 100%; height: auto; border: 1px solid var(--line);
  border-radius: 6px; background: var(--fill); }
video { width: 100%; max-height: 80vh; }
label input { position: absolute; opacity: 0; }
label img { cursor: zoom-in; }
label input:focus-visible + img { outline: 2px solid var(--mark); outline-offset: 2px; }
label input:checked + img { cursor: zoom-out; }
figure:has(input:checked) { grid-column: 1 / -1; }
.phone:has(input:checked) { grid-template-columns: minmax(0, 1fr); }
details { border: 1px solid var(--line); border-radius: 6px; }
summary { cursor: pointer; padding: .375rem .75rem; background: var(--fill); border-radius: 6px; }
pre { margin: 0; padding: .75rem; overflow: auto; max-height: 32rem; border-top: 1px solid var(--line); }
.value { font-size: 1.5rem; line-height: 1.3; font-weight: 600; color: var(--ink); }
.absent { border: 1px dashed var(--line); border-radius: 6px; padding: 1rem; color: var(--soft); }
.open h2 { color: var(--gap); }
ul { margin: 0; padding-left: 1.25rem; }
@media (max-width: 40rem) { .row:not(.phone) { grid-template-columns: minmax(0, 1fr); } }
`;

/** Raw text of at most this many lines is open when the page opens. */
const openLines = 30;

/** @param {Evidence} item @param {string} claim */
function renderEvidence(item, claim) {
  const title = shownTitles[item.shows];
  const caption = `<figcaption><b>${title}</b>${item.caption === undefined ? '' : ` ${escape(item.caption)}`}</figcaption>`;
  const value =
    item.value === undefined
      ? ''
      : `<p class="value">${escape(item.value)}</p>`;
  const label = escape(`${title}: ${item.caption ?? claim}`);
  let body = '';
  if (item.kind === 'absent')
    body = `<p class="absent">${escape(item.content)}</p>`;
  else if (item.kind === 'image')
    body = `<label><input type="checkbox" aria-label="Enlarge ${label}"><img src="${item.content}" alt="${label}"></label>`;
  else if (item.kind === 'video')
    body = `<video src="${item.content}" controls muted loop playsinline preload="auto" aria-label="${label}"></video>`;
  else {
    const lines = item.content.trimEnd().split('\n').length;
    body = `<details${lines <= openLines ? ' open' : ''}><summary><code>${escape(item.command ?? '')}</code> (${lines} ${lines === 1 ? 'line' : 'lines'})</summary><pre tabindex="0">${escape(item.content)}</pre></details>`;
  }
  return `<figure>${caption}${value}${body}</figure>`;
}

/** @param {Claim} claim @param {ChangeType} main */
function renderClaim(claim, main) {
  /** @type {Map<string, Evidence[]>} */
  const groups = new Map();
  for (const item of claim.evidence) {
    const paired = ['before', 'after', 'base', 'branch'].includes(item.shows);
    const steps = ['start', 'action', 'result'].includes(item.shows);
    const form = item.kind === 'text' ? 'text' : 'media';
    const part = paired ? 'pair' : steps ? `steps ${form}` : item.shows;
    const key = `${item.view ?? ''} ${part}`;
    groups.set(key, [...(groups.get(key) ?? []), item]);
  }
  const rows = [...groups.values()].map((items) => {
    const view = items[0]?.view;
    const columns =
      items.length === 1 && view !== 'phone' ? 1 : Math.min(items.length, 3);
    return `${view === undefined ? '' : `<h3>${viewTitles[view]}</h3>`}<div class="row${view === 'phone' ? ' phone' : ''}" style="--columns: ${columns}">${items.map((item) => renderEvidence(item, claim.claim)).join('')}</div>`;
  });
  const type =
    claim.type === main ? '' : `<p class="type">${changeTypes[claim.type]}</p>`;
  return `<section>${type}<h2>${escape(claim.claim)}</h2>${rows.join('')}</section>`;
}

/**
 * The page. Its policy allows no script and no request, also outside GitHub.
 *
 * @param {Proof} proof
 * @param {PullRequest} pull
 */
export function renderPage(proof, pull) {
  const open = proof.notVerified.length;
  const facts = [
    changeTypes[proof.type],
    `Commit <code>${escape(pull.commit.slice(0, 12))}</code>`,
    escape(pull.date),
    `${proof.claims.length} ${proof.claims.length === 1 ? 'claim' : 'claims'}`,
    `${open} not verified`,
  ];
  const statement =
    proof.statement === undefined
      ? ''
      : `<section><h2>No change of behavior</h2><p>${escape(proof.statement)}</p></section>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; media-src data:; style-src 'unsafe-inline'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Proof: ${escape(pull.title)}</title>
<style>${styles}</style>
</head>
<body>
<header>
<h1><a href="${escape(pull.url)}" target="_blank" rel="noreferrer">${escape(pull.title)}</a></h1>
<p class="facts">${facts.map((fact) => `<span>${fact}</span>`).join('')}</p>
</header>
<main>
${statement}${proof.claims.map((claim) => renderClaim(claim, proof.type)).join('\n')}
<section${open > 0 ? ' class="open"' : ''}><h2>Not verified</h2>${
    open === 0
      ? '<p>Nothing is left to verify.</p>'
      : `<ul>${proof.notVerified.map((item) => `<li>${escape(item)}</li>`).join('')}</ul>`
  }</section>
</main>
</body>
</html>
`;
}

/** @param {string} url */
export function pullRequestPath(url) {
  const match =
    /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)(?:[/?#].*)?$/.exec(
      url,
    );
  if (match === null)
    throw new Error(
      `"${url}" is not a pull request. Give an address such as https://github.com/owner/name/pull/1.`,
    );
  return `repos/${match[1]}/${match[2]}/pulls/${match[3]}`;
}

/** @param {string} page @param {readonly string[]} files */
function checkSize(page, files) {
  const size = Buffer.byteLength(page);
  if (size > maximumBytes)
    throw new Error(
      `The page is ${(size / 1e6).toFixed(1)} MB and the limit is ${(maximumBytes / 1e6).toFixed(1)} MB. Make the largest of these files smaller: ${files.join(', ')}.`,
    );
}

/**
 * @typedef {object} Options
 * @property {(args: readonly string[], input?: string) => string} gh
 * @property {(line: string) => void} print
 * @property {() => Date} now
 */

/**
 * @param {readonly string[]} args
 * @param {Options} options
 */
export function main(args, { gh, print, now }) {
  if (args.includes('--help') || args.includes('-h')) {
    print(help);
    return 0;
  }
  const [url, manifestFile, option, out] = args;
  if (
    url === undefined ||
    manifestFile === undefined ||
    ![2, 4].includes(args.length) ||
    (option !== undefined && option !== '--out')
  )
    throw new Error(help);
  const path = pullRequestPath(url);
  const directory = dirname(resolve(manifestFile));
  /** @type {Map<string, number>} */
  const sizes = new Map();
  const { proof, problems } = readProof(
    JSON.parse(readFileSync(manifestFile, 'utf8')),
    (file) => {
      const bytes = readFileSync(resolve(directory, file));
      sizes.set(file, bytes.length);
      return bytes;
    },
  );
  if (problems.length > 0)
    throw new Error(
      `The proof is not complete:\n${problems.map((problem) => `  ${problem}`).join('\n')}\nRun with --help for the rules.`,
    );
  const pull = record(JSON.parse(gh(['api', path])));
  const commit = text(record(pull.head).sha);
  const title = text(pull.title);
  if (commit === undefined || title === undefined)
    throw new Error(`GitHub gave no head commit for ${url}.`);
  const page = renderPage(proof, {
    url: `https://github.com/${path.slice('repos/'.length).replace('/pulls/', '/pull/')}`,
    title,
    commit,
    date: `${now().toISOString().slice(0, 16).replace('T', ' ')} UTC`,
  });
  checkSize(
    page,
    [...sizes]
      .sort((left, right) => right[1] - left[1])
      .slice(0, 5)
      .map(([file, size]) => `${file} (${(size / 1e6).toFixed(1)} MB)`),
  );
  if (out !== undefined) {
    writeFileSync(out, page);
    print(`${resolve(out)}\n`);
    return 0;
  }
  const artifact = record(
    JSON.parse(
      gh(
        [
          'api',
          '-X',
          'PUT',
          `${path}/artifacts/${artifactName}`,
          '--input',
          '-',
        ],
        JSON.stringify({
          type: 'embedded_html',
          body: page,
          commit_oid: commit,
        }),
      ),
    ),
  );
  print(
    `https://github.com/${path.slice('repos/'.length).replace('/pulls/', '/pull/')}/artifacts/${Number(artifact.number)} on ${commit}\n`,
  );
  return 0;
}

// The helpers above stay importable, so the script itself runs only when this
// file is the program.
if (import.meta.main) {
  try {
    process.exitCode = main(process.argv.slice(2), {
      gh: (args, input) =>
        execFileSync('gh', args, {
          encoding: 'utf8',
          input,
          stdio: 'pipe',
          maxBuffer: 64 * 1024 * 1024,
          timeout: 120_000,
        }),
      print: (line) => process.stdout.write(line),
      now: () => new Date(),
    });
  } catch (error) {
    process.stderr.write(
      `${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exitCode = 1;
  }
}
