import assert from 'node:assert/strict';
import test from 'node:test';
import {
  command,
  problemsOf,
  readResults,
  taskDigests,
  toolDigests,
} from './results.ts';

await test('a real model completed the tasks with the MCP tools as they are now', () => {
  assert.deepEqual(
    problemsOf(readResults(), toolDigests(), taskDigests()),
    [],
    `The recorded result does not prove that a model can use these tools. Run "${command}" on a computer with a login of the claude command, correct what fails, and commit tools/mcp-evals/results.json.`,
  );
});

await test('a changed tool, a manual edit and a failed task each break the recorded result', () => {
  const recorded = readResults();
  const [name = ''] = Object.keys(recorded.tools);
  const [id = ''] = Object.keys(recorded.tasks);
  const tools = { ...recorded.tools, [name]: 'changed' };
  const seal = 'The result file is not the output of one run.';
  const problems = (results: typeof recorded, current = recorded.tools) =>
    problemsOf(results, current, taskDigests());

  assert.deepEqual(problems(recorded, tools), [
    `The tool ${name} changed after the last run.`,
  ]);
  assert.deepEqual(problems({ ...recorded, tools }, tools), [seal]);
  assert.deepEqual(
    problems({
      ...recorded,
      tasks: {
        ...recorded.tasks,
        [id]: { digest: taskDigests()[id] ?? '', passed: 1 },
      },
    }),
    [seal, `The task ${id} passed only 1 of ${String(recorded.runs)} runs.`],
  );
});
