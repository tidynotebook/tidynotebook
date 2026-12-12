import assert from 'node:assert/strict';
import test from 'node:test';
import { docsChangeProblem } from './check-docs-change.mjs';

await test('a user-facing change without a guide change fails', () => {
  const problem = docsChangeProblem(
    ['apps/server/src/mcp/task-tools.ts', 'apps/web/src/app.tsx'],
    'Adds a task filter.',
  );
  assert.ok(problem !== null);
  assert.match(problem, /apps\/server\/src\/mcp\/task-tools\.ts/);
  assert.doesNotMatch(problem, /app\.tsx/);
});

await test('a guide change or the marker passes', () => {
  const paths = ['packages/api-contract/openapi.yaml'];
  assert.equal(docsChangeProblem([...paths, 'docs/guide/api.md'], ''), null);
  assert.equal(docsChangeProblem(paths, 'Refactor.\n\n[No docs needed]'), null);
});

await test('tests, fixtures and other paths need no guide change', () => {
  assert.equal(
    docsChangeProblem(
      [
        'apps/server/src/routes/handlers.test.ts',
        'apps/server/src/mcp/fixtures/tool.json',
        'packages/core/src/tasks/model.ts',
      ],
      '',
    ),
    null,
  );
});

await test('each kind of surface counts', () => {
  for (const path of [
    'apps/server/src/routes/files.ts',
    'apps/server/src/config.ts',
    '.env.example',
    'docker-compose.yml',
    'docker/compose.mail.yaml',
    'apps/web/src/lib/settings-routes.ts',
    'packages/core/src/analytics/catalog.ts',
  ])
    assert.ok(docsChangeProblem([path], '') !== null, path);
});
