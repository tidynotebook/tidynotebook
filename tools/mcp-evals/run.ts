/** Gives each task to a real model and grades what the model did. */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { record } from '../workspace.mjs';
import { ask, AgentError, type Answer } from './agent.ts';
import { openApp, readState, type App } from './app.ts';
import { failuresOf } from './grade.ts';
import {
  command,
  defaultModel,
  defaultRuns,
  ruleProblems,
  taskDigests,
  toolDigests,
  writeResults,
} from './results.ts';
import { calendarFrom, evalTasks } from './tasks.ts';

const help = `Usage: ${command} [options]

Gives a set of real tasks to a model that has the MCP tools of this worktree and
nothing else. It then compares the notes, the tasks and the links in the
application with the correct end of each task.

To count the calls and the tokens of fixed jobs without a model, run
"pnpm eval:mcp:replay".

The run uses "pnpm dev" of this worktree, and starts it when it does not run.
Each task gets a new account, which the run removes. The model comes from the
login of the "claude" command, without its settings, hooks, memory, built-in
tools and other MCP servers. The run uses tokens of that login.

A full run with the default model writes tools/mcp-evals/results.json. Commit
this file. A unit test fails when a tool changed after the last full run.

  --model <name>       The model. ${defaultModel} by default.
  --runs <n>           How many times each task runs. ${String(defaultRuns)} by default, which is
                       also the least for the result file.
  --task <id>          Runs this task only and writes no result file. Repeat it
                       for more tasks.
  --parallel <n>       The most tasks at a time. 6 by default.
  --task-seconds <n>   The time limit of one task. 120 by default.
  --minutes <n>        The time limit of the full run. 20 by default.
  --list               Shows the tasks and stops.
  --help               Shows this text.

.local-app/mcp-evals has the messages of each task of the last run, by model.
They can name the account of the login, so do not publish them.
`;

type Attempt = {
  readonly id: string;
  readonly run: number;
  readonly failures: readonly string[];
  readonly answer: Answer;
  readonly seconds: number;
};

const allLogs = resolve(import.meta.dirname, '../../.local-app/mcp-evals');

