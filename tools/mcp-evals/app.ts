/** The local application of this worktree, with one new account for each task. */
import { spawn } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { createInterface } from 'node:readline';
import {
  acceptWorkspaceInvite,
  completeTask,
  configureClient,
  createFile,
  createInvitation,
  createPublishedLink,
  createTask,
  createWorkspace,
  createWorkspaceInvites,
  deleteFile,
  deleteWorkspace,
  exchangeOAuthToken,
  getFile,
  giveOAuthConsent,
  listCompletions,
  listDeletedFiles,
  listFiles,
  listMyWorkspaceInvites,
  listPublishedLinks,
  listTasks,
  listWorkspaces,
  registerAccount,
  registerOAuthClient,
  removeOwnAccount,
  signInWithPassword,
  updateFile,
  updatePreferences,
  type WorkspaceTask,
} from '@tidynotebook/api-client';
import {
  connect,
  registrationOf,
  runningCopy,
  serverOf,
} from '../local/dev/postgres.ts';
import { account } from '../local/dev/settings.ts';
import { originOf, stateOf } from '../local/dev/worktree.ts';
import { documentOf, emptyDocument, saveOf } from '../performance/documents.ts';
import { record } from '../workspace.mjs';
import type { Seed, SeedTask, State, TaskState } from './tasks.ts';

const worktree = resolve(import.meta.dirname, '../..');
const redirect = 'https://client.example/callback';
const scope = 'notes:read notes:write tasks:read tasks:write';
const deviceId = 'mcp-evals';

type Headers = { readonly cookie: string; readonly origin: string };

/** One account, its session and its MCP token. */
export type Person = {
  readonly email: string;
  readonly headers: Headers;
  readonly token: string;
  /** The workspaces of the seed that another account owns. */
  readonly foreign: string[];
};

export type App = {
  readonly origin: string;
  readonly newPerson: () => Promise<Person>;
  readonly plant: (
    person: Person,
    workspaces: Readonly<Record<string, Seed>>,
  ) => Promise<void>;
  readonly removePerson: (person: Person) => Promise<void>;
  readonly stop: () => Promise<void>;
};

function need<T>(
  answer: {
    readonly data?: T | undefined;
    readonly error?: unknown;
    readonly response?: Response;
  },
  what: string,
): T {
  if (answer.data === undefined)
    throw new Error(
      `The application refused to ${what}: ${String(answer.response?.status)} ${JSON.stringify(answer.error)}`,
    );
  return answer.data;
}

function cookieOf(response: Response | undefined): string {
  return (response?.headers.getSetCookie() ?? [])
    .map((value) => value.split(';')[0] ?? '')
    .filter((value) => !value.endsWith('='))
    .join('; ');
}

const save = () => ({
  revisionId: randomUUID(),
  mutationId: randomUUID(),
  deviceId,
});

function runDev(command: readonly string[]) {
  return spawn(
    process.execPath,
    ['--conditions=source', join(worktree, 'tools/local/dev.mjs'), ...command],
    { cwd: worktree, stdio: ['ignore', 'pipe', 'inherit'] },
  );
}

/**
 * Starts `pnpm dev`, unless it runs already in this worktree. The end of the
 * run removes the database and the files only when this start made them.
 */
async function startApplication(): Promise<() => Promise<void>> {
  const client = await connect(serverOf(process.env), 'dev');
  const running = await runningCopy(client, worktree);
  const isNew =
    (await registrationOf(client, worktree)) === null &&
    !existsSync(stateOf(worktree));
  await client.end();
  if (running?.command === 'preview')
    throw new Error('Stop "pnpm preview" first. The tasks run on "pnpm dev".');
  if (running !== null) return () => Promise.resolve();
  const child = runDev(['dev']);
  const exited = once(child, 'exit');
  async function stop(): Promise<void> {
    child.kill('SIGTERM');
    await exited;
    if (!isNew) return;
    const reset = runDev(['dev', 'reset']);
    reset.stdout.resume();
    await once(reset, 'exit');
    if (reset.exitCode !== 0)
      throw new Error('The local database stays. Run "pnpm dev reset".');
  }
  const lines = createInterface({ input: child.stdout });
  try {
    await new Promise<void>((ready, fail) => {
      lines.on('line', (line) => {
        if (line.startsWith('Tidy Notebook is ready')) ready();
        if (line.startsWith('The server did not start')) fail(new Error(line));
      });
      child.once('exit', () => fail(new Error('"pnpm dev" stopped.')));
    });
  } catch (error) {
    await stop();
    throw error;
  }
  return stop;
}

