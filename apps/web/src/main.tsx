/**
 * Web application entry point.
 *
 * Points the generated client at the serving origin, so the application,
 * REST, authentication, and sync share one origin with cookie sessions.
 * Theme paint is already handled by the inline page script; the provider in
 * `app.tsx` keeps it in sync from here on.
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { getAccount } from '@tidynotebook/api-client';
import { prepareDigests } from '@tidynotebook/core';
import { installTooltips, trackFocusInput } from '@tidynotebook/ui';
import { AppProviders } from './app.tsx';
import { keptAccountId } from './app/kept-account.ts';
import { startClient } from './app/shown-account.ts';
import { askWorkspaceList } from './app/workspace-list.ts';
import { AppRouter } from './router.tsx';
import { loadSignIn } from './sign-in-module.ts';
import { registerServiceWorker } from './pwa/lifecycle.ts';
import { startSyncTab } from './pwa/sync-tab.ts';
import './tailwind.css';
import { askEarly } from './lib/early-list.ts';
import { askSetupStatus, startsAtSignIn } from './lib/sign-in-start.ts';
import { removeRetiredWritingTips } from './lib/retired-writing-tips.ts';
import { scheduleErrorReports } from './lib/error-reports-start.ts';
import { reportStartLoadFailure } from './lib/start-load-failure.ts';

trackFocusInput(document);
installTooltips();
removeRetiredWritingTips();
startClient(window.location.origin);
const initialAccount = getAccount();
const kept = keptAccountId();
const initialWorkspaces = askEarly(kept, () => askWorkspaceList(0));
if (kept === null && startsAtSignIn(window.location.pathname)) {
  askSetupStatus();
  void loadSignIn().catch(() => undefined);
}
scheduleErrorReports(
  initialAccount.then(
    ({ data }) => data !== undefined,
    () => false,
  ),
);
// The development server has no installed worker.
if (import.meta.env.PROD) registerServiceWorker();

const root = document.getElementById('root');
if (root === null) throw new Error('The application root is missing.');

const app = createRoot(root);
const openApp = (): void =>
  startSyncTab((tabId, currentTabId) => {
    app.render(
      <StrictMode>
        <AppProviders
          tabId={tabId}
          currentTabId={currentTabId}
          initialAccount={initialAccount}
          initialWorkspaces={initialWorkspaces}
        >
          <AppRouter />
        </AppProviders>
      </StrictMode>,
    );
  });

const digests = prepareDigests();
if (digests === undefined) openApp();
else digests.then(openApp, reportStartLoadFailure);
