import {
  listNotificationChannels,
  updatePreferences,
} from '@notesapp/api-client';
import { useEffect, useEffectEvent } from 'react';
import { useLocalStore, useSession, useWorkspace } from '../app.tsx';
import { taskBadgeCount } from './task-badge.ts';
import { useNow } from '../shell/now.ts';
import { setChannelAttention } from './channel-attention.ts';
import { syncPushChannel } from './push.ts';

export default function TaskNotifications() {
  const { account, status, adoptPreferences } = useSession();
  const { state } = useWorkspace(),
    { store } = useLocalStore();
  const id = account?.accountId,
    preferences = account?.preferences.tasks;
  const workspace = state.status === 'ready' ? state.workspaceId : null;
  const instant = useNow(60_000);
  const date = new Intl.DateTimeFormat('en', {
    timeZone: preferences?.timeZone ?? 'UTC',
    dateStyle: 'short',
  }).format(instant);
  useEffect(() => {
    if (!id) return;
    let current = true;
    async function report() {
      if (document.visibilityState === 'hidden') return;
      const deviceTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (
        preferences?.timeZoneAutomatic !== false &&
        (!preferences?.timeZone ||
          new Intl.DateTimeFormat('en', {
            timeZone: preferences.timeZone,
          }).resolvedOptions().timeZone !== deviceTimeZone)
      ) {
        const answer = await updatePreferences({
          body: {
            tasks: { deviceTimeZone, version: preferences?.version ?? 0 },
          },
        });
        if (current && answer.data) adoptPreferences(answer.data);
      }
    }
    function refresh() {
      void report().catch(() => undefined);
    }
    refresh();
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      current = false;
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [
    id,
    preferences?.version,
    preferences?.timeZone,
    preferences?.timeZoneAutomatic,
    adoptPreferences,
  ]);
  useEffect(() => {
    if (!id || document.visibilityState === 'hidden') return;
    const controller = new AbortController();
    void listNotificationChannels({ signal: controller.signal })
      .then(({ data }) => {
        if (data && !controller.signal.aborted)
          setChannelAttention(id, data.channels);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [id, instant]);
  useEffect(() => {
    if (!id) return;
    const accountId = id;
    function renew() {
      if (document.visibilityState !== 'hidden')
        void syncPushChannel(accountId, false).catch(() => undefined);
    }
    renew();
    window.addEventListener('online', renew);
    document.addEventListener('visibilitychange', renew);
    return () => {
      window.removeEventListener('online', renew);
      document.removeEventListener('visibilitychange', renew);
    };
  }, [id]);
  const workspaces = state.status === 'ready' ? state.workspaces : [];
  const membershipKey = workspaces
    .map((w) => w.workspaceId + ':' + w.role)
    .sort()
    .join(',');
  const currentWorkspaces = useEffectEvent(() => workspaces);
  useEffect(() => {
    if (!('setAppBadge' in navigator)) return;
    if (!workspace || !id) {
      if (status === 'signed-out')
        void navigator.clearAppBadge?.().catch(() => undefined);
      return;
    }
    const workspaceId = workspace;
    let request = 0;
    async function read() {
      const latest = ++request;
      if (!id) return;
      const count = await taskBadgeCount(
        id,
        workspaceId,
        currentWorkspaces(),
        store,
        preferences?.timeZone ?? 'UTC',
      );
      if (latest === request && count !== null)
        await (count
          ? navigator.setAppBadge(count)
          : navigator.clearAppBadge());
    }
    const refresh = () => {
      void read().catch(() => undefined);
    };
    refresh();
    window.addEventListener('online', refresh);
    const off = store?.subscribe((change) => {
      if (
        change.accountId === id &&
        ['queue', 'task', 'reset'].includes(change.kind)
      )
        refresh();
    });
    return () => {
      request++;
      off?.();
      window.removeEventListener('online', refresh);
    };
  }, [
    id,
    status,
    workspace,
    membershipKey,
    store,
    date,
    preferences?.timeZone,
  ]);
  return null;
}
