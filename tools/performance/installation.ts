/**
 * The deployed installation that the measurements of this directory run
 * against: its address, its account and its workspace.
 *
 * A measurement starts no application and no database. It signs in one time,
 * writes its corpus to one workspace of the account and deletes nothing.
 *
 * Every number that a tool prints is a measured result. It belongs in the
 * report of the run, never in a document.
 */
import process from 'node:process';
import { setTimeout as pause } from 'node:timers/promises';
import { parseArgs, type ParseArgsConfig } from 'node:util';
import {
  configureClient,
  createWorkspace,
  getHealth,
  listWorkspaces,
  signInWithPassword,
} from '@tidynotebook/api-client';
import { distribution } from './samples.ts';

const sharedOptions = {
  help: { type: 'boolean', default: false },
  origin: { type: 'string', default: '' },
  email: { type: 'string', default: '' },
  workspace: { type: 'string', default: '' },
  pace: { type: 'string', default: '10' },
  'sign-ins': { type: 'string', default: '1' },
} as const satisfies ParseArgsConfig['options'];

const sharedHelp = `
The installation, which is already deployed:
  --origin <url>       Its address. Also PERF_ORIGIN.
  --email <address>    The account. Also PERF_EMAIL.
  PERF_PASSWORD        The password of the account. No argument takes it,
                       because other users of a computer can read arguments.
  PERF_HEADERS         Optional. A JSON object of the request headers that a
                       gateway in front of the installation needs. They go to
                       the measured host only, and the browser then reaches no
                       other host. The browser loads the scripts of the service
                       worker without them, so a gateway that also sets no
                       cookie leaves the page without its worker.
  --workspace <name>   The workspace of the corpus, the first workspace of the
                       account by default. The run makes a named workspace that
                       the account lacks. A run writes to the workspace, adds
                       only the notes that it lacks and deletes nothing, so use
                       an account that no person uses.
  --pace <n>           The most requests that the run itself starts in one
                       second, 10 by default. The requests of the measured
                       application have no pace.
  --sign-ins <n>       The most sign-ins of one run, 1 by default. A run needs
                       one. More lets it try again when the server limits them.
  --help               Shows this text.

Network time is part of each number. "roundTripMs" of a report is the time of
the smallest request from this computer.
`;

/** Ends a run with a message for the person who started it. */
export class UsageError extends Error {}

/** Reads a whole number of an option, or stops the run. */
function wholeNumber(name: string, text: string, least: number): number {
  const value = Number(text);
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(value) || value < least)
    throw new UsageError(
      `--${name} takes a whole number of at least ${String(least)}.`,
    );
  return value;
}

/** Reads `PERF_HEADERS`. No message repeats a value. */
function gatewayHeaders(
  text: string | undefined,
): Readonly<Record<string, string>> {
  if (text === undefined || text === '') return {};
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new UsageError('PERF_HEADERS is not JSON.');
  }
  if (value === null || typeof value !== 'object' || Array.isArray(value))
    throw new UsageError('PERF_HEADERS must be a JSON object.');
  const headers: Record<string, string> = {};
  for (const [name, header] of Object.entries(value)) {
    if (typeof header !== 'string')
      throw new UsageError('Each value of PERF_HEADERS must be a text.');
    headers[name] = header;
  }
  return headers;
}

/** The installation, with one signed-in session. */
export type Installation = {
  readonly origin: string;
  readonly gateway: Readonly<Record<string, string>>;
  /** The headers of an operation of the generated client. */
  readonly headers: { readonly cookie: string; readonly origin: string };
  readonly workspaceId: string;
  /** Resolves when the run may start its next request. */
  readonly turn: () => Promise<void>;
};

/** One request in each slot of the pace, with no burst after a quiet time. */
function paced(perSecond: number): () => Promise<void> {
  let next = 0;
  return async () => {
    const now = performance.now();
    const at = Math.max(now, next);
    next = at + 1000 / perSecond;
    if (at > now) await pause(at - now);
  };
}

/**
 * Gives each request of this process to the installation and to no other
 * host, so neither the session nor a header of the gateway leaves it.
 */
function bindFetch(
  origin: string,
  gateway: Readonly<Record<string, string>>,
): void {
  const send = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const request = new Request(input, init);
    if (new URL(request.url).origin !== origin)
      throw new Error('A measurement requested another host.');
    const headers = new Headers(request.headers);
    for (const [name, value] of Object.entries(gateway))
      headers.set(name, value);
    return send(new Request(request, { headers, redirect: 'manual' }));
  };
}

/** The status and the problem code of an answer, for a message. */
export function refusal(answer: {
  readonly response?: Response;
  readonly error?: unknown;
}): string {
  const status = answer.response?.status;
  if (status === undefined) return 'no answer';
  if (status >= 300 && status < 400)
    return `status ${String(status)}. A gateway in front of the installation can need PERF_HEADERS`;
  const { error } = answer;
  const code: unknown =
    error !== null && typeof error === 'object' && 'code' in error
      ? error.code
      : undefined;
  return `status ${String(status)}${typeof code === 'string' ? `, code ${code}` : ''}`;
}

async function signIn(
  origin: string,
  account: { readonly email: string; readonly password: string },
  attempts: number,
): Promise<string> {
  for (let attempt = 1; ; attempt += 1) {
    const signed = await signInWithPassword({
      headers: { origin },
      body: account,
    });
    const cookie = (signed.response?.headers.getSetCookie() ?? [])
      .map((value) => (value.split(';')[0] ?? '').trim())
      .filter((value) => value !== '' && !value.endsWith('='))
      .join('; ');
    if (signed.response?.status === 200 && cookie !== '') return cookie;
    if (signed.response?.status !== 429 || attempt >= attempts)
      throw new UsageError(`The sign-in failed: ${refusal(signed)}.`);
    const wait = Number(signed.response.headers.get('retry-after') ?? '60');
    process.stderr.write('The server limits sign-ins. The run waits.\n');
    await pause((Number.isFinite(wait) ? wait : 60) * 1000);
  }
}

