/**
 * Removes the event stream calls from the generated client.
 *
 * Hey API writes them for each contract and has no option against it. This
 * contract has no event stream, and the start would download the code.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const clientParts = [
  /^import \{ createSseClient \} from .*;\n/m,
  /^ {2}const makeSseFn = [\s\S]*?^ {2}\};\n\n/m,
  /^ {4}sse: \{\n(?: {6}\w+: makeSseFn\('[A-Z]+'\),\n)+ {4}\},\n/m,
];

const typeParts = [
  /^ {2}ServerSentEventsResult,\n/m,
  /(?<=^export type Client = CoreClient<.*), SseFn(?=> &)/m,
  /^type SseFn = [\s\S]*?;\n\n/m,
];

function removeEach(source: string, parts: readonly RegExp[]): string {
  return parts.reduce((text, part) => {
    if (!part.test(text))
      throw new Error(
        `The generated client has no part of the form ${String(part)}.`,
      );
    return text.replace(part, '');
  }, source);
}

/** The module of the client, without the calls of event streams. */
export function withoutEventStreams(client: string): string {
  const rest = removeEach(client, clientParts);
  if (/sse/i.test(rest))
    throw new Error('The generated client has an unknown event stream part.');
  return rest;
}

/** The types of the client, on which `sse` is then not available. */
export function withoutEventStreamType(types: string): string {
  return removeEach(types, typeParts);
}

/** Removes the event stream calls of the client in `directory`. */
export async function removeEventStreams(directory: string): Promise<void> {
  const edit = async (
    name: string,
    change: (source: string) => string,
  ): Promise<void> => {
    const file = resolve(directory, 'client', name);
    await writeFile(file, change(await readFile(file, 'utf8')), 'utf8');
  };
  await edit('client.gen.ts', withoutEventStreams);
  await edit('types.gen.ts', withoutEventStreamType);
}
