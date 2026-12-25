import assert from 'node:assert/strict';
import test from 'node:test';
import { Window } from 'happy-dom';
import { Activity, act, createElement, type ReactNode } from 'react';
import type {
  SyncNoticesClientMessage,
  SyncNoticesServerMessage,
} from '@tidynotebook/api-client';
import { openBoundNote } from '@tidynotebook/editor';
import { createSyncEngine } from '@tidynotebook/sync';
import { SessionContext } from '../../app/session-context.ts';
import { NoticesContext } from '../../app/sync-context.ts';
import { readCachedAccount } from '../../lib/cached-account.ts';
import type { TabNotices } from '../../pwa/notices.ts';
import { createScreenNote } from './screen-note.ts';
import { useEditorLiveBinding, useNoteAccess } from './use-live-note.ts';

const page = new Window();
for (const [name, value] of Object.entries({
  window: page,
  document: page.document,
  navigator: page.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, name, { value, configurable: true });
const { createRoot } = await import('react-dom/client');

/** Shows one note over a stream that the test drives. */
function openLiveNote() {
  const sent: SyncNoticesClientMessage[] = [];
  let hear: (message: SyncNoticesServerMessage | null) => void = () => {};
  let changeAccount: () => void = () => {};
  const notices: TabNotices = {
    createEngine: createSyncEngine,
    gate: { hold: async () => true, release: async () => {} },
    interval: () => 60_000,
    register: () => () => {},
    open: () => {},
    requestPull: () => {},
    queued: () => {},
    opened: () => null,
    served: () => [],
    onServed: () => () => {},
    suspend: async () => {},
    onAccountChanged: (listener) => {
      changeAccount = listener;
      return () => {};
    },
    consentChanged: () => {},
    sendLive: (message) => sent.push(message),
    onLive: (listener) => {
      hear = listener;
      return () => {};
    },
    stop: async () => {},
  };
  const screen = createScreenNote(() => openBoundNote(null, 'Text'));
  const accepted = { get: () => true, subscribe: () => () => {} };
  const work = {
    flush: async () => {},
    frozen: () => false,
    stored: () => true,
  };
  const store = {
    mergeNoteWork: async () => ({ bytes: new Uint8Array(), epoch: 1 }),
  };
  const freeze = async (): Promise<void> => {};
  const seen: { readOnly: boolean; status: string | null }[] = [];
  function Note(): ReactNode {
    const access = useNoteAccess(false);
    const live = useEditorLiveBinding({
      workspaceId: 'area',
      fileId: 'note',
      epoch: 1,
      accepted,
      hold: screen.holdNote,
      store,
      accountId: 'me',
      work,
      readOnly: access.readOnlyRef,
      freeze,
      onAccess: access.setLiveRole,
    });
    seen.push({ readOnly: access.readOnly, status: live.status });
    return null;
  }
  const account = readCachedAccount(
    JSON.stringify({
      accountId: 'me',
      preferences: { appearance: 'system' },
    }),
  );
  assert.ok(account);
  const session = {
    status: 'signed-in',
    account,
    error: null,
    confirmed: true,
    ended: false,
    refresh: () => {},
    recheck: () => {},
    signOut: () => Promise.resolve(),
    adoptPreferences: () => {},
    adoptProfileName: () => {},
  } as const;
  const root = createRoot(document.createElement('div'));
  const show = (mode: 'visible' | 'hidden'): void =>
    act(() =>
      root.render(
        createElement(
          SessionContext.Provider,
          { value: session },
          createElement(
            NoticesContext.Provider,
            { value: notices },
            createElement(Activity, { mode, children: createElement(Note) }),
          ),
        ),
      ),
    );

  show('visible');
  return {
    seen,
    show,
    joins: () => sent.filter((message) => message.kind === 'joinNote'),
    receive: (message: SyncNoticesServerMessage | null) =>
      act(() => hear(message)),
    changeAccount: () => act(() => changeAccount()),
    close: () => act(() => root.unmount()),
  };
}

await test('a note that starts again does not keep the access that it lost before', () => {
  const { seen, show, joins, receive, close } = openLiveNote();
  const [join] = joins();
  assert.ok(join);
  receive({ kind: 'noteAccess', roomId: join.roomId, access: 'removed' });
  assert.equal(seen.at(-1)?.readOnly, true);
  show('hidden');
  show('visible');
  assert.deepEqual(seen.at(-1), { readOnly: false, status: 'Reconnecting' });
  assert.equal(joins().length, 2);
  close();
});

await test('an open note can be written again after the unlock of the account', () => {
  const { seen, joins, receive, changeAccount, close } = openLiveNote();
  const [join] = joins();
  assert.ok(join);
  const { roomId } = join;
  receive({ kind: 'noteAccess', roomId, access: 'removed' });
  changeAccount();
  receive({ kind: 'noteStopped', roomId, reason: 'forbidden' });
  assert.equal(joins().length, 2);
  assert.equal(seen.at(-1)?.readOnly, true);

  changeAccount();
  assert.equal(joins().length, 3);
  assert.equal(seen.at(-1)?.readOnly, true);
  receive({ kind: 'noteJoined', roomId, epoch: 1, role: 'editor' });
  assert.equal(seen.at(-1)?.readOnly, false);
  close();
});

await test('a note without live editing shows no connection state after a reconnect', () => {
  const { seen, joins, receive, close } = openLiveNote();
  const [join] = joins();
  assert.ok(join);
  const { roomId } = join;
  receive({ kind: 'noteStopped', roomId, reason: 'collaboration_off' });
  assert.equal(seen.at(-1)?.status, null);
  receive(null);
  receive({ kind: 'ready', accountId: 'me' });
  assert.deepEqual(seen.at(-1), { readOnly: false, status: null });
  assert.equal(joins().length, 1);
  close();
});
