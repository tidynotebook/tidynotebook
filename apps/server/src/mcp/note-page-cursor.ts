import { Buffer } from 'node:buffer';
import { compileSchema } from '@tidynotebook/api-contract';
import {
  idSchema,
  objectSchema,
  offsetSchema,
  ToolFailure,
} from './read-support.ts';

type NotePageCursor = {
  workspaceId: string;
  fileId: string;
  version: string;
  start: number;
  end: number;
  offset: number;
};

export const noteCursorSchema = {
  type: 'string',
  minLength: 1,
  maxLength: 512,
};
const validateCursor = compileSchema<NotePageCursor>(
  objectSchema(
    {
      workspaceId: idSchema,
      fileId: idSchema,
      version: idSchema,
      start: offsetSchema,
      end: offsetSchema,
      offset: offsetSchema,
    },
    ['workspaceId', 'fileId', 'version', 'start', 'end', 'offset'],
  ),
);

export function encodeNoteCursor(page: NotePageCursor) {
  return Buffer.from(JSON.stringify(page)).toString('base64url');
}

export function decodeNoteCursor(cursor: string): NotePageCursor {
  let position: unknown;
  try {
    position = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    position = null;
  }
  if (
    !validateCursor(position) ||
    position.start > position.end ||
    position.offset > position.end - position.start
  )
    throw new ToolFailure(
      'This note cursor is invalid. Read the first page again.',
    );
  return position;
}

export function splitPair(text: string, position: number): boolean {
  const before = text.charCodeAt(position - 1);
  const after = text.charCodeAt(position);
  return (
    before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff
  );
}
