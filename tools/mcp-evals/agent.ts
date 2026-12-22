/** One request to a real model that has the MCP tools and nothing else. */
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { record } from '../workspace.mjs';

const server = 'tidy-notebook';
const system =
  'You are the assistant of one person. You work with the notes and tasks of this person in Tidy Notebook through its tools. Do what the person asks, then answer in a few sentences.';

/** The model could not run, which says nothing about the tools. */
export class AgentError extends Error {}

export type Answer = {
  readonly text: string;
  readonly timedOut: boolean;
  readonly toolCalls: number;
  /** The calls that a tool answered with an error. */
  readonly refusedCalls: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly costUsd: number;
  /** Each message of the run, as the CLI wrote it. */
  readonly transcript: string;
};

/** Only the login of the CLI comes from the shell. */
function environment(): NodeJS.ProcessEnv {
  const login = new Set(['CLAUDE_CONFIG_DIR', 'CLAUDE_CODE_OAUTH_TOKEN']);
  return Object.fromEntries(
    Object.entries(process.env).filter(
      ([name]) => login.has(name) || !/^(?:CLAUDE|ANTHROPIC|MCP_)/.test(name),
    ),
  );
}

function sum(usage: Record<string, unknown>, names: readonly string[]): number {
  return names.reduce((total, name) => total + Number(usage[name] ?? 0), 0);
}

export async function ask(request: {
  readonly model: string;
  readonly prompt: string;
  readonly url: string;
  readonly token: string;
  readonly tools: readonly string[];
  readonly seconds: number;
  readonly signal: AbortSignal;
}): Promise<Answer> {
  const folder = await mkdtemp(join(tmpdir(), 'mcp-evals-'));
  try {
    const config = join(folder, 'mcp.json');
    await writeFile(
      config,
      JSON.stringify({
        mcpServers: {
          [server]: {
            type: 'http',
            url: request.url,
            headers: { authorization: `Bearer ${request.token}` },
          },
        },
      }),
      { mode: 0o600 },
    );
    const child = spawn(
      'claude',
      [
        '--print',
        '--model',
        request.model,
        '--effort',
        'medium',
        '--system-prompt',
        system,
        '--tools',
        '',
        '--mcp-config',
        config,
        '--strict-mcp-config',
        '--allowedTools',
        `mcp__${server}`,
        '--permission-mode',
        'dontAsk',
        '--setting-sources',
        '',
        '--disable-slash-commands',
        '--no-chrome',
        '--no-session-persistence',
        '--output-format',
        'stream-json',
        '--verbose',
      ],
      {
        cwd: folder,
        env: environment(),
        stdio: ['pipe', 'pipe', 'pipe'],
        signal: request.signal,
        killSignal: 'SIGKILL',
      },
    );
    let timedOut = false;
    const limit = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, request.seconds * 1_000);
    let transcript = '';
    let problem = '';
    child.stdout.setEncoding('utf8').on('data', (text: string) => {
      transcript += text;
    });
    child.stderr.setEncoding('utf8').on('data', (text: string) => {
      problem += text;
    });
    child.stdin.end(request.prompt);
    try {
      await once(child, 'close');
    } finally {
      clearTimeout(limit);
    }
    return read(transcript, problem, timedOut, request.tools);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

function read(
  transcript: string,
  problem: string,
  timedOut: boolean,
  tools: readonly string[],
): Answer {
  // A stopped command can leave a part of a line at the end.
  const messages = transcript
    .slice(0, transcript.lastIndexOf('\n') + 1)
    .split('\n')
    .filter((line) => line.startsWith('{'))
    .map((line) => record(JSON.parse(line)));
  const start = messages.find((message) => message.subtype === 'init');
  const given = Array.isArray(start?.tools) ? start.tools.map(String) : [];
  const wanted = tools.map((name) => `mcp__${server}__${name}`);
  if (
    start !== undefined &&
    [...given].sort().join() !== [...wanted].sort().join()
  )
    throw new AgentError(
      `The model must have the tools of the application only. It has: ${given.join(', ') || 'none'}.`,
    );
  const end = messages.find((message) => message.type === 'result');
  const text = typeof end?.result === 'string' ? end.result : '';
  if (!timedOut && (end === undefined || end.is_error === true))
    throw new AgentError(`claude failed: ${text || problem.slice(0, 500)}`);
  const usage = record(end?.usage ?? {});
  const blocks = messages.flatMap(({ message }) => {
    const { content } = record(message);
    return Array.isArray(content) ? content.map(record) : [];
  });
  return {
    text,
    timedOut,
    toolCalls: blocks.filter((block) => block.type === 'tool_use').length,
    refusedCalls: blocks.filter((block) => block.is_error === true).length,
    inputTokens: sum(usage, [
      'input_tokens',
      'cache_creation_input_tokens',
      'cache_read_input_tokens',
    ]),
    outputTokens: sum(usage, ['output_tokens']),
    costUsd: Number(end?.total_cost_usd ?? 0),
    transcript,
  };
}