/** The definitions that the running application gives to a client. */
async function servedTools(app: App): Promise<{ name: string }[]> {
  const person = await app.newPerson();
  const answer = await fetch(`${app.origin}/mcp`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${person.token}`,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
  });
  const { tools } = record(record(await answer.json()).result);
  await app.removePerson(person);
  if (!Array.isArray(tools))
    throw new Error('The application gave no list of tools.');
  return tools;
}

async function attempt(
  app: App,
  id: string,
  run: number,
  options: {
    readonly model: string;
    readonly tools: readonly string[];
    readonly seconds: number;
    readonly signal: AbortSignal;
    readonly logs: string;
  },
): Promise<Attempt> {
  const task = evalTasks(calendarFrom(new Date())).find((one) => one.id === id);
  if (task === undefined) throw new Error(`No task has the name ${id}.`);
  const person = await app.newPerson();
  try {
    await app.plant(person, task.workspaces);
    const before = await readState(person);
    const started = performance.now();
    const request = {
      ...options,
      prompt: task.prompt,
      url: `${app.origin}/mcp`,
      token: person.token,
    };
    const answer = await ask(request);
    const seconds = (performance.now() - started) / 1_000;
    const failures = [
      ...(answer.timedOut
        ? [`No answer in ${String(options.seconds)} seconds.`]
        : []),
      ...failuresOf(task, before, await readState(person), answer.text),
    ];
    writeFileSync(
      join(options.logs, `${id}-${String(run)}.jsonl`),
      `${JSON.stringify({ prompt: task.prompt, failures })}\n${answer.transcript}`,
    );
    return { id, run, failures, answer, seconds };
  } finally {
    await app.removePerson(person);
  }
}

function report(attempts: readonly Attempt[], runs: number): string {
  const total = (value: (one: Attempt) => number): number =>
    attempts.reduce((sum, one) => sum + value(one), 0);
  const passed = attempts.filter((one) => one.failures.length === 0).length;
  const each = Array.from({ length: runs }, (_, run) => {
    const own = attempts.filter((one) => one.run === run + 1);
    return `${String(own.filter((one) => one.failures.length === 0).length)}/${String(own.length)}`;
  });
  return [
    `Passed: ${String(passed)}/${String(attempts.length)} (${((100 * passed) / attempts.length).toFixed(1)} %). By run: ${each.join(', ')}.`,
    `Tool calls: ${String(total((one) => one.answer.toolCalls))}, refused: ${String(total((one) => one.answer.refusedCalls))}. Input tokens: ${String(total((one) => one.answer.inputTokens))}, with the cached ones. Output tokens: ${String(total((one) => one.answer.outputTokens))}. List price: $${total((one) => one.answer.costUsd).toFixed(2)}.`,
    `Longest task: ${Math.max(...attempts.map((one) => one.seconds)).toFixed(0)} s.`,
    '',
  ].join('\n');
}

function count(name: string, text: string): number {
  if (!/^[1-9]\d{0,3}$/.test(text))
    throw new Error(`--${name} takes a whole number from 1.`);
  return Number(text);
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      model: { type: 'string', default: defaultModel },
      runs: { type: 'string', default: String(defaultRuns) },
      task: { type: 'string', multiple: true, default: [] },
      parallel: { type: 'string', default: '6' },
      'task-seconds': { type: 'string', default: '120' },
      minutes: { type: 'string', default: '20' },
      list: { type: 'boolean', default: false },
      help: { type: 'boolean', default: false },
    },
  });
  if (values.help) return void process.stdout.write(help);
  const all = evalTasks(calendarFrom(new Date()));
  if (values.list) {
    for (const { id, prompt } of all)
      process.stdout.write(`${id.padEnd(26)}${prompt}\n`);
    return;
  }
  const unknown = values.task.filter((id) => !all.some((one) => one.id === id));
  if (unknown.length > 0)
    throw new Error(`No task has the name ${unknown.join(', ')}. See --list.`);
  const ids = all
    .map(({ id }) => id)
    .filter((id) => values.task.length === 0 || values.task.includes(id));
  const runs = count('runs', values.runs);
  const started = performance.now();
  const stopping = new AbortController();
  const minutes = count('minutes', values.minutes);
  const limit = setTimeout(
    () => stopping.abort(new Error(`The run took ${String(minutes)} minutes.`)),
    minutes * 60_000,
  );
  process.once('SIGINT', () => stopping.abort(new Error('Stopped.')));
  const logs = join(allLogs, values.model);
  rmSync(logs, { recursive: true, force: true });
  mkdirSync(logs, { recursive: true });
  const app = await openApp();
  try {
    const tools = toolDigests();
    if (!isDeepStrictEqual(toolDigests(await servedTools(app)), tools))
      throw new Error(
        'The running application has other tools than the source. Restart it.',
      );
    const options = {
      model: values.model,
      tools: Object.keys(tools),
      seconds: count('task-seconds', values['task-seconds']),
      signal: stopping.signal,
      logs,
    };
    const queue = Array.from({ length: runs }, (_, run) =>
      ids.map((id) => ({ id, run: run + 1 })),
    ).flat();
    const attempts: Attempt[] = [];
    const work = async (): Promise<void> => {
      for (let next = queue.shift(); next; next = queue.shift()) {
        stopping.signal.throwIfAborted();
        const { id, run } = next;
        const done = await attempt(app, id, run, options).catch(
          (error: unknown) => {
            if (!(error instanceof AgentError)) throw error;
            process.stderr.write(`${id}: ${error.message} It runs again.\n`);
            return attempt(app, id, run, options);
          },
        );
        attempts.push(done);
        process.stdout.write(
          `${done.failures.length === 0 ? 'pass' : 'FAIL'} ${id} ${String(run)} (${done.seconds.toFixed(0)} s, ${String(done.answer.toolCalls)} calls)\n${done.failures.map((failure) => `     ${failure}\n`).join('')}`,
        );
      }
    };
    await Promise.all(
      Array.from({ length: count('parallel', values.parallel) }, () =>
        work().catch((error: unknown) => {
          stopping.abort(error);
          throw error;
        }),
      ),
    );
    process.stdout.write(
      `\n${values.model}, ${String(ids.length)} tasks, ${((performance.now() - started) / 60_000).toFixed(1)} minutes.\n${report(attempts, runs)}`,
    );
    const digests = taskDigests();
    const results = {
      model: values.model,
      runs,
      tools,
      tasks: Object.fromEntries(
        ids.map((id) => [
          id,
          {
            digest: digests[id] ?? '',
            passed: attempts.filter(
              (one) => one.id === id && one.failures.length === 0,
            ).length,
          },
        ]),
      ),
    };
    if (
      ids.length === all.length &&
      values.model === defaultModel &&
      runs >= defaultRuns
    ) {
      writeResults(results);
      process.stdout.write('Wrote tools/mcp-evals/results.json.\n');
    }
    const problems = ruleProblems(results);
    if (problems.length > 0) {
      process.stdout.write(`${problems.join('\n')}\n`);
      process.exitCode = 1;
    }
  } finally {
    clearTimeout(limit);
    await app.stop();
  }
}

try {
  await main();
} catch (error) {
  process.stderr.write(
    `${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
}
