import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import type { TaskCompletionList } from '@tidynotebook/api-client';

const session = process.env.BROWSER_TEST_SESSION;
const workspaceId = process.env.TASK_WORKSPACE_ID;
assert.ok(
  session && workspaceId,
  'Set BROWSER_TEST_SESSION and TASK_WORKSPACE_ID.',
);
const origin = process.env.BROWSER_TEST_ORIGIN ?? 'http://localhost:3000';
const tasksPath = '/w/' + workspaceId + '/tasks/';
const endpoint = '/api/workspaces/' + workspaceId + '/tasks/completions';
const author = randomUUID();

function browser(...args: string[]) {
  return execFileSync(
    'agent-browser',
    ['--session', String(session), ...args],
    {
      timeout: 30_000,
      encoding: 'utf8',
    },
  ).trim();
}

function entry(
  workspaceId: string,
  title: string,
  completedAt: string,
): TaskCompletionList['items'][number] {
  const taskId = randomUUID();
  const occurrenceId = randomUUID();
  return {
    task: {
      id: taskId,
      workspaceId,
      occurrenceId,
      title,
      description: '',
      due: null,
      assigneeId: null,
      repeat: null,
      source: null,
      reminders: [],
      priority: 4,
      position: '1',
      revision: 2,
      state: 'completed',
      createdBy: author,
      createdByGrant: null,
      trashedAt: null,
      trashToken: null,
    },
    completion: {
      id: randomUUID(),
      workspaceId,
      taskId,
      occurrenceId,
      due: null,
      completedBy: author,
      completedAt,
    },
  };
}

const first = entry(workspaceId, 'First older task', '2026-02-01T00:00:00Z');
const last = entry(workspaceId, 'Last older task', '2026-01-01T00:00:00Z');
browser('set', 'viewport', '1440', '900');
browser('open', new URL(tasksPath + 'inbox', origin).href);
browser('wait', `a[href="${tasksPath}completed"]`);
browser(
  'eval',
  `(() => {
    const fetchPage = window.fetch.bind(window);
    window.fetch = async (request, options) => {
      const url = new URL(request.url ?? request, location.origin);
      if (url.pathname !== ${JSON.stringify(endpoint)})
        return fetchPage(request, options);
      return url.searchParams.has('cursor')
        ? new Promise(resolve => {
            window.finishOlderPage = () => resolve(Response.json({
              items: [${JSON.stringify(last)}], nextCursor: null,
            }));
          })
        : Response.json({ items: [${JSON.stringify(first)}], nextCursor: 'next' });
    };
  })()`,
);
browser('click', `a[href="${tasksPath}completed"]`);

const button = `[...document.querySelectorAll('main button')]
  .find(button => button.textContent === 'Load older completions')`;
browser('wait', '--fn', `Boolean(${button})`);
browser('eval', `(window.olderButton = ${button}).focus()`);
browser('press', 'Enter');
browser('wait', '--fn', 'typeof window.finishOlderPage === "function"');
assert.equal(
  browser(
    'eval',
    `document.activeElement === window.olderButton &&
      window.olderButton.textContent === 'Loading older completions' &&
      window.olderButton.getAttribute('aria-disabled') === 'true'`,
  ),
  'true',
);
browser('eval', 'window.finishOlderPage()');
browser('wait', '--fn', `Boolean(${button})`);
assert.equal(
  browser('eval', 'document.activeElement === window.olderButton'),
  'true',
);
browser('press', 'Enter');
browser(
  'wait',
  '--fn',
  `document.activeElement?.id === 'task-completion-${last.completion.id}'`,
);
assert.equal(
  browser(
    'eval',
    `[...document.querySelectorAll('main [role="status"]')]
      .some(status => status.textContent === 'Loaded 1 older completion.')`,
  ),
  'true',
);
