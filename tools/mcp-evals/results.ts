/** The recorded result of the last full run, and the rule that it must obey. */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createMcpTools } from '../../apps/server/src/mcp/registry.ts';
import { calendarFrom, evalTasks } from './tasks.ts';

export const command = 'pnpm eval:mcp';
export const defaultModel = 'claude-haiku-5-5';
export const defaultRuns = 3;

const file = join(import.meta.dirname, 'results.json');

export type Results = {
  readonly model: string;
  readonly runs: number;
  /** The digest of each tool that the model had. */
  readonly tools: Readonly<Record<string, string>>;
  /** The digest of each task, and how many of its runs passed. */
  readonly tasks: Readonly<
    Record<string, { readonly digest: string; readonly passed: number }>
  >;
};

/** JSON that does not depend on the order of the keys. */
function digest(value: unknown): string {
  const text = JSON.stringify(value, (_key, part: unknown) =>
    part !== null && typeof part === 'object' && !Array.isArray(part)
      ? Object.fromEntries(
          Object.entries(part).sort(([left], [right]) =>
            left < right ? -1 : 1,
          ),
        )
      : part,
  );
  return createHash('sha256').update(text).digest('hex').slice(0, 16);
}

/** One digest for each tool, over all that a client reads about it. */
export function toolDigests(
  definitions: readonly { readonly name: string }[] = createMcpTools(
    'https://pages.example.invalid',
  ).map((tool) => tool.definition),
): Record<string, string> {
  return Object.fromEntries(
    definitions.map((definition) => [definition.name, digest(definition)]),
  );
}

export function taskDigests(): Record<string, string> {
  return Object.fromEntries(
    evalTasks(calendarFrom(new Date(2030, 0, 9))).map(
      ({ id, prompt, workspaces }) => [id, digest({ prompt, workspaces })],
    ),
  );
}

export function writeResults(results: Results): void {
  // The seal makes a manual edit or a merge of two results visible.
  writeFileSync(
    file,
    `${JSON.stringify({ ...results, seal: digest(results) }, null, 2)}\n`,
  );
}

export function readResults(): Results & { readonly seal: string } {
  return JSON.parse(readFileSync(file, 'utf8'));
}

function differences(
  what: string,
  recorded: Readonly<Record<string, string | undefined>>,
  current: Readonly<Record<string, string | undefined>>,
): string[] {
  return [...new Set([...Object.keys(recorded), ...Object.keys(current)])]
    .filter((name) => recorded[name] !== current[name])
    .map((name) => `The ${what} ${name} changed after the last run.`);
}

/** Why a recorded result does not stand for the current tools. */
export function problemsOf(
  { seal, ...results }: Results & { readonly seal: string },
  tools: Readonly<Record<string, string>>,
  tasks: Readonly<Record<string, string>>,
): string[] {
  return [
    ...(seal === digest(results)
      ? []
      : ['The result file is not the output of one run.']),
    ...differences('tool', results.tools, tools),
    ...differences(
      'task',
      Object.fromEntries(
        Object.entries(results.tasks).map(([id, task]) => [id, task.digest]),
      ),
      tasks,
    ),
    ...ruleProblems(results),
  ];
}

/**
 * The rule comes from the measured variation. A task of the default model fails
 * by chance in about 1 of 50 runs, and seldom two times in three. One failure
 * thus means nothing. A task that fails most of its runs, or more than 1
 * failure in 20 over all tasks, shows a defect.
 */
export function ruleProblems({ runs, tasks }: Results): string[] {
  const all = Object.entries(tasks);
  const passed = all.reduce((sum, [, task]) => sum + task.passed, 0);
  return [
    ...all
      .filter(([, task]) => task.passed * 2 <= runs)
      .map(
        ([id, task]) =>
          `The task ${id} passed only ${String(task.passed)} of ${String(runs)} runs.`,
      ),
    ...(passed < all.length * runs * 0.95
      ? [
          `Only ${String(passed)} of ${String(all.length * runs)} runs passed. The least is 95 %.`,
        ]
      : []),
  ];
}
