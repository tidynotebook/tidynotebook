import { useEffect, useState, type ComponentType, type ReactNode } from 'react';
import type { LocalStore } from '@tidynotebook/sync';
import { loadUntilReady } from '../lib/load-until-ready.ts';
import { watchTypedFields } from '../pwa/input-hold.ts';
import { openTab, type OpenTab } from '../pwa/open-tab.ts';

export type UpdateNoticeProps = {
  readonly store: LocalStore | null;
  readonly ownerId: string;
  /** The server needs a newer application before this tab syncs again. */
  readonly required: boolean;
  readonly onFlushDrafts: () => Promise<void>;
  readonly onStopQueue: () => Promise<void>;
};

/**
 * The start of the update notice, which holds the tab open for an update.
 *
 * The notice itself loads right after the first render, before a new version
 * waits. The tab then has the code in memory when a release removes the file.
 */
export function UpdateNotice(props: UpdateNoticeProps): ReactNode {
  const [loaded, setLoaded] = useState<{
    readonly View: ComponentType<UpdateNoticeProps & { readonly tab: OpenTab }>;
  } | null>(null);
  const [tab, setTab] = useState<OpenTab | null>(null);

  useEffect(watchTypedFields, []);

  useEffect(() => {
    const opened = openTab();
    setTab(opened);
    return opened.close;
  }, []);

  useEffect(
    () =>
      loadUntilReady(
        () => import('./pwa-notices.tsx'),
        ({ UpdateNoticeView }) => setLoaded({ View: UpdateNoticeView }),
      ),
    [],
  );

  return loaded !== null && tab !== null ? (
    <loaded.View {...props} tab={tab} />
  ) : null;
}