async function originOfApplication(): Promise<string> {
  const client = await connect(serverOf(process.env), 'dev');
  const registration = await registrationOf(client, worktree);
  await client.end();
  if (registration === null)
    throw new Error('This worktree has no application.');
  return originOf(registration, 'dev');
}

type Session = {
  readonly origin: string;
  readonly owner: Headers;
  readonly clientId: string;
};

async function mcpToken(
  { origin, clientId }: Session,
  headers: Headers,
): Promise<string> {
  const verifier = randomBytes(32).toString('base64url');
  const resource = `${origin}/mcp`;
  const query = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirect,
    scope,
    state: randomUUID(),
    resource,
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256',
  });
  const asked = await fetch(
    `${origin}/api/auth/oauth2/authorize?${query.toString()}`,
    { headers },
  );
  const { url } = record(await asked.json());
  if (typeof url !== 'string')
    throw new Error(`The authorization failed: ${String(asked.status)}.`);
  const consent = need(
    await giveOAuthConsent({
      headers,
      body: {
        accept: true,
        oauth_query: new URL(url, origin).search.slice(1),
      },
    }),
    'give the consent',
  );
  const token = need(
    await exchangeOAuthToken({
      headers: { origin },
      body: {
        grant_type: 'authorization_code',
        client_id: clientId,
        code: new URL(consent.url).searchParams.get('code') ?? '',
        code_verifier: verifier,
        redirect_uri: redirect,
        resource,
      },
    }),
    'give a token',
  );
  return token.access_token;
}

async function newPerson(session: Session): Promise<Person> {
  const { origin, owner } = session;
  const email = `person-${randomUUID()}@example.com`;
  const invited = need(
    await createInvitation({ headers: owner, body: { email } }),
    'invite an account',
  );
  const registered = await registerAccount({
    headers: { origin },
    body: {
      invitation: new URL(invited.link ?? '', origin).hash.slice(1),
      password: account.password,
      name: 'Robin',
    },
  });
  need(registered, 'make an account');
  const headers = { origin, cookie: cookieOf(registered.response) };
  need(
    await updatePreferences({
      headers,
      body: {
        tasks: {
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
          timeZoneAutomatic: false,
        },
      },
    }),
    'set the time zone',
  );
  return {
    email,
    headers,
    token: await mcpToken(session, headers),
    foreign: [],
  };
}

/** Makes a workspace of the first account in which the person only reads. */
async function foreignWorkspace(
  owner: Headers,
  person: Person,
  name: string,
): Promise<string> {
  const { workspaceId } = need(
    await createWorkspace({ headers: owner, body: { name } }),
    'make a workspace',
  );
  person.foreign.push(workspaceId);
  need(
    await createWorkspaceInvites({
      headers: owner,
      path: { workspaceId },
      body: { emails: [person.email], role: 'viewer' },
    }),
    'invite to a workspace',
  );
  const invitation = need(
    await listMyWorkspaceInvites({ headers: person.headers }),
    'list the invitations',
  ).invitations[0];
  if (invitation === undefined) throw new Error('An invitation is missing.');
  need(
    await acceptWorkspaceInvite({
      headers: person.headers,
      path: { invitationId: invitation.invitationId },
    }),
    'accept an invitation',
  );
  return workspaceId;
}

