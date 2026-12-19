import { CloseIcon, IconButton, Notice } from '@tidynotebook/ui';
import { useState, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import { useSession } from '../../app/session.ts';
import { searchWithSettings } from '../../lib/settings-address.ts';
import { useOpenSettings } from '../../shell/settings-modal.tsx';

/** The public guide. A self-hosted installation runs the same Core. */
const guide = 'https://docs.tidynotebook.com/';

const linkClass =
  'inline-flex h-compact-control items-center whitespace-nowrap text-secondary no-underline hover:underline coarse:h-touch-target';

function dismissed(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === 'dismissed';
  } catch {
    return false;
  }
}

function dismiss(key: string): void {
  try {
    window.localStorage.setItem(key, 'dismissed');
  } catch {
    // The hint stays closed on this page if storage is unavailable.
  }
}

const headingRegions = 'section, [role="dialog"], aside, main';

/**
 * The nearest heading that a person can see, so focus does not move to a
 * hidden dialog title when the hint goes away.
 */
function visibleHeading(from: Element): HTMLElement | null {
  for (
    let region = from.closest(headingRegions);
    region;
    region = region.parentElement?.closest(headingRegions) ?? null
  ) {
    const heading = Array.from(
      region.querySelectorAll<HTMLElement>('h1, h2, h3'),
    ).find((item) => !item.closest('.sr-only'));
    if (heading) return heading;
  }
  // The docked task panel has no heading: the task list heading takes focus.
  return (
    Array.from(document.querySelectorAll<HTMLElement>('main h1, main h2')).find(
      (item) => !item.closest('.sr-only'),
    ) ?? null
  );
}

/**
 * A short hint about a setting that a feature needs. It has one primary link
 * to the setting and, when the guide has a page for the topic, a link to it.
 * Dismiss keeps it closed for the account on this browser.
 */
export function SetupHint({
  id,
  message,
  settings,
  docs,
}: {
  readonly id: string;
  readonly message: string;
  readonly settings: { readonly page: string; readonly label: string };
  readonly docs?: { readonly path: string; readonly label: string };
}): ReactNode {
  const accountId = useSession().account?.accountId ?? '';
  const key = `notesapp.setup-hint.${id}.${accountId}`;
  const [closed, setClosed] = useState(() => dismissed(key));
  const openSettings = useOpenSettings();
  const { pathname, search } = useLocation();
  if (closed) return null;
  return (
    <Notice
      compact
      alignMark="start"
      message={
        <>
          <span>{message}</span>{' '}
          <a
            href={`${pathname}${searchWithSettings(search, settings.page)}`}
            className={`${linkClass} text-accent`}
            onClick={(event) => {
              if (
                event.metaKey ||
                event.ctrlKey ||
                event.altKey ||
                event.shiftKey
              )
                return;
              event.preventDefault();
              openSettings(settings.page, event.currentTarget);
            }}
          >
            {settings.label}
          </a>
          {docs && (
            <>
              {' '}
              <a
                href={guide + docs.path}
                target="_blank"
                rel="noreferrer"
                className={`${linkClass} text-muted`}
                aria-label={docs.label + ', opens in a new tab'}
              >
                {docs.label}
              </a>
            </>
          )}
        </>
      }
    >
      <IconButton
        glyph={<CloseIcon />}
        label="Dismiss hint"
        onClick={(event) => {
          const heading = visibleHeading(event.currentTarget);
          if (heading && !heading.hasAttribute('tabindex'))
            heading.setAttribute('tabindex', '-1');
          heading?.focus({ preventScroll: true });
          dismiss(key);
          setClosed(true);
        }}
      />
    </Notice>
  );
}

/** The guide section about notification channels. */
export const reminderChannelsGuide = {
  path: 'tasks/#user-content-send-reminders-to-a-notification-service',
  label: 'How reminders reach you',
} as const;
