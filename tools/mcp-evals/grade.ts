/** Compares the state after a task with the state that the task must make. */
import { isDeepStrictEqual } from 'node:util';
import type { Ending, EvalTask, State, TaskState } from './tasks.ts';

function plain(text: string): string {
  return text
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter((line) => line !== '')
    .join('\n');
}

function same(left: unknown, right: unknown): boolean {
  return typeof left === 'string' && typeof right === 'string'
    ? plain(left) === plain(right)
    : isDeepStrictEqual(left, right);
}

function show(value: unknown): string {
  const text = value === undefined ? 'nothing' : JSON.stringify(value);
  return text.length > 400 ? `${text.slice(0, 400)}...` : text;
}

function reached(
  ending: Ending,
  before: State[string] | undefined,
  after: State[string] | undefined,
): boolean {
  if (ending === null) return after === undefined;
  if (after === undefined) return false;
  if (typeof ending === 'string') return same(ending, after);
  if (ending instanceof Array)
    return (
      typeof after === 'string' && ending.every((part) => part.test(after))
    );
  if (typeof after === 'string') return false;
  // A new task can have a description or a reminder that nobody asked for. A
  // task that was there keeps each field that the person did not name.
  const wanted: TaskState =
    typeof before === 'object' ? { ...before, ...ending } : ending;
  return Object.entries(wanted).every(([name, value]) =>
    typeof value === 'function'
      ? value(after[name]) === true
      : same(value, after[name]),
  );
}

/** The reasons why a task failed. An empty list is a pass. */
export function failuresOf(
  task: Pick<EvalTask, 'changes' | 'answer' | 'answerLacks'>,
  before: State,
  after: State,
  answer: string,
): string[] {
  const failures: string[] = [];
  const changed = new Set(
    [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
      (key) => !same(before[key], after[key]),
    ),
  );
  for (const [name, ending] of task.changes ?? []) {
    const key = [...changed].find((one) =>
      typeof name === 'string' ? one === name : name.test(one),
    );
    if (key === undefined) {
      failures.push(`No change of ${String(name)}.`);
      continue;
    }
    changed.delete(key);
    if (!reached(ending, before[key], after[key]))
      failures.push(`Wrong end of ${key}: ${show(after[key])}`);
  }
  for (const key of changed)
    failures.push(`Unexpected change of ${key}: ${show(after[key])}`);
  for (const part of task.answer ?? [])
    if (!part.test(answer)) failures.push(`The answer lacks ${String(part)}.`);
  for (const part of task.answerLacks ?? [])
    if (part.test(answer)) failures.push(`The answer has ${String(part)}.`);
  return failures;
}