export async function openApp(): Promise<App> {
  const stop = await startApplication();
  const origin = await originOfApplication();
  configureClient(origin, undefined);
  const signedIn = await signInWithPassword({
    headers: { origin },
    body: account,
  });
  need(signedIn, 'sign in');
  const owner = { origin, cookie: cookieOf(signedIn.response) };
  const oauthClient = need(
    await registerOAuthClient({
      headers: { origin },
      body: {
        client_name: 'MCP evaluation',
        redirect_uris: [redirect],
        token_endpoint_auth_method: 'none',
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
        scope,
      },
    }),
    'register a client',
  );
  const session = {
    origin,
    owner,
    clientId: String(oauthClient.client_id),
  };

  async function plant(
    person: Person,
    workspaces: Readonly<Record<string, Seed>>,
  ): Promise<void> {
    for (const [name, seed] of Object.entries(workspaces)) {
      const own = (await workspacesOf(person.headers)).find(
        (workspace) => nameOf(workspace) === name,
      );
      const workspaceId =
        own?.workspaceId ??
        (seed.readOnly === true
          ? await foreignWorkspace(owner, person, name)
          : need(
              await createWorkspace({
                headers: person.headers,
                body: { name },
              }),
              'make a workspace',
            ).workspaceId);
      await plantWorkspace(
        seed.readOnly === true ? owner : person.headers,
        workspaceId,
        seed,
      );
    }
  }

  async function removePerson(person: Person): Promise<void> {
    for (const workspaceId of person.foreign)
      await deleteWorkspace({ headers: owner, path: { workspaceId } });
    await removeOwnAccount({
      headers: person.headers,
      body: { password: account.password },
    });
  }

  return {
    origin,
    newPerson: () => newPerson(session),
    plant,
    removePerson,
    stop,
  };
}

async function plantWorkspace(
  headers: Headers,
  workspaceId: string,
  seed: Seed,
): Promise<void> {
  const files = new Map<string, { fileId: string; head: string }>();
  for (const [path, value] of Object.entries({
    ...seed.notes,
    ...seed.trash,
  })) {
    const [first = '', ...later] = typeof value === 'string' ? [value] : value;
    const fileId = randomUUID();
    let next = saveOf(emptyDocument(), first);
    let { revision } = need(
      await createFile({
        headers,
        path: { workspaceId },
        body: { ...save(), fileId, path, document: next.save },
      }),
      `make the note ${path}`,
    );
    for (const text of later) {
      next = saveOf(next.document, text);
      ({ revision } = need(
        await updateFile({
          headers: { ...headers, 'if-match': `"${revision.revisionId}"` },
          path: { workspaceId, fileId },
          body: { ...save(), document: next.save },
        }),
        `save the note ${path}`,
      ));
    }
    files.set(path, { fileId, head: revision.revisionId });
  }
  for (const path of Object.keys(seed.trash ?? {})) {
    const { fileId = '', head = '' } = files.get(path) ?? {};
    const held = need(
      await getFile({ headers, path: { workspaceId, fileId } }),
      `read the note ${path}`,
    ).head;
    if (held?.document == null || held.epoch === null)
      throw new Error(`The note ${path} has no document.`);
    const { observed, epoch } = saveOf(
      documentOf(held.document, held.epoch),
      held.text ?? '',
    ).save;
    need(
      await deleteFile({
        headers: { ...headers, 'if-match': `"${head}"` },
        path: { workspaceId, fileId },
        body: { ...save(), document: { update: null, epoch, observed } },
      }),
      `delete the note ${path}`,
    );
  }
  for (const [path, expiresAt] of Object.entries(seed.shared ?? {}))
    need(
      await createPublishedLink({
        headers,
        path: { workspaceId },
        body: {
          scope: { kind: 'note', fileId: files.get(path)?.fileId ?? '' },
          password: randomUUID(),
          ...(expiresAt === null ? {} : { expiresAt }),
        },
      }),
      `share the note ${path}`,
    );
  for (const task of seed.tasks ?? [])
    await plantTask(headers, workspaceId, task);
}

