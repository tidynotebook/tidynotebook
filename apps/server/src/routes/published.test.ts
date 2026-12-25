import assert from 'node:assert/strict';
import test from 'node:test';
import fastify from 'fastify';
import type { PublishedLink, ReaderRefusalCause } from '@tidynotebook/core';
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
