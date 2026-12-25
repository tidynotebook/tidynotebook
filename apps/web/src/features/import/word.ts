/**
 * The notes from the files of Word, which other apps write too.
 *
 * A `.docx` file is a ZIP file with XML and pictures. It comes from another
 * person: only the parts that a note needs are read, each one has a limit, and
 * nothing loads an address that the file names.
 */
import { attachmentMediaTypeOf } from '@tidynotebook/core';
import {
  inlineMarks,
  MarkdownLimitError,
  markdownLimits,
  portableRelativePath,
  utf8Bytes,
} from '@tidynotebook/markdown';
import { decodeText } from '../../lib/decode-text.ts';
import { markdownOfHtml } from './html.ts';
import type { SourceFile } from './sources.ts';
import {
  hasContent,
  isWebAddress,
  leftOut,
  WordHtml,
  wordExtras,
  type WordExtra,
  type WordParts,
} from './word-html.ts';
import { escapedHtml, maxSigns } from './word-runs.ts';
import {
  childOf,
  elementsIn,
  readXml,
  XmlError,
  XmlSizeError,
  type XmlElement,
} from './xml.ts';
import {
  readZip,
  readZipEntry,
  tooLarge,
  ZipRefusedError,
  type ZipEntry,
} from './zip-reader.ts';

const wordEnding = /\.doc[xm]?$/i;

const maxFileBytes = 256 * 1024 * 1024;
const maxTextBytes = 32 * 1024 * 1024;
const maxPartBytes = 8 * 1024 * 1024;
const maxAllBytes = 96 * 1024 * 1024;
const maxHeaders = 100;
const maxParts = 10_000;

/** About two pages. The page can answer between two parts. */
const partLetters = 8000;

/** One table or one list of a note cannot be larger. */
const maxPartLetters = 2 * markdownLimits.maxInputBytes;

type Refusal = NonNullable<SourceFile['refused']>;

class WordRefusedError extends Error {
  readonly reason: Refusal;

  constructor(reason: Refusal) {
    super(reason);
    this.reason = reason;
  }
}

type Link = {
  readonly type: string;
  readonly target: string;
  readonly external: boolean;
};

const folderOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1);
const nameOf = (path: string) => path.slice(path.lastIndexOf('/') + 1);

/** The path of a part that another part names. */
function targetPath(from: string, target: string): string {
  const path: string[] = [];
  const whole = target.startsWith('/') ? target : `${folderOf(from)}${target}`;
  for (const name of whole.split('/'))
    if (name === '..') path.pop();
    else if (name !== '' && name !== '.') path.push(name);
  return path.join('/');
}

const old = 'http://schemas.openxmlformats.org';
const strict = 'http://purl.oclc.org/ooxml';

/** The start of a name for each address, because a file can choose others. */
const starts: ReadonlyMap<string, string> = new Map([
  [`${old}/wordprocessingml/2006/main`, 'w'],
  [`${strict}/wordprocessingml/main`, 'w'],
  [`${old}/officeDocument/2006/relationships`, 'r'],
  [`${strict}/officeDocument/relationships`, 'r'],
  [`${old}/officeDocument/2006/math`, 'm'],
  [`${strict}/officeDocument/math`, 'm'],
  [`${old}/drawingml/2006/main`, 'a'],
  [`${strict}/drawingml/main`, 'a'],
  [`${old}/drawingml/2006/wordprocessingDrawing`, 'wp'],
  [`${strict}/drawingml/wordprocessingDrawing`, 'wp'],
  [`${old}/markup-compatibility/2006`, 'mc'],
  ['http://schemas.microsoft.com/office/word/2010/wordml', 'w14'],
  ['urn:schemas-microsoft-com:vml', 'v'],
  ['urn:schemas-microsoft-com:office:office', 'o'],
]);

/** The parts of one file. The names of parts do not know capital letters. */
class WordPackage {
  private readonly entries: ReadonlyMap<string, ZipEntry>;
  private readonly breathe: () => Promise<void>;
  private bytes = 0;

  constructor(entries: readonly ZipEntry[], breathe: () => Promise<void>) {
    if (entries.length > maxParts) throw new WordRefusedError('large');
    this.entries = new Map(
      entries.map((entry) => [entry.path.toLowerCase(), entry]),
    );
    this.breathe = breathe;
  }