async function plantTask(
  headers: Headers,
  workspaceId: string,
  { title, description, date, time, priority, repeat, completed }: SeedTask,
): Promise<void> {
  const taskId = randomUUID();
  const occurrenceId = randomUUID();
  need(
    await createTask({
      headers,
      path: { workspaceId },
      body: {
        mutationId: randomUUID(),
        deviceId,
        id: taskId,
        occurrenceId,
        position: 'z',
        title,
        ...(description === undefined ? {} : { description }),
        ...(date === undefined
          ? {}
          : { due: { date, ...(time === undefined ? {} : { time }) } }),
        ...(priority === undefined ? {} : { priority }),
        ...(repeat === undefined ? {} : { repeat }),
      },
    }),
    `make the task ${title}`,
  );
  if (completed === true)
    need(
      await completeTask({
        headers,
        path: { workspaceId, taskId },
        body: {
          mutationId: randomUUID(),
          deviceId,
          seenRevision: 1,
          occurrenceId,
          completionId: randomUUID(),
        },
      }),
      `complete the task ${title}`,
    );
}

async function workspacesOf(headers: Headers) {
  return need(await listWorkspaces({ headers }), 'list the workspaces')
    .workspaces;
}

function nameOf(workspace: { name: string; personal: boolean }): string {
  return workspace.personal ? 'Personal' : workspace.name;
}

function taskState(task: WorkspaceTask, completions: number): TaskState {
  return {
    state: task.trashedAt === null ? task.state : 'trashed',
    date: task.due?.date ?? null,
    time: task.due?.time ?? null,
    priority: task.priority,
    description: task.description,
    repeat: task.repeat,
    reminders: task.reminders.map(({ id: _id, ...reminder }) =>
      reminder.kind === 'absolute'
        ? { kind: reminder.kind, date: reminder.date, time: reminder.time }
        : reminder,
    ),
    completions,
  };
}

/** Everything that a task can change, by one readable key for each thing. */
export async function readState({ headers }: Person): Promise<State> {
  const state: Record<string, State[string]> = {};
  const put = (key: string, value: State[string]): void => {
    let free = key;
    for (let copy = 2; free in state; copy += 1) free = `${key} (${copy})`;
    state[free] = value;
  };
  for (const workspace of await workspacesOf(headers)) {
    const name = nameOf(workspace);
    const path = { workspaceId: workspace.workspaceId };
    const query = { limit: 100 };
    const [files, trash, open, trashed, completed, links] = await Promise.all([
      listFiles({ headers, path, query }),
      listDeletedFiles({ headers, path, query }),
      listTasks({ headers, path, query: { ...query, list: 'open' } }),
      listTasks({ headers, path, query: { ...query, list: 'trash' } }),
      listCompletions({ headers, path, query }),
      workspace.role === 'owner'
        ? listPublishedLinks({ headers, path })
        : { data: { links: [] } },
    ]);
    const paths = new Map<string, string>();
    for (const file of need(files, 'list the notes').files) {
      paths.set(file.fileId, file.path);
      const { head } = need(
        await getFile({ headers, path: { ...path, fileId: file.fileId } }),
        'read a note',
      );
      put(`note ${name}/${file.path}`, head?.text ?? '');
    }
    for (const file of need(trash, 'list the trash').files)
      put(`trash ${name}/${file.path}`, '');
    const { items } = need(completed, 'list the completed tasks');
    const tasks = new Map(
      [
        ...items.map(({ task }) => task),
        ...need(open, 'list the tasks').tasks,
        ...need(trashed, 'list the deleted tasks').tasks,
      ].map((task) => [task.id, task]),
    );
    for (const task of tasks.values())
      put(
        `task ${name}/${task.title}`,
        taskState(
          task,
          items.filter((item) => item.task.id === task.id).length,
        ),
      );
    for (const link of need(links, 'list the published links').links)
      put(
        `link ${name}/${link.scope.kind === 'note' ? paths.get(link.scope.fileId) : link.scope.path}`,
        link.expiresAt ?? 'no end',
      );
  }
  return state;
}
