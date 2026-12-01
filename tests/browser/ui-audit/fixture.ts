import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import {
  completeTask,
  configureClient,
  createApiKey,
  createFile,
  createInvitation,
  createNotificationChannel,
  createPublishedLink,
  createTask,
  createWorkspace,
  createWorkspaceInvites,
  deleteFile,
  finalizeAttachment,
  getAccount,
  getFile,
  listWorkspaces,
  readWorkspaceInviteLink,
  registerAccount,
  registerOAuthClient,
  signInWithPassword,
  updatePreferences,
  uploadAttachment,
  type CreateTaskInput,
} from '@notesapp/api-client';
import { markdownWordCount } from '@notesapp/markdown';
import {
  deletionOf,
  documentOf,
  firstSave,
} from '../../integration/support/documents.ts';

export const email = 'owner@example.com';
export const password =
  process.env.UI_AUDIT_PASSWORD ?? 'Workspace notes test 2026!';

export function data<T>(result: {
  data?: T;
  error?: unknown;
  response?: Response;
}) {
  assert.ok(
    result.data,
    `Fixture API ${result.response?.status ?? 'failed'}: ${JSON.stringify(result.error)}`,
  );
  return result.data;
}

function date(offset: number) {
  const value = new Date();
  value.setUTCDate(value.getUTCDate() + offset);
  return value.toISOString().slice(0, 10);
}

function pathOf(url: string) {
  const address = new URL(url);
  return address.pathname + address.search + address.hash;
}

export async function signIn(origin: string, address = email) {
  const result = await signInWithPassword({
    headers: { origin },
    body: { email: address, password },
  });
  data(result);
  assert.ok(result.response);
  return {
    origin,
    cookie: result.response.headers
      .getSetCookie()
      .map((value) => value.split(';')[0])
      .join('; '),
  };
}

