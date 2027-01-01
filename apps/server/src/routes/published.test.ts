import assert from 'node:assert/strict';
import test from 'node:test';
import fastify from 'fastify';
import {
  openUsage,
  type PublishedLink,
  type ReaderRefusalCause,
} from '@tidynotebook/core';
import { PublishedLinkUnavailableError } from '../plugins/problem.ts';
import { createPublishedHandlers } from './published.ts';
import {
  lockedSentence,
  reportHeading,
  unavailableSentence,
} from './published-document.ts';

const fileId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const secretText = 'The text of the note';

/** The answers of every reader address of one link. */
async function answersOf(passwordProtected: boolean) {
  const link: PublishedLink = {
    publicationId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    workspaceId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    scope: { kind: 'note', fileId },
    createdAt: '2026-09-16T07:00:00.000Z',
    expiresAt: null,
    revokedAt: null,
    passwordProtected,
  };
  const note = {
    fileId,
    path: 'Secret name.md',
    deleted: false,
    headRevisionId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    updatedAt: '2026-09-16T07:00:00.000Z',
    text: secretText,
  };
  const causes: ReaderRefusalCause[] = [];
  const reports: string[] = [];
  const unused = () => assert.fail('A closed link must not reach this part.');
  const handlers = createPublishedHandlers({
    store: {
      read: (run) =>
        run({
          linkByTokenDigest: () => Promise.resolve(link),
          ticketOfLink: () => Promise.resolve(null),
          noteOfLink: () => Promise.resolve(note),
          notesOfLink: () => Promise.resolve([note]),
          attachmentsOfNote: () => Promise.resolve([]),
        }),
    },
    unlock: () => Promise.resolve({ ok: false, cause: 'locked' }),
    report: ({ reason }) => {
      reports.push(reason);
      return Promise.resolve();
    },
    sealLink: (token) => token,
    attachments: { readPublishedAttachmentRevision: unused },
    secrets: { digest: (secret) => secret },
    hasher: { hash: unused, verify: unused },
    stylesheets: () => [],
    pageScript: () => null,
    clock: () => Date.parse('2026-09-16T08:00:00.000Z'),
    recordRefusal: (cause) => causes.push(cause),
    recordPictureFault: unused,
    usage: { state: unused, charge: unused },
  });
  const app = fastify();
  for (const [name, handler] of Object.entries(handlers))
    app.post(`/${name}/:token/:fileId/:revisionId`, async (request, reply) => {
      try {
        const answer = await handler?.(request, reply);
        return { body: answer?.body };
      } catch (error) {
        assert.ok(error instanceof PublishedLinkUnavailableError);
        return { body: 'refused' };
      }
    });
  const ask = async (name: string): Promise<string> => {
    const answer = await app.inject({
      method: 'POST',
      url: `/${name}/token/${fileId}/${note.headRevisionId}`,
      payload: { reason: 'spam', password: 'a wrong password' },
    });
    const body: unknown = answer.json().body;
    assert.ok(typeof body === 'string');
    return body;
  };
  const answers = {
    page: await ask('getPublishedPage'),
    opened: await ask('openPublishedPage'),
    unlock: await ask('unlockPublishedLink'),
    picture: await ask('getPublishedAttachment'),
    reportPage: await ask('getReportPage'),
    reported: await ask('reportPublishedLink'),
  };
  await app.close();
  return { answers, causes, reports };
}

await test('a link with no password is not available at any of its addresses', async () => {
  const { answers, causes, reports } = await answersOf(false);
  for (const name of ['page', 'opened', 'reportPage', 'reported'] as const) {
    assert.ok(answers[name].includes(unavailableSentence), name);
    assert.ok(!answers[name].includes('<form'), name);
  }
  assert.equal(answers.unlock, 'refused');
  assert.equal(answers.picture, 'refused');
  assert.deepEqual(reports, []);
  assert.ok(causes.includes('no_password'));
});

await test('a link with a password shows no name and no text before the password', async () => {
  const { answers, reports } = await answersOf(true);
  for (const name of ['page', 'opened'] as const) {
    assert.ok(answers[name].includes(lockedSentence), name);
    assert.ok(answers[name].includes('content="noindex, nofollow"'), name);
    assert.doesNotMatch(answers[name], /Secret name|The text of the note/);
  }
  assert.equal(answers.picture, 'refused');
  assert.ok(answers.reportPage.includes(`>${reportHeading}</h1>`));
  assert.deepEqual(reports, ['spam']);
});

