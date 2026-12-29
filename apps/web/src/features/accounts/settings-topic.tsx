import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { hiddenSectionTitles } from '../../lib/settings-routes.ts';
import { listsWaitMs, SettingsListsContext } from './settings-lists-context.ts';
import { SettingsTopicContext } from './settings-topic-context.ts';

/** One page of Settings. Its lists show together, so none pushes another. */
export function SettingsTopic({
  page,
  children,
}: {
  readonly page: Parameters<typeof hiddenSectionTitles>[0];
  readonly children: ReactNode;
}): ReactNode {
  const hiddenTitles = hiddenSectionTitles(page);
  return (
    <SettingsTopicContext value={{ hiddenTitles, helpSection: null }}>
      <SettingsLists key={page?.path}>{children}</SettingsLists>
    </SettingsTopicContext>
  );
}

function SettingsLists({
  children,
}: {
  readonly children: ReactNode;
}): ReactNode {
  const [lists, setLists] = useState<Readonly<Record<string, boolean>>>({});
  const [isShown, setIsShown] = useState(false);
  const read = Object.values(lists);
  if (!isShown && read.length > 0 && read.every(Boolean)) setIsShown(true);
  useEffect(() => {
    const timer = setTimeout(() => setIsShown(true), listsWaitMs);
    return () => clearTimeout(timer);
  }, []);
  const context = useMemo(
    () => ({
      isShown,
      report: (id: string, isRead: boolean) =>
        setLists((held) =>
          held[id] === isRead ? held : { ...held, [id]: isRead },
        ),
    }),
    [isShown],
  );
  return (
    <SettingsListsContext value={context}>{children}</SettingsListsContext>
  );
}
