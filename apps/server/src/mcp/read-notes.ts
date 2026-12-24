/** Reads several notes, sections or outlines in one call. */
import { Buffer } from 'node:buffer';
import {
  headingOccurrenceSchema,
  headingSchema,
  headingSelection,
  noteSelections,
  NoteStateFailure,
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

/** Two sections of one note come from one read, so from one version. */
function noteReader(call: ContractCall) {
  const open = new Map<string, OpenNote>();
  return async ({ workspaceId, target }: Place): Promise<OpenNote> => {
    const key = JSON.stringify([workspaceId, target]);
    const known = open.get(key);
    if (known !== undefined) return known;
    const note = await storedNote(target, workspaceId, call);
    const opened = { note, selections: noteSelections(note.source) };
    open.set(key, opened);
    return opened;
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
    if (count === 0 || fitsPage(body)) return body;
    count = Math.floor(count / 2);
  }
}

function sectionOf(item: Item, opened: OpenNote, fragment: string | undefined) {
  const whole = { start: 0, end: opened.note.source.length };
  const { heading, occurrence } = headingSelection(item);
  if (heading !== undefined)
    return opened.selections.section(heading, occurrence);
  if (fragment === undefined || fragment === '') return whole;
  try {
    return opened.selections.fragment(fragment) ?? whole;
  } catch (error) {
    // A note that is too complex for sections still has its text.
    if (error instanceof NoteStateFailure) return whole;
    throw error;
  }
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
  async (input, call) => {
    const items = rows(input, 'items');
    const read = noteReader(call);
    const results: Item[] = [];
    for (const [index, item] of items.entries()) {
      // Each item gets an equal part of the space that is left.
      const used = bytes({ results });
      const share =
        (maxToolResultBytes - resultMetadataBytes - used) /
        (items.length - index);
      const fitsShare = (note: Item) =>
        bytes({ results: [...results, { index, note }] }) - used <= share;
      try {
        const place = placeOf(item, input.workspaceId);
        const opened = await read(place);
        const selection = sectionOf(item, opened, place.fragment);
        if (item.outline === true) {
          results.push({
            index,
            note: outlinePage(opened, selection, fitsShare),
          });
          continue;
        }
        const {
          name: _name,
          offset: _offset,
          nextOffset: _nextOffset,
          ...note
        } = notePage(opened.note, selection, 0, fitsShare);
        results.push({ index, note });
      } catch (error) {
        if (!(error instanceof ToolFailure)) throw error;
        results.push({ index, error: error.message });
      }
    }
    return { results };
  },
);
