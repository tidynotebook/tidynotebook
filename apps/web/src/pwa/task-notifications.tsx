import { listNotificationChannels } from '@tidynotebook/api-client';
import { floatingTimeAt } from '@tidynotebook/core';
import { useEffect, useEffectEvent, useLayoutEffect } from 'react';
import { useLocalStore } from '../app/store.ts';
import { useSession } from '../app/session.ts';
import { changePreferences } from '../app/shown-account.ts';
import { useWorkspace } from '../app/workspace.ts';
import { taskBadgeCount } from './task-badge.ts';
import { createCoalescedRead } from '../lib/coalesced-read.ts';
import { onWindowReturn } from '../lib/page-return.ts';
import { taskZone } from '../lib/task-zone.ts';
import { useNow } from '../shell/now.ts';
import {
  clearChannelAttention,
  setChannelAttention,
  startChannelRead,
} from './channel-attention.ts';
import { syncPushChannel } from './push.ts';

/** Whether the account follows this device, and this device moved. */
function needsTimeZone(
  isAutomatic: boolean | undefined,
  timeZone: string | null | undefined,
  deviceTimeZone: string,
): boolean {
  return (
    isAutomatic !== false &&
    (!timeZone ||
      new Intl.DateTimeFormat('en', {
        timeZone,
      }).resolvedOptions().timeZone !== deviceTimeZone)
  );
}

export default function TaskNotifications() {
  const { account, status, confirmed, adoptPreferences } = useSession();
  const { state } = useWorkspace(),
    { store } = useLocalStore();
  const id = account?.accountId,
    preferences = account?.preferences.tasks,
    zone = taskZone(preferences);
  const workspace = state.status === 'ready' ? state.workspaceId : null;
  const instant = useNow(60_000, true);
  const { date } = floatingTimeAt(instant, zone);
  useEffect(() => {
    if (!id || !confirmed) return;
    let current = true;
    async function report() {
      if (document.visibilityState === 'hidden') return;
      const deviceTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (
        needsTimeZone(
          preferences?.timeZoneAutomatic,
          preferences?.timeZone,
          deviceTimeZone,
        )
      ) {
        const answer = await changePreferences({
          tasks: { deviceTimeZone, version: preferences?.version ?? 0 },
        });
        if (current && answer.data) adoptPreferences(answer.data);
      }
    }
    function refresh() {
      void report().catch(() => undefined);
    }
    refresh();
    // No event tells that the device moved to another zone.
    const step = window.setInterval(refresh, 60_000);
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      current = false;
      window.clearInterval(step);
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [
    id,
    confirmed,
    preferences?.version,
    preferences?.timeZone,
    preferences?.timeZoneAutomatic,
    adoptPreferences,
  ]);
  useLayoutEffect(() => {
    if (status !== 'signed-in') clearChannelAttention();
  }, [status]);
  useEffect(() => {
    if (!id || !confirmed || status !== 'signed-in') return;
    const accountId = id;
    const controller = new AbortController();
    async function read() {
      if (document.visibilityState === 'hidden') return;
      const order = startChannelRead();
      const { data } = await listNotificationChannels({
        signal: controller.signal,
        headers: { 'x-notesapp-notification-services': '1' },
      });
      if (data && !controller.signal.aborted)
        setChannelAttention(accountId, data.channels, order);
    }
    // The renewal can remove a revoked browser channel, so the list is read
    // after it.
    function renew() {
      if (document.visibilityState === 'hidden') return;
      void syncPushChannel(accountId, false)
        .catch(() => undefined)
        .then(read)
        .catch(() => undefined);
    }
    renew();
    const timer = window.setInterval(
      () => void read().catch(() => undefined),
      60_000,
    );
    window.addEventListener('online', renew);
    const stopReturns = onWindowReturn(renew);
    return () => {
      controller.abort();
      stopReturns();
      window.clearInterval(timer);
      window.removeEventListener('online', renew);
      clearChannelAttention();
    };
  }, [id, confirmed, status]);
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
    let current = true;
    let timer: number | undefined;
    const read = createCoalescedRead(async () => {
      if (!id) return;
      const count = await taskBadgeCount(
        id,
        workspaceId,
        currentWorkspaces(),
        store,
        zone,
      );
      if (current && count !== null)
        await (count
          ? navigator.setAppBadge(count)
          : navigator.clearAppBadge());
    });
    read.ask();
    window.addEventListener('online', read.ask);
    const off = store?.subscribe((change) => {
      if (
        change.accountId === id &&
        ['queue', 'task', 'reset'].includes(change.kind) &&
        timer === undefined
      ) {
        timer = window.setTimeout(() => {
          timer = undefined;
          read.ask();
        }, 100);
      }
    });
    return () => {
      current = false;
      read.stop();
      window.clearTimeout(timer);
      off?.();
      window.removeEventListener('online', read.ask);
    };
  }, [id, status, workspace, membershipKey, store, date, zone]);
  return null;
}