export async function seed(origin: string): Promise<Fixture> {
  configureClient(origin, undefined);
  const headers = await signIn(origin);
  const owner = data(await getAccount({ headers }));
  const workspace = data(
    await createWorkspace({ headers, body: { name: 'Studio' } }),
  );
  const path = { workspaceId: workspace.workspaceId };
  const home = '/w/' + path.workspaceId;
  const workspaces = data(await listWorkspaces({ headers }));
  const personal = workspaces.workspaces.find((space) => space.personal);
  assert.ok(personal);

  async function workspaceInvite(address: string) {
    const invites = data(
      await createWorkspaceInvites({
        headers,
        path,
        body: { emails: [address], role: 'editor' },
      }),
    );
    const invitationId = invites.results[0]?.invitationId;
    assert.ok(invitationId);
    const invite = data(
      await readWorkspaceInviteLink({
        headers,
        path: { ...path, invitationId },
      }),
    );
    return new URL(invite.url);
  }

  const suffix = randomUUID().slice(0, 8);
  const memberEmail = `priya-${suffix}@example.com`;
  const memberInvite = await workspaceInvite(memberEmail);
  data(
    await registerAccount({
      headers: { origin },
      body: {
        invitation: memberInvite.hash.slice(1),
        password,
        name: 'Priya Shah',
      },
    }),
  );
  const memberHeaders = await signIn(origin, memberEmail);
  const member = data(await getAccount({ headers: memberHeaders }));
  const sameName = await workspaceInvite(`priya-second-${suffix}@example.com`);
  data(
    await registerAccount({
      headers: { origin },
      body: {
        invitation: sameName.hash.slice(1),
        password,
        name: 'Priya Shah',
      },
    }),
  );
  data(
    await updatePreferences({
      headers: memberHeaders,
      body: { tasks: { allWorkspaces: true } },
    }),
  );
  const join = await workspaceInvite(`member-${suffix}@example.com`);
  const invitation = data(
    await createInvitation({
      headers,
      body: { email: `invite-${suffix}@example.com` },
    }),
  );
  assert.ok(invitation.link);

  const deviceId = randomUUID();
  const imageId = randomUUID();
  const imagePath = `attachments/${imageId}-sample.png`;
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lKcAAAAASUVORK5CYII=',
    'base64',
  );
  const upload = data(
    await uploadAttachment({
      headers,
      path,
      body: { file: new File([png], 'sample.png', { type: 'image/png' }) },
    }),
  );
  data(
    await finalizeAttachment({
      headers,
      path: { ...path, objectId: upload.objectId },
      body: {
        path: imagePath,
        digest: upload.digest,
        fileId: imageId,
        revisionId: randomUUID(),
        mutationId: randomUUID(),
        deviceId,
      },
    }),
  );
  const planText = [
    '# Launch plan',
    '',
    'Plan the release with the group.',
    '',
    '- [ ] Review the budget',
    '- [x] Write the agenda',
    '- Contact the team',
    '',
    'See [[Meeting notes]] or [the checklist](https://example.com).',
    '',
  ].join('\n');
  const longText = Array.from(
    { length: 60 },
    (_, index) =>
      `## Section ${index + 1}\n\nThis section has enough text to check the note scroller. It stays visible as the reader moves through the note.\n`,
  ).join('\n');
  const tableText = '| Item | State |\n| --- | --- |\n| Notebook | Ready |\n';
  const notes = [
    ['Launch plan.md', planText],
    [
      'Meeting notes.md',
      '# Meeting notes\n\nWrite the agenda and confirm the dates.\n',
    ],
    ['Projects/Long note.md', longText],
    ['Projects/Ideas.md', '# Ideas\n\nCollect ideas for the next release.\n'],
    ['Personal/Reading/Notebook.md', '# Notebook\n\nPersonal reference.\n'],
    ['Trash sample.md', '# Trash sample\n\nA disposable note.\n'],
    ['Projects/Tables.md', tableText],
    ['Projects/Picture.md', `# Picture\n\n![Audit sample](../${imagePath})\n`],
  ];
  const files = [];
  for (const [notePath, content] of notes) {
    assert.ok(notePath && content);
    const fileId = randomUUID(),
      revisionId = randomUUID();
    data(
      await createFile({
        headers,
        path,
        body: {
          fileId,
          path: notePath,
          revisionId,
          deviceId,
          mutationId: randomUUID(),
          document: firstSave(content),
        },
      }),
    );
    files.push({ fileId, path: notePath });
    if (notePath === 'Trash sample.md') {
      const saved = data(
        await getFile({
          headers,
          path: { ...path, fileId },
          query: { content: 'full' },
        }),
      );
      assert.ok(saved.head?.document);
      data(
        await deleteFile({
          headers: { ...headers, 'if-match': `"${revisionId}"` },
          path: { ...path, fileId },
          body: {
            revisionId: randomUUID(),
            deviceId,
            mutationId: randomUUID(),
            document: deletionOf(documentOf(saved.head.document)),
          },
        }),
      );
    }
  }
  const [plan, meeting, long, ideas, , , table, picture] = files;
  assert.ok(plan && meeting && long && ideas && table && picture);
  const publication = data(
    await createPublishedLink({
      headers,
      path,
      body: { scope: { kind: 'note', fileId: table.fileId } },
    }),
  );

  let position = 0;
  async function task(title: string, fields: Partial<CreateTaskInput> = {}) {
    position += 1;
    const answer = data(
      await createTask({
        path,
        headers,
        body: {
          id: randomUUID(),
          occurrenceId: randomUUID(),
          deviceId,
          mutationId: randomUUID(),
          position: `a${position}`,
          title,
          ...fields,
        },
      }),
    );
    assert.equal(answer.kind, 'applied');
    return answer.task;
  }
  await task('Pay the parking fine', {
    due: { date: date(-1) },
    assigneeId: owner.accountId,
  });
  const invoice = await task('Send the November invoice', {
    due: { date: date(0), time: '23:59' },
    priority: 1,
    assigneeId: owner.accountId,
    description: 'Check the total and send the invoice to the finance team.',
  });
  await task('Water the plants', { due: { date: date(0) } });
  await task('Read the meeting notes', { due: { date: date(0) } });
  await task('Write the agenda');
  await task('Check the calendar');
  const recurring = await task('Review the budget', {
    due: { date: date(7) },
    repeat: {
      pattern: { frequency: 'monthly', on: { ordinal: 2, weekday: 2 } },
      interval: 1,
      anchor: date(7),
    },
    assigneeId: member.accountId,
  });
  await task('Order supplies', {
    due: { date: date(4) },
    assigneeId: member.accountId,
  });
  const completed = await task('File the receipts', { due: { date: date(0) } });
  data(
    await completeTask({
      headers,
      path: { ...path, taskId: completed.id },
      body: {
        mutationId: randomUUID(),
        deviceId,
        seenRevision: completed.revision,
        occurrenceId: completed.occurrenceId,
        completionId: randomUUID(),
      },
    }),
  );
  data(
    await createNotificationChannel({
      headers,
      body: {
        kind: 'ntfy',
        name: 'Desk',
        publicConfig: { server: 'https://example.invalid', topic: 'tasks' },
      },
    }),
  );

  data(
    await createApiKey({
      headers,
      body: { name: 'Audit program', expiresInDays: 7 },
    }),
  );
  const oauth = data(
    await registerOAuthClient({
      body: {
        client_name: 'Audit client',
        redirect_uris: ['https://example.com/audit-callback'],
        token_endpoint_auth_method: 'none',
        grant_types: ['authorization_code'],
      },
    }),
  );
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: oauth.client_id,
    redirect_uri: 'https://example.com/audit-callback',
    resource: origin + '/mcp',
    scope: 'notes:read',
    code_challenge_method: 'S256',
    code_challenge: createHash('sha256')
      .update('a'.repeat(43))
      .digest('base64url'),
  });

  return {
    home,
    personal: '/w/' + personal.workspaceId,
    workspaceId: path.workspaceId,
    memberEmail,
    plan: `${home}/notes/${plan.fileId}`,
    planId: plan.fileId,
    planWords: markdownWordCount(planText),
    meeting: `${home}/notes/${meeting.fileId}`,
    long: `${home}/notes/${long.fileId}`,
    ideas: `${home}/notes/${ideas.fileId}`,
    table: `${home}/notes/${table.fileId}`,
    tableText,
    picture: `${home}/notes/${picture.fileId}`,
    reader: '/published/' + publication.token,
    join: pathOf(join.href),
    invitation: pathOf(invitation.link),
    oauth: '/api/auth/oauth2/authorize?' + query.toString(),
    invoiceId: invoice.id,
    recurringId: recurring.id,
    files,
  };
}

export type Fixture = {
  home: string;
  personal: string;
  workspaceId: string;
  memberEmail: string;
  plan: string;
  planId: string;
  planWords: number;
  meeting: string;
  long: string;
  ideas: string;
  table: string;
  tableText: string;
  picture: string;
  reader: string;
  join: string;
  invitation: string;
  oauth: string;
  invoiceId: string;
  recurringId: string;
  files: { fileId: string; path: string }[];
};
