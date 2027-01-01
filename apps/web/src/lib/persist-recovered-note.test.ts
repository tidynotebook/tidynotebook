import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { configureClient } from '@tidynotebook/api-client';
import { showAccount } from '../app/shown-account.ts';
import { newNoteDraft } from './new-note-draft.ts';
import { persistRecoveredNote } from './persist-recovered-note.ts';

const fileId = '20000000-0000-4000-8000-000000000000';
const accountId = '30000000-0000-4000-8000-000000000000';
const show = (accountId: string) =>
  showAccount({ accountId, confirmed: true, recheck: () => undefined });
show(accountId);
const draft = newNoteDraft({
  accountId,
  workspaceId: '10000000-0000-4000-8000-000000000000',
  path: 'From Team/Plan.md',
  text: 'Text.',
  ids: { fileId, workingCopyId: fileId },
});

/** Saves the note while the creates get these answers, and gives their bodies. */
async function save(
  t: TestContext,
  answers: readonly (() => Response)[],
): Promise<{ readonly path: Promise<string>; readonly creates: string[] }> {
  configureClient('https://notes.invalid', undefined);
  const creates: string[] = [];
  t.mock.method(globalThis, 'fetch', async (request: Request) => {
    if (request.method === 'POST') {
      const answer = answers[creates.length];
      creates.push(await request.text());
      return answer === undefined ? assert.fail('No more creates.') : answer();
    }
    return request.url.includes(fileId)
      ? Response.json({ code: 'not_found' }, { status: 404 })
      : Response.json({ files: [], nextCursor: null });
  });
  const path = persistRecoveredNote(draft, 'From Team', 'Plan', []);
  await path.catch(() => {});
  return { path, creates };
}

const created = () => Response.json({}, { status: 201 });
const lost = () => {
  throw new TypeError('Failed to fetch');
};
const unavailable = () =>
  Response.json({ code: 'storage_unavailable' }, { status: 503 });

for (const [name, first] of Object.entries({ lost, unavailable }))
  await test(`a create with the answer "${name}" is sent again as the same save`, async (t) => {
    const { path, creates } = await save(t, [first, created]);
    assert.equal(await path, 'From Team/Plan.md');
    assert.equal(creates.length, 2);
    assert.equal(creates[1], creates[0]);
  });

await test('a create that fails two times gives an error', async (t) => {
  const { path, creates } = await save(t, [lost, lost]);
  await assert.rejects(path, /could not be saved/);
  assert.equal(creates.length, 2);
});

await test('a refused create is not sent again', async (t) => {
  const refused = () => Response.json({ code: 'quota' }, { status: 403 });
  const { path, creates } = await save(t, [refused]);
  await assert.rejects(path, /could not be saved/);
  assert.equal(creates.length, 1);
});

await test('a create is not sent again after its account left the page', async (t) => {
  t.after(() => show(accountId));
  const leaves = () => {
    show('other');
    return unavailable();
  };
  const { path, creates } = await save(t, [leaves, created]);
  await assert.rejects(path, /The account left this page/);
  assert.equal(creates.length, 1);
});