  entry(path: string): ZipEntry | undefined {
    return this.entries.get(path.toLowerCase());
  }

  async xml(
    path: string,
    most = maxPartBytes,
  ): Promise<XmlElement | undefined> {
    const entry = this.entry(path);
    if (entry === undefined || entry.size === 0) return undefined;
    this.bytes += entry.size;
    if (entry.size > most || this.bytes > maxAllBytes)
      throw new WordRefusedError('large');
    const { text } = decodeText(await readZipEntry(entry));
    return readXml(text, this.breathe, starts);
  }

  /** What a part names, by the identifiers that it uses. */
  async links(path: string): Promise<ReadonlyMap<string, Link>> {
    const root = await this.xml(`${folderOf(path)}_rels/${nameOf(path)}.rels`);
    return new Map(
      elementsIn(root).map(({ attributes }) => {
        const external = attributes.get('TargetMode') === 'External';
        const target = attributes.get('Target') ?? '';
        return [
          attributes.get('Id') ?? '',
          {
            type: nameOf(attributes.get('Type') ?? ''),
            target: external ? target : targetPath(path, target),
            external,
          },
        ];
      }),
    );
  }
}

const partOf = (links: ReadonlyMap<string, Link>, type: string) =>
  [...links.values()].find((link) => link.type === type && !link.external)
    ?.target ?? '';

/** A pause when the page had no time to answer for a while. */
function pauses(signal: AbortSignal | undefined): () => Promise<void> {
  let last = performance.now();
  return async () => {
    signal?.throwIfAborted();
    if (performance.now() - last < 16) return;
    await new Promise((resolve) => setTimeout(resolve));
    last = performance.now();
  };
}

type Facts = Pick<SourceFile, 'path' | 'origin'> & { readonly name: string };

/** The pictures that the text of a file shows. */
class Pictures {
  /** The pictures, by their path in the file. */
  private readonly used = new Map<string, SourceFile>();
  private readonly names = new Set<string>();
  private readonly office: WordPackage;
  private readonly note: Facts;

  constructor(office: WordPackage, note: Facts) {
    this.office = office;
    this.note = note;
  }

  get files(): readonly SourceFile[] {
    return [...this.used.values()];
  }

  private freeName(file: string): string {
    const dot = file.lastIndexOf('.');
    let name = file;
    for (let at = this.used.size; this.names.has(name.toLowerCase()); at += 1)
      name = `${file.slice(0, dot)} ${String(at + 1)}${file.slice(dot)}`;
    this.names.add(name.toLowerCase());
    return name;
  }

  html(link: Link | undefined, words: string): string {
    if (link?.external === true)
      return isWebAddress(link.target)
        ? `<a href="${escapedHtml(link.target)}">${escapedHtml(words || link.target)}</a>`
        : leftOut('Image');
    const entry =
      link === undefined ? undefined : this.office.entry(link.target);
    if (entry === undefined) return leftOut('Image');
    const { path, name, origin } = this.note;
    const known = this.used.get(entry.path);
    // Two folders of the file can have pictures of one name.
    const file = nameOf(known?.path ?? this.freeName(nameOf(entry.path)));
    const from = `${path}/${file}`;
    if (known === undefined)
      this.used.set(entry.path, {
        path: from,
        name: `${name.replace(/\.md$/, '')}/${file}`,
        size: entry.size,
        origin,
        read: () => readZipEntry(entry),
        entry,
      });
    return attachmentMediaTypeOf(file) === null
      ? leftOut('Image', file)
      : `<img src="${escapedHtml(portableRelativePath(path, from))}" alt="${escapedHtml(words)}">`;
  }
}

/** Adds the headers and the footers that have content. */
async function addHeaders(
  office: WordPackage,
  links: ReadonlyMap<string, Link>,
  extras: Set<WordExtra>,
  breathe: () => Promise<void>,
): Promise<void> {
  for (const [type, extra] of [
    ['header', 'headers'],
    ['footer', 'footers'],
  ] as const) {
    const targets = new Set<string>();
    for (const link of links.values())
      if (link.type === type && !link.external) targets.add(link.target);
    // Word writes an empty header for a page that has none.
    for (const target of [...targets].slice(0, maxHeaders)) {
      await breathe();
      if (!hasContent(await office.xml(target))) continue;
      extras.add(extra);
      break;
    }
    if (targets.size > maxHeaders) extras.add(extra);
  }
}

