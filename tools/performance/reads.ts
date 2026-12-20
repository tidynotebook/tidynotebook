/** Measures the reads of one workspace through the API: lists, notes, search. */
import { getFile, listFiles, searchFiles } from '@tidynotebook/api-client';
import { prepareCorpus } from './corpus.ts';
import { measure, refusal, type Installation } from './installation.ts';
import { corpusPath, distribution } from './samples.ts';

const about = `
Usage: pnpm perf:reads [--samples <n>]

Measures the reads of one workspace through the API: the list of files, the read
of a note, and search. No browser is part of it.

Each case runs some requests to warm up, then its timed requests one after the
other. The wait for the pace is not part of a time. The size of an answer is the
content-length that the installation states, once with no compression and once
with the encodings that a browser accepts. It is null when the answer states
none, as behind some proxies.

  --samples <n>        The timed requests of each case, 100 by default.
`;

const warmup = 5;

/** The encodings that a browser accepts. */
const encodings = 'gzip, deflate, br, zstd';

/** A word that every note holds, and a word that one note holds. */
const commonWord = 'owner';
const rareWord = 'huge';

async function run(
  installation: Installation,
  samples: number,
): Promise<Record<string, unknown>> {
  const { turn, workspaceId } = installation;
  const paths = {
    note2KB: corpusPath(1),
    note50KB: 'large/large-note.md',
    note500KB: 'large/huge-note.md',
  };
  const corpus = await prepareCorpus(installation, Object.values(paths));
  const plain = { ...installation.headers, 'accept-encoding': 'identity' };
  const browser = { ...installation.headers, 'accept-encoding': encodings };

  /** Times one request, and fails the run when it is refused. */
  const timed = async (
    request: () => Promise<{ response?: Response; error?: unknown }>,
  ): Promise<number> => {
    await turn();
    const started = performance.now();
    const answer = await request();
    const elapsed = performance.now() - started;
    if (answer.response?.status !== 200)
      throw new Error(`A read was refused: ${refusal(answer)}.`);
    return elapsed;
  };
  const measured = async (request: Parameters<typeof timed>[0]) => {
    for (let index = 0; index < warmup; index += 1) await timed(request);
    const times: number[] = [];
    for (let index = 0; index < samples; index += 1)
      times.push(await timed(request));
    return distribution(times);
  };

  const read = (path: string, headers: Record<string, string>) => () =>
    getFile({
      headers,
      path: { workspaceId, fileId: corpus.note(path).fileId },
    });
  const page = (limit: number) => () =>
    listFiles({
      headers: browser,
      path: { workspaceId },
      query: { limit, sort: 'path' },
    });
  const search = (query: string) => async () => {
    const answer = await searchFiles({
      headers: browser,
      path: { workspaceId },
      query: { query, limit: 20 },
    });
    if (answer.data?.hits.length === 0)
      throw new Error(`The search for "${query}" found nothing.`);
    return answer;
  };

  /** The stated size of one read, of the full head and of the text alone. */
  const stated = async (path: string) => {
    const size = async (
      headers: Record<string, string>,
      content: 'text' | 'full',
    ): Promise<number | null> => {
      await turn();
      const answer = await getFile({
        headers,
        path: { workspaceId, fileId: corpus.note(path).fileId },
        query: { content },
      });
      const length = answer.response?.headers.get('content-length') ?? null;
      return length === null ? null : Number(length);
    };
    return {
      full: await size(plain, 'full'),
      fullCompressed: await size(browser, 'full'),
      text: await size(plain, 'text'),
      textCompressed: await size(browser, 'text'),
    };
  };

  return {
    notes: corpus.noteCount,
    timesMs: {
      listPage100: await measured(page(100)),
      listPage500: await measured(page(500)),
      read2KB: await measured(read(paths.note2KB, browser)),
      read50KB: await measured(read(paths.note50KB, browser)),
      read500KB: await measured(read(paths.note500KB, browser)),
      read500KBUncompressed: await measured(read(paths.note500KB, plain)),
      searchCommonWord: await measured(search(commonWord)),
      searchRareWord: await measured(search(rareWord)),
    },
    readBytes: {
      note2KB: await stated(paths.note2KB),
      note50KB: await stated(paths.note50KB),
      note500KB: await stated(paths.note500KB),
    },
  };
}

await measure({
  about,
  options: { samples: { type: 'string', default: '100' } },
  read: (options) => options.count('samples', 1),
  run,
});
