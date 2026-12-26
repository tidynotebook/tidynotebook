import {
  createWorkspace,
  listWorkspaceMembers,
  type Workspace,
} from '@tidynotebook/api-client';
import { contentDigest } from '@tidynotebook/core';
import type { AccessRecoveryCopy, LocalStore } from '@tidynotebook/sync';
import { mustShow } from '../app/shown-account.ts';
import { newNoteDraft } from './new-note-draft.ts';
import { persistRecoveredNote } from './persist-recovered-note.ts';
import { baseNameOf, cleanNoteBaseName } from './note-name.ts';
import { readAllWorkspaces } from './workspace-pages.ts';

export type WorkspaceRecoveryNotice = {
  readonly message: string;
  readonly note?: { readonly workspaceId: string; readonly fileId: string };
};

/**
 * The words of a workspace that this device keeps outside the store. `drop`
 * removes them after they are in another place.
 */
export type TypedWords = (
  accountId: string,
  workspaceId: string,
  removed: boolean,
) => Promise<{
  readonly copies: readonly AccessRecoveryCopy[];
  readonly drop: () => void;
}>;

const pending = new Map<string, Promise<WorkspaceRecoveryNotice | null>>();
/** When the person left each workspace in this tab. */
const left = new Map<string, number>();
/**
 * How long a loss counts as the leave of the person. More than one list answer
 * can report the same loss, and a later loss is the act of another person.
 */
const leaveMs = 60_000;
const flushes = new Map<string, Set<() => Promise<void>>>();

/** Notes that the person leaves a workspace. The result takes it back. */
export function noteLeaving(workspaceId: string): () => void {
  left.set(workspaceId, Date.now());
  return () => left.delete(workspaceId);
}

export function registerAccessFlush(
  workspaceId: string,
  flush: () => Promise<void>,
): () => void {
  const registered = flushes.get(workspaceId) ?? new Set();
  registered.add(flush);
  flushes.set(workspaceId, registered);
  return () => {
    registered.delete(flush);
    if (registered.size === 0) flushes.delete(workspaceId);
  };
}

async function recoveryId(value: string): Promise<string> {
  const digest = await contentDigest(value);
  return `${digest.slice(0, 8)}-${digest.slice(8, 12)}-4${digest.slice(13, 16)}-a${digest.slice(17, 20)}-${digest.slice(20, 32)}`;
}

/** The list of workspaces states the number of members when it is above one. */
const isOwn = ({ role, memberCount = 1 }: Workspace): boolean =>
  role === 'owner' && memberCount === 1;

/** Whether the server says that no other person is in the workspace now. */
async function isAlone(
  accountId: string,
  { workspaceId }: Workspace,
): Promise<boolean> {
  mustShow(accountId);
  const { data, response } = await listWorkspaceMembers({
    path: { workspaceId },
  });
  // The person lost the workspace, or it is gone.
  if (response?.status === 403 || response?.status === 404) return false;
  // With no answer, a new workspace would be one too many.
  if (data === undefined) throw new Error('The members are not known.');
  return data.memberCount === 1;
}

async function findOrMakeHome(accountId: string): Promise<Workspace> {
  mustShow(accountId);
  // Another tab or device can have made the workspace a moment ago.
  const { data } = await readAllWorkspaces();
  for (const space of data?.workspaces.filter(isOwn) ?? [])
    if (await isAlone(accountId, space)) return space;
  mustShow(accountId);
  const created =
    data && (await createWorkspace({ body: { name: 'Recovered text' } }));
  if (created?.data === undefined)
    throw new Error('No workspace can hold the recovered text.');
  return created.data;
}

/**
 * The workspace that takes kept text. No other person can see it: it is the
 * personal one, or one with no other member, or a new one. The server says who
 * is in each one. With no answer, this throws and the text stays where it is.
 */
export async function homeFor(
  accountId: string,
  workspaces: readonly Workspace[],
): Promise<Workspace> {
  const personal = workspaces.find((space) => space.personal && isOwn(space));
  if (personal && (await isAlone(accountId, personal))) return personal;
  const find = () => findOrMakeHome(accountId);
  const { locks } = navigator;
  return locks == null
    ? find()
    : locks.request(`notesapp:workspace-access:${accountId}`, find);
}

