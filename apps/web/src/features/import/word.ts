/**
 * The notes from the files of Word, which other apps write too.
 *
 * A `.docx` file is a ZIP file with XML and pictures. It comes from another
 * person: only the parts that a note needs are read, each one has a limit, and
 * nothing loads an address that the file names.
 */
import { attachmentMediaTypeOf } from '@tidynotebook/core';
import {
  MarkdownLimitError,
  markdownLimits,
  portableRelativePath,
  utf8Bytes,
} from '@tidynotebook/markdown';
import { decodeText } from '../../lib/decode-text.ts';
import { markdownOfHtml } from './html.ts';
import type { SourceFile } from './sources.ts';
import {
  escapedHtml,
  isWebAddress,
  leftOut,
  noteSign,
  WordHtml,
  type WordParts,
} from './word-html.ts';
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
const maxParts = 10_000;

/** About two pages. The page can answer between two parts. */
const partLetters = 8000;

/** One table or one list of a note cannot be larger. */
const maxPartLetters = 2 * markdownLimits.maxInputBytes;

/** What a file has that does not come into its note, in the order shown. */
export const wordExtras = [
  'comments',
  'headers',
  'footers',
  'text boxes',
] as const;

export type WordExtra = (typeof wordExtras)[number];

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

const otherName =
  /\sxmlns:([\w.-]+)=["'](?:http:\/\/schemas\.openxmlformats\.org|http:\/\/purl\.oclc\.org\/ooxml)\/wordprocessingml\/(?:2006\/)?main["']/;

/** A few tools give the names of Word a start that is not "w:". */
function withKnownNames(xml: string): string {
  const [, start = 'w'] = otherName.exec(xml.slice(0, 8192)) ?? [];
  return start === 'w'
    ? xml
    : xml.replace(
        new RegExp(`(</?|\\s)${start.replaceAll('.', '\\.')}:(?=\\w)`, 'g'),
        '$1w:',
      );
}

/** The parts of one file. The names of parts do not know capital letters. */
class WordPackage {
  private readonly entries: ReadonlyMap<string, ZipEntry>;
  private readonly breathe: () => Promise<void>;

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

  async text(path: string, most = maxPartBytes): Promise<string> {
    const entry = this.entry(path);
    if (entry === undefined) return '';
    if (entry.size > most) throw new WordRefusedError('large');
    return withKnownNames(decodeText(await readZipEntry(entry)).text);
  }

  async xml(path: string): Promise<XmlElement | undefined> {
    const text = await this.text(path);
    return text === '' ? undefined : readXml(text, this.breathe);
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
  private readonly used = new Map<string, SourceFile>();
  private readonly office: WordPackage;
  private readonly note: Facts;

  constructor(office: WordPackage, note: Facts) {
    this.office = office;
    this.note = note;
  }

  get files(): readonly SourceFile[] {
    return [...this.used.values()];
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
    const file = nameOf(entry.path);
    const from = `${path}/${file}`;
    this.used.set(from, {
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

/** What stays out of the note, for the preview. */
async function extrasOf(
  office: WordPackage,
  links: ReadonlyMap<string, Link>,
  text: string,
): Promise<ReadonlySet<WordExtra>> {
  const extras = new Set<WordExtra>();
  if (text.includes('<w:commentReference')) extras.add('comments');
  if (text.includes('<w:txbxContent')) extras.add('text boxes');
  for (const { type, target, external } of links.values()) {
    if (external || (type !== 'header' && type !== 'footer')) continue;
    const extra = `${type}s` as const;
    // Word writes an empty header for a page that has none.
    if (
      !extras.has(extra) &&
      /<w:t[\s>]|<w:drawing|<w:pict/.test(await office.text(target))
    )
      extras.add(extra);
  }
  return extras;
}

type WordNote = {
  readonly parts: readonly string[];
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
  const text = await office.text(path, maxTextBytes);
  const body = childOf(
    text === '' ? undefined : await readXml(text, breathe),
    'w:body',
  );
  if (body === undefined) throw new WordRefusedError('damaged');
  const links = await office.links(path);
  const pictures = new Pictures(office, note);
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
    });
  };
  let length = 0;
  const markdownOf = async (writer: WordHtml, element: XmlElement) => {
    const written: string[] = [];
    for (const html of writer.of(element, partLetters)) {
      if (html.length > maxPartLetters) throw new WordRefusedError('size');
      const markdown = html === '' ? '' : await markdownOfHtml(() => html);
      if (markdown.trim() !== '') written.push(markdown.trim());
      length += markdown.length;
      if (length > markdownLimits.maxInputBytes)
        throw new WordRefusedError('size');
      await breathe();
    }
    return written;
  };
  const writer = writerFor(links);
  const written = await markdownOf(writer, body);
  const definitions: string[] = [];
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
          : (await markdownOf(own, element)).join('\n\n');
      definitions.push(
        `[^${String(index + 1)}]: ${words.replace(noteSign, '').replaceAll(/\n(?=[^\n])/g, '\n    ')}`,
      );
    }
  }
  return {
    parts: [
      ...written.map((part) => part.replace(noteSign, '[^$1]')),
      ...definitions,
    ],
    pictures: pictures.files,
    extras: await extrasOf(office, links, text),
  };
}

function joined(parts: readonly string[]) {
  const breaks: number[] = [];
  let length = 0;
  let from = 0;
  for (const part of parts) {
    // Many short footnotes are one part.
    if (length - from >= partLetters / 2) {
      breaks.push(length);
      from = length;
    }
    length += part.length + 2;
  }
  const text = parts.join('\n\n');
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