/**
 * The workspace of the corpus: the one with the name, which the run makes when
 * it is missing, or the first of the account when the name is empty.
 */
async function corpusWorkspace(
  headers: Installation['headers'],
  name: string,
  turn: () => Promise<void>,
): Promise<string> {
  let cursor: string | null = null;
  do {
    await turn();
    const page: Awaited<ReturnType<typeof listWorkspaces>> =
      await listWorkspaces({
        headers,
        query: cursor === null ? {} : { cursor },
      });
    if (page.data === undefined)
      throw new UsageError(`The workspaces were refused: ${refusal(page)}.`);
    const found = page.data.workspaces.find(
      (workspace) => name === '' || workspace.name === name,
    );
    if (found !== undefined) return found.workspaceId;
    cursor = page.data.nextCursor;
  } while (cursor !== null);
  if (name === '')
    throw new UsageError(
      'The account has no workspace. Name one to make with --workspace.',
    );
  await turn();
  const made = await createWorkspace({ headers, body: { name } });
  if (made.data === undefined)
    throw new UsageError(
      `The account has no workspace "${name}", and the server refused to make it: ${refusal(made)}. Name one that it has with --workspace, or leave the option out.`,
    );
  process.stderr.write(`Made the workspace "${name}".\n`);
  return made.data.workspaceId;
}

/** The values of the options of one measurement. */
export type Options = {
  readonly text: (name: string) => string;
  readonly count: (name: string, least: number) => number;
  readonly flag: (name: string) => boolean;
};

type OwnOptions = Record<
  string,
  | { readonly type: 'string'; readonly default: string }
  | { readonly type: 'boolean'; readonly default: false }
>;

/** Signs in and finds the workspace of the corpus. */
async function connect(options: Options): Promise<Installation> {
  const address = options.text('origin') || process.env['PERF_ORIGIN'];
  const email = options.text('email') || process.env['PERF_EMAIL'];
  const password = process.env['PERF_PASSWORD'];
  if (!address || !email || !password)
    throw new UsageError(
      'Set PERF_ORIGIN, PERF_EMAIL and PERF_PASSWORD. --help explains them.',
    );
  if (!URL.canParse(address) || !/^https?:$/.test(new URL(address).protocol))
    throw new UsageError('The origin must be an http or https address.');
  const { origin } = new URL(address);
  const gateway = gatewayHeaders(process.env['PERF_HEADERS']);
  const turn = paced(options.count('pace', 1));
  const attempts = options.count('sign-ins', 1);
  bindFetch(origin, gateway);
  configureClient(origin, undefined);
  const cookie = await signIn(origin, { email, password }, attempts);
  const headers = { cookie, origin };
  const name = options.text('workspace');
  return {
    origin,
    gateway,
    headers,
    workspaceId: await corpusWorkspace(headers, name, turn),
    turn,
  };
}

/** This computer, and the time of the smallest request from it. */
async function environmentOf(
  installation: Installation,
): Promise<Record<string, unknown>> {
  const times: number[] = [];
  for (let sample = 0; sample < 20; sample += 1) {
    await installation.turn();
    const started = performance.now();
    const health = await getHealth();
    if (health.data === undefined)
      throw new Error(`The health was refused: ${refusal(health)}.`);
    times.push(performance.now() - started);
  }
  return {
    node: process.version,
    platform: `${process.platform}/${process.arch}`,
    roundTripMs: distribution(times),
  };
}

/**
 * Runs one measurement from the command line and prints its report as JSON.
 *
 * `read` checks the options before the run signs in.
 */
export async function measure<Settings>(measurement: {
  /** The usage text, which states what the numbers mean. */
  readonly about: string;
  readonly options: OwnOptions;
  readonly read: (options: Options) => Settings;
  readonly run: (
    installation: Installation,
    settings: Settings,
  ) => Promise<Record<string, unknown>>;
}): Promise<void> {
  try {
    const { values } = parseArgs({
      args: process.argv.slice(2).filter((argument) => argument !== '--'),
      options: { ...measurement.options, ...sharedOptions },
    });
    const given = new Map<string, unknown>(Object.entries(values));
    const text = (name: string): string => {
      const value = given.get(name);
      return typeof value === 'string' ? value : '';
    };
    const options: Options = {
      text,
      count: (name, least) => wholeNumber(name, text(name), least),
      flag: (name) => given.get(name) === true,
    };
    if (options.flag('help')) {
      process.stdout.write(`${measurement.about.trim()}\n${sharedHelp}`);
      return;
    }
    const settings = measurement.read(options);
    const installation = await connect(options);
    const environment = await environmentOf(installation);
    const results = await measurement.run(installation, settings);
    process.stdout.write(
      `${JSON.stringify({ environment, ...results }, null, 2)}\n`,
    );
  } catch (error) {
    const usage =
      error instanceof UsageError ||
      (error instanceof TypeError &&
        'code' in error &&
        String(error.code).startsWith('ERR_PARSE_ARGS'));
    process.stderr.write(
      `${error instanceof Error ? ((usage ? null : error.stack) ?? error.message) : String(error)}\n`,
    );
    process.exitCode = 1;
  }
}