const keptText = ({ text }: AccessRecoveryCopy): Promise<string> =>
  Promise.resolve(text);

/** Writes each copy as a note of `home`, and answers where they are. */
export async function keepAsNotes(
  store: Pick<LocalStore, 'listHeldPaths'>,
  accountId: string,
  old: Pick<Workspace, 'workspaceId' | 'name'>,
  { workspaceId, name: homeName }: Workspace,
  copies: readonly AccessRecoveryCopy[],
  textOf = keptText,
  writeCopy = persistRecoveredNote,
): Promise<WorkspaceRecoveryNotice> {
  const folder = `From ${cleanNoteBaseName(old.name)}`;
  const paths = (await store.listHeldPaths(accountId, workspaceId)).map(
    (file) => file.path,
  );
  let firstId: string | undefined;
  for (const copy of copies) {
    const fileId = await recoveryId(
      JSON.stringify([
        `${accountId}:${old.workspaceId}`,
        copy.identity,
        copy.path,
        copy.text,
      ]),
    );
    firstId ??= fileId;
    const name = cleanNoteBaseName(
      baseNameOf(copy.path).replace(/\.md$/iu, ''),
    );
    const path = await writeCopy(
      newNoteDraft({
        accountId,
        workspaceId,
        path: `${folder}/${name}.md`,
        text: await textOf(copy),
        ids: { fileId, workingCopyId: fileId },
      }),
      folder,
      name,
      paths,
    );
    paths.push(path);
  }
  return {
    message: `Your unsent text is in ${homeName}, in the folder ${folder}.`,
    ...(firstId === undefined
      ? {}
      : { note: { workspaceId, fileId: firstId } }),
  };
}

export function recoverWorkspaceAccess(
  store: Pick<
    LocalStore,
    'workspaceAccessCopies' | 'clearWorkspaceAccess' | 'listHeldPaths'
  >,
  accountId: string,
  old: Workspace,
  remaining: readonly Workspace[],
  removed: boolean,
  /** The text of a copy for a person. */
  textOf: (copy: AccessRecoveryCopy) => Promise<string>,
  typedIn: TypedWords,
  writeCopy = persistRecoveredNote,
): Promise<WorkspaceRecoveryNotice | null> {
  const scope = `${accountId}:${old.workspaceId}`;
  const running = pending.get(scope);
  if (running !== undefined) return running;
  const flushResults = Promise.allSettled(
    [...(flushes.get(old.workspaceId) ?? [])].map((flush) => flush()),
  );
  async function recover(): Promise<WorkspaceRecoveryNotice | null> {
    for (const result of await flushResults)
      if (result.status === 'rejected') throw result.reason;
    let destination: Workspace | undefined;
    const accessNotice = removed
      ? Date.now() - (left.get(old.workspaceId) ?? 0) < leaveMs
        ? `You left ${old.name}.`
        : `You no longer have access to ${old.name}.`
      : null;
    let notice: WorkspaceRecoveryNotice | null =
      accessNotice === null ? null : { message: accessNotice };
    const typed = await typedIn(accountId, old.workspaceId, removed);
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const stored = await store.workspaceAccessCopies(
        accountId,
        old.workspaceId,
      );
      const copies = [...stored, ...typed.copies];
      if (copies.length > 0) {
        destination ??= await homeFor(accountId, remaining);
        const kept = await keepAsNotes(
          store,
          accountId,
          old,
          destination,
          copies,
          textOf,
          writeCopy,
        );
        notice =
          accessNotice === null
            ? kept
            : { ...kept, message: `${accessNotice} ${kept.message}` };
      }
      if (
        await store.clearWorkspaceAccess(
          accountId,
          old.workspaceId,
          stored,
          removed,
        )
      ) {
        typed.drop();
        return notice;
      }
    }
    throw new Error('The local copy changed during recovery.');
  }
  const locks = navigator.locks;
  const next = (
    locks == null
      ? recover()
      : locks.request(`notesapp:workspace-access:${scope}`, recover)
  ).finally(() => {
    pending.delete(scope);
  });
  pending.set(scope, next);
  return next;
}
