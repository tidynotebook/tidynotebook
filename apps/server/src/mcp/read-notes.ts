/** Reads several notes, sections or outlines in one call. */
import { Buffer } from 'node:buffer';
import { setImmediate as nextTurn } from 'node:timers/promises';
import {
  headingOccurrenceSchema,
  headingSchema,
  headingSelection,
  noteSelections,
} from './note-sections.ts';
import { noteCursorSchema } from './note-page-cursor.ts';
import {
  idSchema,
  maxToolResultBytes,
  noteProperties,
  notePageUnits,
  objectSchema,
  readTool,
  result,
  resultMetadataBytes,
  rows,
  ToolFailure,
} from './read-support.ts';
import { notePage, storedNote, type StoredNote } from './read-tools.ts';
import type { ContractCall } from './registry.ts';

const maxNotes = 20;
/** The most text in which one call looks for headings, after its first note. */
export const maxHeadingUnits = 256 * 1024;
const linkSchema = { type: 'string', minLength: 1, maxLength: 2048 };
const noteAddress =
  /^https?:\/\/[^/?#\s]+\/w\/([\da-f-]{36})\/notes\/([\da-f-]{36})(?:[/?][^#\s]*)?(?:#(\S*))?$/i;

const itemSchema = objectSchema({
  workspaceId: idSchema,
  fileId: idSchema,
  path: noteProperties.path,
  link: linkSchema,
  heading: headingSchema,
  headingOccurrence: headingOccurrenceSchema,
  outline: { type: 'boolean' },
});
const noteSchema = objectSchema(
  {
    workspaceId: idSchema,
    fileId: idSchema,
    path: noteProperties.path,
    version: idSchema,
    text: { type: 'string', maxLength: notePageUnits },
    nextCursor: noteCursorSchema,
    characters: { type: 'integer', minimum: 0 },
    headings: {
      type: 'array',
      items: objectSchema(
        {
          heading: headingSchema,
          headingOccurrence: headingOccurrenceSchema,
          characters: { type: 'integer', minimum: 0 },
        },
        ['heading', 'characters'],
      ),
    },
    headingsOmitted: { type: 'integer', minimum: 1 },
    message: { type: 'string' },
  },
  ['workspaceId', 'fileId', 'path', 'version'],
);

type Item = Record<string, unknown>;
type Place = {
  readonly workspaceId: string;
  readonly target: Item;
  readonly fragment: string | undefined;
};

function placeOf(item: Item, workspaceId: unknown): Place {
  const given = ['fileId', 'path', 'link'].filter(
    (key) => item[key] !== undefined,
  );
  if (given.length !== 1)
    throw new ToolFailure('Give one of fileId, path or link for this note.');
  if (typeof item.link === 'string') {
    const match = noteAddress.exec(item.link.trim());
    if (match?.[1] === undefined || match[2] === undefined)
      throw new ToolFailure(
        'This is not the address of a note. It has the form https://<host>/w/<workspaceId>/notes/<fileId>.',
      );
    return {
      workspaceId: match[1].toLowerCase(),
      target: { fileId: match[2].toLowerCase() },
      fragment: match[3],
    };
  }
  const place = item.workspaceId ?? workspaceId;
  if (typeof place !== 'string')
    throw new ToolFailure('Give workspaceId for this note.');
  const { fileId, path } = item;
  return {
    workspaceId: place,
    target: fileId === undefined ? { path } : { fileId },
    fragment: undefined,
  };
}

type OpenNote = {
  readonly note: StoredNote;
  readonly selections: ReturnType<typeof noteSelections>;
};

const keyOf = ({ workspaceId, target }: Place): string =>
  JSON.stringify([workspaceId, target]);

/**
 * Two sections of one note come from one read, so from one version. A note is
 * kept only until the last item that needs it.
 */
function noteReader(call: ContractCall, places: readonly (Place | null)[]) {
  const open = new Map<string, OpenNote>();
  const lastUse = new Map<string, number>();
  for (const [index, place] of places.entries())
    if (place !== null) lastUse.set(keyOf(place), index);
  return {
    async read(place: Place): Promise<OpenNote> {
      const key = keyOf(place);
      const known = open.get(key);
      if (known !== undefined) return known;
      const note = await storedNote(place.target, place.workspaceId, call);
      const opened = { note, selections: noteSelections(note.source) };
      open.set(key, opened);
      return opened;
    },
    release(index: number) {
      for (const key of open.keys())
        if ((lastUse.get(key) ?? 0) <= index) open.delete(key);
    },
  };
}

/** Limits the text in which one call looks for headings. */
function headingWork() {
  const seen = new WeakSet<StoredNote>();
  let units = 0;
  return (note: StoredNote) => {
    if (seen.has(note)) return;
    if (units > 0 && units + note.source.length > maxHeadingUnits)
      throw new ToolFailure(
        'The notes of this call are too long together. Call read_notes again for this item.',
      );
    seen.add(note);
    units += note.source.length;
  };
}

function outlinePage(
  { note, selections }: OpenNote,
  selection: { readonly start: number; readonly end: number },
  fitsPage: (body: Item) => boolean,
): Item {
  const all = selections
    .outline()
    .filter(({ start }) => start >= selection.start && start < selection.end)
    .map(({ start: _start, ...entry }) => entry);
  const { name: _name, ...identity } = note.identity;
  let count = all.length;
  for (;;) {
    const body = {
      ...identity,
      version: note.version,
      characters: selection.end - selection.start,
      headings: all.slice(0, count),
      ...(count === all.length ? {} : { headingsOmitted: all.length - count }),
    };
    if (fitsPage(body)) return body;
    if (count === 0)
      throw new ToolFailure(
        'The outline does not fit in this call. Read this note in its own call.',
      );
    count = Math.floor(count / 2);
  }
}

const noLinkedHeading =
  'The heading of this link is not in the note, or is not clear. This is the full note.';

type Section = {
  readonly start: number;
  readonly end: number;
  readonly message?: string;
};

function sectionOf(
  item: Item,
  { note, selections }: OpenNote,
  fragment: string | undefined,
): Section {
  const whole = { start: 0, end: note.source.length };
  const { heading, occurrence } = headingSelection(item);
  if (heading !== undefined) return selections.section(heading, occurrence);
  if (fragment === undefined || fragment === '') return whole;
  return (
    selections.fragment(fragment) ?? { ...whole, message: noLinkedHeading }
  );
}

/** The first words of an error, which leave out its hints. */
function shortError(message: string): string {
  const words = /^[^.:]*/.exec(message)?.[0] ?? '';
  return `${words}. Read the outline of this note to select a heading.`;
}

const bytes = (body: Item): number =>
  Buffer.byteLength(JSON.stringify(result(body)), 'utf8');

export const readNotes = readTool(
  {
    name: 'read_notes',
    description: `Read up to ${String(maxNotes)} notes or sections in one call. Give items. Each item has one of fileId, path or link, and a workspaceId unless you give one workspaceId for all items. link is the address of a note in the app, and needs no workspaceId. To read one section, give heading as in ## Plan. Set outline to true to get the headings and the length of each section without the text. Do this first for a long note. A long text stops early and has a nextCursor. Give that as cursor to the tool that reads one note. Reports a missing note or heading in the error of its item, and still reads the other items.`,
    inputSchema: objectSchema(
      {
        workspaceId: idSchema,
        items: {
          type: 'array',
          minItems: 1,
          maxItems: maxNotes,
          items: itemSchema,
        },
      },
      ['items'],
    ),
    outputSchema: objectSchema(
      {
        results: {
          type: 'array',
          items: objectSchema(
            {
              index: { type: 'integer' },
              note: noteSchema,
              error: { type: 'string' },
            },
            ['index'],
          ),
        },
      },
      ['results'],
    ),
  },
  ['getFile', 'listFiles'],
  async (input, call, clientLeft) => {
    const items = rows(input, 'items');
    const places = items.map((item) => {
      try {
        return { place: placeOf(item, input.workspaceId), error: null };
      } catch (error) {
        if (!(error instanceof ToolFailure)) throw error;
        return { place: null, error };
      }
    });
    const reader = noteReader(
      call,
      places.map(({ place }) => place),
    );
    const allowHeadings = headingWork();
    async function noteOf(
      item: Item,
      place: Place,
      fitsShare: (note: Item) => boolean,
    ): Promise<Item> {
      const opened = await reader.read(place);
      const byLink = place.fragment !== undefined && place.fragment !== '';
      if (item.outline === true || item.heading !== undefined || byLink)
        allowHeadings(opened.note);
      const { message, ...selection } = sectionOf(item, opened, place.fragment);
      const say = message === undefined ? {} : { message };
      const fitsPage = (note: Item) => fitsShare({ ...note, ...say });
      if (item.outline === true)
        return { ...outlinePage(opened, selection, fitsPage), ...say };
      const {
        name: _name,
        offset: _offset,
        nextOffset: _nextOffset,
        ...note
      } = notePage(opened.note, selection, 0, fitsPage);
      return { ...note, ...say };
    }
    const results: Item[] = [];
    for (const [index, item] of items.entries()) {
      if (index > 0) await nextTurn();
      if (clientLeft()) break;
      // Each item gets an equal part of the space that is left.
      const used = bytes({ results });
      const share =
        (maxToolResultBytes - resultMetadataBytes - used) /
        (items.length - index);
      const fitsShare = (result: Item) =>
        bytes({ results: [...results, { index, ...result }] }) - used <= share;
      try {
        const { place = null, error = null } = places[index] ?? {};
        if (place === null) throw error ?? new Error('The item has no place.');
        const note = await noteOf(item, place, (body) =>
          fitsShare({ note: body }),
        );
        results.push({ index, note });
      } catch (error) {
        if (!(error instanceof ToolFailure)) throw error;
        const { message } = error;
        results.push({
          index,
          error: fitsShare({ error: message }) ? message : shortError(message),
        });
      }
      reader.release(index);
    }
    return { results };
  },
);
