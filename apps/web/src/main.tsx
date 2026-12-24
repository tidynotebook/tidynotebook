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
import { configureClient, getAccount } from '@tidynotebook/api-client';
import { trackFocusInput } from '@tidynotebook/ui';
import { AppProviders } from './app.tsx';
import { keptAccountId } from './app/kept-account.ts';
import { readWorkspaceList } from './app/workspace-list.ts';
import { AppRouter } from './router.tsx';
import { loadSignIn } from './sign-in-module.ts';
import { registerServiceWorker } from './pwa/lifecycle.ts';
import { startSyncTab } from './pwa/sync-tab.ts';
import './tailwind.css';
import { askEarly } from './lib/early-list.ts';
import { loadUntilReady } from './lib/load-until-ready.ts';
import { askSetupStatus, startsAtSignIn } from './lib/sign-in-start.ts';
import { removeRetiredWritingTips } from './lib/retired-writing-tips.ts';
import { scheduleErrorReports } from './lib/error-reports-start.ts';
import { whenIdle } from './lib/when-idle.ts';

trackFocusInput(document);
whenIdle(() => {
  loadUntilReady(
    () => import('./tooltips.ts'),
    ({ installTooltips }) => installTooltips(),
  );
});
removeRetiredWritingTips();
configureClient(window.location.origin, undefined);
const initialAccount = getAccount();
const kept = keptAccountId();
const initialWorkspaces = askEarly(kept, readWorkspaceList);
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