/** The converter writes the private signs of a place in one of two forms. */
const noteSign = /(?:\ue000|&#xE000;)(\d+)(?:\ue001|&#xE001;)/gi;
const equationSign = /(?:\ue002|&#xE002;)(\d+)(?:\ue003|&#xE003;)/gi;

/**
 * The Markdown with its equations. One that stands alone gets its own lines. A
 * dollar near a price or a number is text, so brackets are the sign there.
 */
function withEquations(markdown: string, equations: readonly string[]): string {
  if (equations.length === 0) return markdown;
  const lines = markdown.split('\n');
  const isEmpty = (line = '') => /^[>\s]*$/.test(line);
  const isMarker = (start: string) =>
    /^[>\s]*(?:[-*+]|\d+[.)])\s+$/.test(start);
  const written = lines.map((line, index) => {
    const hasPrice = line.includes('$');
    const isAlone = isEmpty(lines[index - 1]) && isEmpty(lines[index + 1]);
    return line.replace(equationSign, (sign, number: string, at: number) => {
      const latex = equations[Number(number) - 1] ?? '';
      const start = line.slice(0, at);
      const isLong = inlineMarks(latex) > maxSigns;
      const isBlock = isAlone && isEmpty(start);
      if (start + sign === line && (isBlock || (isLong && isMarker(start)))) {
        const indent = start.replace(/[^>]/g, ' ');
        return `$$\n${indent}${latex}\n${indent}$$`;
      }
      return hasPrice || /[\d\ue002&]/.test(line.charAt(at + sign.length))
        ? `\\(${latex}\\)`
        : `$${latex}$`;
    });
  });
  return written.join('\n');
}

type Part = { readonly text: string; readonly goesOn: boolean };

type WordNote = {
  readonly parts: readonly Part[];
  readonly pictures: readonly SourceFile[];
  readonly extras: ReadonlySet<WordExtra>;
};

async function noteOf(
  office: WordPackage,
  note: Facts,
  breathe: () => Promise<void>,
): Promise<WordNote> {
  const main = partOf(await office.links(''), 'officeDocument');
  const path = office.entry(main) === undefined ? 'word/document.xml' : main;
  const body = childOf(await office.xml(path, maxTextBytes), 'w:body');
  if (body === undefined) throw new WordRefusedError('damaged');
  const links = await office.links(path);
  const pictures = new Pictures(office, note);
  const equations: string[] = [];
  const extras = new Set<WordExtra>();
  const parts = {
    styles: await office.xml(partOf(links, 'styles')),
    lists: await office.xml(partOf(links, 'numbering')),
  };
  const writerFor = (own: ReadonlyMap<string, Link>) => {
    const { styles, lists }: Pick<WordParts, 'styles' | 'lists'> = parts;
    return new WordHtml({
      styles,
      lists,
      address: (id) => {
        const link = own.get(id);
        return link?.external === true && isWebAddress(link.target)
          ? link.target
          : undefined;
      },
      picture: (id, words) => pictures.html(own.get(id), words),
      equations,
      extras,
    });
  };
  let length = 0;
  const markdownOf = async (writer: WordHtml, element: XmlElement) => {
    const written: Part[] = [];
    for (const { html, goesOn } of writer.of(element, partLetters)) {
      if (html.length > maxPartLetters) throw new WordRefusedError('size');
      const markdown = html === '' ? '' : await markdownOfHtml(() => html);
      const text = withEquations(markdown.trim(), equations);
      if (text !== '') written.push({ text, goesOn });
      length += text.length;
      if (length > markdownLimits.maxInputBytes)
        throw new WordRefusedError('size');
      await breathe();
    }
    return written;
  };
  const writer = writerFor(links);
  const written = await markdownOf(writer, body);
  const definitions: Part[] = [];
  if (writer.notes.length > 0) {
    const found = new Map<boolean, Map<string, XmlElement>>();
    const writers = new Map<boolean, WordHtml>();
    for (const end of [false, true]) {
      const part = partOf(links, end ? 'endnotes' : 'footnotes');
      const root = await office.xml(part);
      found.set(
        end,
        new Map(
          elementsIn(root).map((item) => [
            item.attributes.get('w:id') ?? '',
            item,
          ]),
        ),
      );
      writers.set(end, writerFor(await office.links(part)));
    }
    for (const [index, { end, id }] of writer.notes.entries()) {
      const element = found.get(end)?.get(id);
      const own = writers.get(end);
      const words =
        element === undefined || own === undefined
          ? ''
          : joined(await markdownOf(own, element)).text;
      definitions.push({
        text: `[^${String(index + 1)}]: ${words
          .trimEnd()
          .replace(noteSign, '')
          .replaceAll(/\n(?=[^\n])/g, '\n    ')}`,
        goesOn: false,
      });
    }
  }
  await addHeaders(office, links, extras, breathe);
  if (written.length === 0 && extras.size > 0)
    throw new WordRefusedError('no-text');
  return {
    parts: [
      ...written.map(({ text, goesOn }) => ({
        text: text.replace(noteSign, '[^$1]'),
        goesOn,
      })),
      ...definitions,
    ],
    pictures: pictures.files,
    extras,
  };
}

function joined(parts: readonly Part[]) {
  const breaks: number[] = [];
  let text = '';
  let from = 0;
  for (const part of parts) {
    if (text !== '') text += part.goesOn ? '\n' : '\n\n';
    // Many short footnotes are one part.
    if (text.length - from >= partLetters / 2) {
      breaks.push(text.length);
      from = text.length;
    }
    text += part.text;
  }
  return { text: text === '' ? '' : `${text}\n`, breaks };
}

const passwordSign = Array.from(
  'EncryptedPackage',
  (letter) => `${letter}\0`,
).join('');

/** Whether a file of the old form is a new file behind a password. */
const hasPassword = async (file: Blob) =>
  new TextDecoder('windows-1252')
    .decode(await file.arrayBuffer())
    .includes(passwordSign);

/** The parts of the file, or the reason why there are none. */
async function opened(file: Blob, old: boolean): Promise<readonly ZipEntry[]> {
  if (file.size > maxFileBytes) throw new WordRefusedError('large');
  const start = new DataView(await file.slice(0, 4).arrayBuffer());
  const sign = start.byteLength === 4 ? start.getUint32(0) : 0;
  if (sign === 0xd0cf11e0)
    throw new WordRefusedError((await hasPassword(file)) ? 'password' : 'word');
  if (old && sign !== 0x504b0304) throw new WordRefusedError('word');
  return readZip(file);
}

function reasonOf(error: unknown): Refusal {
  if (error instanceof WordRefusedError) return error.reason;
  if (error instanceof XmlSizeError) return 'large';
  if (error instanceof MarkdownLimitError) return 'limits';
  if (error instanceof ZipRefusedError && error.message === tooLarge)
    return 'large';
  if (
    error instanceof ZipRefusedError ||
    error instanceof XmlError ||
    (error instanceof DOMException && error.name !== 'AbortError')
  )
    return 'damaged';
  throw error;
}

/** The note and the pictures of a file, or the file with its refusal. */
export async function filesOfWord(
  file: SourceFile,
  signal?: AbortSignal,
): Promise<readonly SourceFile[]> {
  const { path, name = path, origin } = file;
  const breathe = pauses(signal);
  const facts = { path, name: name.replace(wordEnding, '.md'), origin };
  try {
    const blob = file.file ?? new Blob([await file.read()]);
    const office = new WordPackage(
      await opened(blob, /\.doc$/i.test(path)),
      breathe,
    );
    const { parts, pictures, extras } = await noteOf(office, facts, breathe);
    const { text, breaks } = joined(parts);
    const bytes = new Blob([text]);
    return [
      {
        ...facts,
        size: utf8Bytes(text),
        breaks,
        extras: wordExtras.filter((extra) => extras.has(extra)),
        file: bytes,
        read: async () => new Uint8Array(await bytes.arrayBuffer()),
      },
      ...pictures,
    ];
  } catch (error) {
    return [{ ...file, refused: reasonOf(error) }];
  }
}
