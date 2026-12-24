/** Runs the jobs of jobs.ts on the local application and counts their cost. */
import process from 'node:process';
import { parseArgs } from 'node:util';
import { record } from '../workspace.mjs';
import { openApp, readState, type App, type Person } from './app.ts';
import { failuresOf } from './grade.ts';
import { jobs, jobSeed, type Json } from './jobs.ts';
import { calendarFrom } from './tasks.ts';

const help = `Usage: pnpm eval:mcp:replay [--json]

Does ${String(jobs(calendarFrom(new Date())).length)} real jobs with the MCP tools of this worktree. No model takes part, so
a run costs nothing. It shows the number of calls and the size of the answers,
and fails when a job does not reach its end.

The run uses "pnpm dev" of this worktree, and starts it when it does not run.
At its end it removes its account, and also the local database when this run
made it.
`;

type Cost = { calls: number; characters: number; tokens: number; ms: number };

const uuid = /[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}/gi;

/** An estimate: a UUID is about 22 tokens, other text has 4 characters each. */
function tokensOf(text: string): number {
  const ids = text.match(uuid)?.length ?? 0;
  return Math.ceil(ids * 22 + (text.length - ids * 36) / 4);
}

async function rpc(
  app: App,
  person: Person,
  method: string,
  params: Json,
): Promise<Json> {
  const answer = await fetch(`${app.origin}/mcp`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${person.token}`,
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const body = record(await answer.json());
  if (body.result === undefined)
    throw new Error(`${method}: ${JSON.stringify(body.error)}`);
  return record(body.result);
}

function textOf(result: Json): string {
  const content: unknown = result.content;
  return Array.isArray(content)
    ? content.map((part: unknown) => String(record(part).text)).join('\n')
    : '';
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      json: { type: 'boolean', default: false },
      help: { type: 'boolean', default: false },
    },
  });
  if (values.help) return void process.stdout.write(help);
  const app = await openApp();
  const person = await app.newPerson();
  try {
    const calendar = calendarFrom(new Date());
    await app.plant(person, jobSeed(calendar));
    const definitions = JSON.stringify(
      (await rpc(app, person, 'tools/list', {})).tools,
    );
    const costs: Record<string, Cost> = {};
    let state = await readState(person);
    let failed = false;
    for (const job of jobs(calendar)) {
      const cost: Cost = { calls: 0, characters: 0, tokens: 0, ms: 0 };
      costs[job.id] = cost;
      const call = async (name: string, input: Json): Promise<Json> => {
        const started = performance.now();
        const result = await rpc(app, person, 'tools/call', {
          name,
          arguments: input,
        });
        const text = textOf(result);
        cost.calls += 1;
        cost.characters += text.length;
        cost.tokens += tokensOf(text) + tokensOf(JSON.stringify(input));
        cost.ms += performance.now() - started;
        if (result.isError === true) throw new Error(`${name}: ${text}`);
        return record(result.structuredContent);
      };
      let answer = '';
      const failures: string[] = [];
      try {
        answer = await job.run({ call });
      } catch (error) {
        failures.push(error instanceof Error ? error.message : String(error));
      }
      const after = await readState(person);
      failures.push(...failuresOf(job, state, after, answer));
      state = after;
      failed ||= failures.length > 0;
      if (!values.json)
        process.stdout.write(
          `${failures.length === 0 ? 'pass' : 'FAIL'} ${job.id.padEnd(22)}${String(cost.calls).padStart(3)} calls ${String(cost.tokens).padStart(7)} tokens ${cost.ms.toFixed(0).padStart(6)} ms\n${failures.map((failure) => `     ${failure}\n`).join('')}`,
        );
    }
    const total = Object.values(costs).reduce((sum, cost) => ({
      calls: sum.calls + cost.calls,
      characters: sum.characters + cost.characters,
      tokens: sum.tokens + cost.tokens,
      ms: sum.ms + cost.ms,
    }));
    process.stdout.write(
      values.json
        ? `${JSON.stringify({ definitions: { characters: definitions.length, tokens: tokensOf(definitions) }, total, costs }, null, 2)}\n`
        : `\nTool list: ${String(definitions.length)} characters, about ${String(tokensOf(definitions))} tokens.\nAll jobs: ${String(total.calls)} calls, about ${String(total.tokens)} tokens, ${(total.ms / 1000).toFixed(1)} s.\n`,
    );
    if (failed) process.exitCode = 1;
  } finally {
    await app.removePerson(person);
    await app.stop();
  }
}

await main();