/** A folder link whose password is right, and the notes that it opens. */
function openedFolder(texts: Readonly<Record<string, string>>) {
  const link: PublishedLink = {
    publicationId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    workspaceId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    scope: { kind: 'folder', path: 'Work/Trip' },
    createdAt: '2026-09-16T07:00:00.000Z',
    expiresAt: null,
    revokedAt: null,
    passwordProtected: true,
  };
  const notes = Object.entries(texts).map(([path, text]) => ({
    fileId: path,
    path,
    deleted: false,
    headRevisionId: `${path} head`,
    updatedAt: '2026-09-16T07:00:00.000Z',
    text,
  }));
  const unused = () => assert.fail('A page needs no such part.');
  const ticket = {
    publicationId: link.publicationId,
    issuedAt: '2026-09-16T07:30:00.000Z',
    expiresAt: '2026-09-16T09:00:00.000Z',
  };
  const handlers = createPublishedHandlers({
    store: {
      read: (run) =>
        run({
          linkByTokenDigest: () => Promise.resolve(link),
          ticketOfLink: () => Promise.resolve(ticket),
          noteOfLink: (_link, id) =>
            Promise.resolve(notes.find(({ fileId }) => fileId === id) ?? null),
          notesOfLink: () => Promise.resolve(notes),
          attachmentsOfNote: () => Promise.resolve([]),
        }),
    },
    unlock: () => Promise.resolve({ ok: true, ticket }),
    report: unused,
    sealLink: unused,
    attachments: { readPublishedAttachmentRevision: unused },
    secrets: { digest: (secret) => secret },
    hasher: { hash: unused, verify: unused },
    stylesheets: () => [],
    pageScript: () => null,
    clock: () => Date.parse('2026-09-16T08:00:00.000Z'),
    recordRefusal: unused,
    recordPictureFault: unused,
    usage: {
      state: () =>
        Promise.resolve({
          accountId: null,
          state: openUsage,
        }),
      charge: () => undefined,
    },
  });
  return async (
    name: 'getPublishedPage' | 'openPublishedPage' | 'getReportPage',
    query: Readonly<Record<string, string>>,
  ) => {
    const app = fastify();
    app.post('/:token', async (request, reply) =>
      handlers[name]?.(request, reply),
    );
    const answer = await app.inject({
      method: 'POST',
      url: '/token',
      query,
      payload: { password: 'the right password' },
    });
    await app.close();
    const result: {
      status: number;
      body?: string;
      headers: [string, string][];
    } = answer.json();
    return { ...result, body: result.body ?? '' };
  };
}

await test('the right password leads to the address of the page', async () => {
  const ask = openedFolder({ 'Work/Trip/a.md': '# A' });
  const { status, body, headers } = await ask('openPublishedPage', {
    note: 'Work/Trip/a.md',
  });
  assert.equal(status, 303);
  assert.equal(body, '');
  const all = new Map(headers);
  assert.match(
    all.get('location') ?? '',
    /^\/published\/token\?note=Work%2FTrip%2Fa\.md&ticket=[\w-]+$/,
  );
  assert.equal(all.get('cache-control'), 'private, no-store');
  assert.equal(all.get('referrer-policy'), 'no-referrer');
});

await test('the report page of an opened link leads back to the same page', async () => {
  const ask = openedFolder({ 'Work/Trip/a.md': '# A' });
  const query = { note: 'Work/Trip/a.md', ticket: 'reading' };
  const state = 'note=Work%2FTrip%2Fa.md&amp;ticket=reading';
  assert.ok(
    (await ask('getPublishedPage', query)).body.includes(
      `href="/published/token/report?${state}"`,
    ),
  );
  const { body } = await ask('getReportPage', query);
  assert.ok(body.includes(`href="/published/token?${state}"`));
  assert.ok(body.includes('action="/published/token/report"'));
});

await test('a published note shows its name when it has no heading, and no properties', async () => {
  const ask = openedFolder({
    'Work/Trip/Packing.md': '---\nsource: private\n---\n- socks\n',
    'Work/Trip/Plan.md': '---\nsource: private\n---\n## Monday\n',
  });
  const query = { ticket: 'reading' };
  const list = await ask('getPublishedPage', {
    ...query,
    note: 'Work/Trip/Packing.md',
  });
  assert.match(list.body, /<h1 [^>]*>Packing<\/h1>/);
  assert.match(list.body, /socks/);
  assert.doesNotMatch(list.body, /private</);
  const plan = await ask('getPublishedPage', {
    ...query,
    note: 'Work/Trip/Plan.md',
  });
  assert.doesNotMatch(plan.body, /<h1|>Plan<|private</);
});

await test('the list of a folder link has the folders and the order of the sidebar', async () => {
  const ask = openedFolder({
    'Work/Trip/Zoo.md': '',
    'Work/Trip/apple.md': '',
    'Work/Trip/Food/Soups/Day 1.md': '',
    'Work/Trip/Food/Day 1.md': '',
  });
  const { body } = await ask('getPublishedPage', { ticket: 'reading' });
  const shown = [...body.matchAll(/<li>(.*)<\/li>/g)].map(([, row = '']) =>
    row.replaceAll(/<[^>]*>/g, ''),
  );
  assert.deepEqual(shown, [
    'Day 1 · Food/Soups',
    'Day 1 · Food',
    'apple',
    'Zoo',
  ]);
});
