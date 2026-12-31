/**
 * Web application routes.
 *
 * The one workspace of the account keeps its identifier in the address, so a
 * note link stays stable, but no screen names the workspace. Session
 * protection wraps every private route. Login and first-run setup use one
 * public page, and the link of an invitation opens the other. The route of
 * the account portal needs a session of any standing and checks it itself.
 *
 * Every page a signed in person opens is a child of the workspace frame, so
 * each has the sidebar and the breadcrumb. Each child names its page in its
 * `handle`, which is how the frame names the last breadcrumb part. An address
 * that names no workspace, the root address among them, opens the same path
 * under the chosen workspace, and that step has no sidebar.
 *
 * Two boundaries hold a render failure. The application boundary is the
 * pathless route above every route. The page boundary is the pathless route
 * that holds every page of the frame, so a failure in a page, the note among
 * them, leaves the sidebar and the header. A new route goes under one of them.
 */
import { lazy, Suspense, useMemo, type ReactNode } from 'react';
import {
  BrowserRouter,
  matchRoutes,
  Outlet,
  useLocation,
  useRoutes,
  type RouteObject,
} from 'react-router';
import { LoadingState, noteScreenClassName, Page } from '@tidynotebook/ui';
import { NoteLoading } from './features/notes/note-loading.tsx';
import { RouteBoundary } from './shell/route-error.tsx';
import { LoadingSide } from './shell/loading-side.tsx';
import { StartupScreen } from './shell/startup-screen.ts';
import { RequireSession } from './features/accounts/require-session.tsx';
const LoginPage = lazy(async () => ({
  default: (await loadSignIn()).LoginPage,
}));
import { framePageOf, type FrameHandle } from './lib/breadcrumb.ts';
import { RoutePageContext } from './shell/route-page.ts';
import { createEarlyStart } from './lib/early-start.ts';
import { loadNoteEditor, loadNoteView } from './note-modules.ts';
import {
  forgotPasswordRoute,
  invitationRoute,
  resetPasswordRoute,
  signUpRoute,
  verificationRoute,
} from './lib/account-routes.ts';
import { portalRoute } from './lib/portal-route.ts';
import { tasksStartRoute } from './features/tasks/tasks-start-route.tsx';
import { oauthConsentRoute, oauthSignInRoute } from './lib/oauth-routes.ts';
import { loadSignIn } from './sign-in-module.ts';
const loadShell = () => import('./shell/shell.tsx');
const loadNotesHome = () => import('./features/notes/notes-home.tsx');
const loadTasks = () => import('./features/tasks/tasks-page.tsx');
const Shell = lazy(async () => ({ default: (await loadShell()).Shell }));
const NoteView = lazy(async () => ({
  default: (await loadNoteView()).NoteView,
}));
const NotesHomeView = lazy(async () => ({
  default: (await loadNotesHome()).NotesHomeView,
}));
const LegacyFolderRedirect = lazy(
  () => import('./features/folders/legacy-folder-redirect.tsx'),
);
/** An old Settings address opens the Settings modal (issue 517). */
// The frame loads it, so it shares the address helpers of the frame chunk.
const LegacySettingsRedirect = lazy(async () => ({
  default: (
    await (await import('./shell/settings-modules.ts')).loadLegacySettings()
  ).LegacySettingsRedirect,
}));
const loadWorkspaceHome = () => import('./shell/workspaces.tsx');
const WorkspaceHome = lazy(async () => ({
  default: (await loadWorkspaceHome()).WorkspaceHome,
}));
const HistoryView = lazy(async () => ({
  default: (await import('./features/history/history.tsx')).HistoryView,
}));
const ReviewView = lazy(async () => ({
  default: (await import('./features/review/review.tsx')).ReviewView,
}));
const TasksView = lazy(async () => ({
  default: (await loadTasks()).TasksView,
}));
const TagsView = lazy(async () => ({
  default: (await import('./features/tags/tags-page.tsx')).TagsView,
}));
const SearchView = lazy(async () => ({
  default: (await import('./features/search/search-page.tsx')).SearchView,
}));
/** Load the Trash page only when its route opens. */
const TrashView = lazy(async () => ({
  default: (await import('./features/trash/trash-page.tsx')).TrashView,
}));
const AttentionRoute = lazy(async () => ({
  default: (await import('./features/attention/attention.tsx')).AttentionRoute,
}));
const AppChangesView = lazy(async () => ({
  default: (await import('./features/app-changes/app-changes.tsx'))
    .AppChangesView,
}));
const SharePage = lazy(async () => ({
  default: (await import('./features/share/share-page.tsx')).SharePage,
}));
const AccountsView = lazy(async () => ({
  default: (await import('./features/accounts/administration-redirect.tsx'))
    .AdministrationRedirect,
}));
const JoinWorkspacePage = lazy(async () => ({
  default: (await import('./features/accounts/join-workspace.tsx'))
    .JoinWorkspacePage,
}));
const InvitationPage = lazy(async () => ({
  default: (await import('./features/accounts/invitation.tsx')).InvitationPage,
}));
const SignUpPage = lazy(async () => ({
  default: (await import('./features/accounts/sign-up.tsx')).SignUpPage,
}));
const VerifyPage = lazy(async () => ({
  default: (await import('./features/accounts/sign-up.tsx')).VerifyPage,
}));
const ForgotPasswordPage = lazy(async () => ({
  default: (await import('./features/accounts/password-reset.tsx'))
    .ForgotPasswordPage,
}));
const ResetPasswordPage = lazy(async () => ({
  default: (await import('./features/accounts/password-reset.tsx'))
    .ResetPasswordPage,
}));
const PortalPage = lazy(async () => ({
  default: (await import('./features/accounts/portal.tsx')).PortalPage,
}));
const OAuthConsentPage = lazy(async () => ({
  default: (await import('./features/oauth/oauth-pages.tsx')).OAuthConsentPage,
}));
const OAuthSignInPage = lazy(async () => ({
  default: (await import('./features/oauth/oauth-pages.tsx')).OAuthSignInPage,
}));
const PublishedLinksView = lazy(async () => ({
  default: (await import('./features/publishing/published-links.tsx'))
    .PublishedLinksView,
}));
const NotFoundView = lazy(async () => ({
  default: (await import('./shell/not-found.tsx')).NotFoundView,
}));

/** The routes whose modules the first address starts at once. */
const early = createEarlyStart();
const startsEarly = early.mark;

/** Holds a route while its deferred module loads. */
function deferred(element: ReactNode, fallback?: ReactNode): ReactNode {
  return (
    <Suspense
      fallback={
        fallback ?? (
          <Page>
            <LoadingState label="Loading screen" />
          </Page>
        )
      }
    >
      {element}
    </Suspense>
  );
}

/** Holds the task page and its side panel while the module loads. */
const loadingTasks = (
  <>
    <Page>
      <LoadingState label="Loading screen" />
    </Page>
    <LoadingSide />
  </>
);

/** Holds the note page and its side panel while the module loads. */
const loadingNote = (
  <main className={noteScreenClassName()}>
    <NoteLoading label="Loading screen" />
  </main>
);

/** Holds a page before a session behind the start screen, which it follows. */
const beforeSession = (element: ReactNode): ReactNode =>
  deferred(element, <StartupScreen />);

/** The handle of a child route of the frame, checked against the page list. */
function page(name: FrameHandle['page']): FrameHandle {
  return { page: name };
}

const workspaceHome = (
  <RequireSession>
    {deferred(<WorkspaceHome />, <StartupScreen />)}
  </RequireSession>
);

const routes: RouteObject[] = [
  {
    // The application boundary: it holds every route below it.
    element: (
      <RouteBoundary scope="application">
        <Outlet />
      </RouteBoundary>
    ),
    children: [
      { path: '/login', element: beforeSession(<LoginPage />) },
      { path: oauthSignInRoute, element: beforeSession(<OAuthSignInPage />) },
      { path: oauthConsentRoute, element: beforeSession(<OAuthConsentPage />) },
      // The page that an invitation link opens. It needs no session, and the
      // server writes the same path into every link.
      { path: invitationRoute, element: beforeSession(<InvitationPage />) },
      { path: '/join', element: beforeSession(<JoinWorkspacePage />) },
      // Open registration. The server writes the verification path into every
      // link.
      { path: signUpRoute, element: beforeSession(<SignUpPage />) },
      { path: verificationRoute, element: beforeSession(<VerifyPage />) },
      // A password reset. The server writes the reset path into every reset
      // message.
      {
        path: forgotPasswordRoute,
        element: beforeSession(<ForgotPasswordPage />),
      },
      {
        path: resetPasswordRoute,
        element: beforeSession(<ResetPasswordPage />),
      },
      // The way back to the account portal. A page or a message of the portal
      // links it with a portal path. It takes a session of any standing, so it
      // stays outside the session guard, which shows the locked screen, and it
      // sends a person with no session to sign-in itself.
      { path: portalRoute, element: deferred(<PortalPage />) },
      startsEarly(
        {
          path: '/w/:workspaceId',
          element: (
            <RequireSession>
              {deferred(<Shell />, <StartupScreen />)}
            </RequireSession>
          ),
          children: [
            {
              // The page boundary: a page that fails leaves the frame.
              element: (
                <RouteBoundary scope="page">
                  <Outlet />
                </RouteBoundary>
              ),
              children: [
                startsEarly(
                  {
                    index: true,
                    element: deferred(<NotesHomeView />),
                    handle: page('notes'),
                  },
                  loadNotesHome,
                ),
                startsEarly(
                  {
                    path: 'notes/:fileId',
                    element: deferred(<NoteView />, loadingNote),
                    handle: page('note'),
                  },
                  () => Promise.all([loadNoteView(), loadNoteEditor()]),
                ),
                {
                  path: 'notes/:fileId/history',
                  element: deferred(<HistoryView />),
                  handle: page('history'),
                },
                {
                  path: 'notes/:fileId/review',
                  element: deferred(<ReviewView />),
                  handle: page('review'),
                },
                {
                  path: 'folders/*',
                  element: deferred(<LegacyFolderRedirect />),
                  handle: page('notes'),
                },
                tasksStartRoute,
                startsEarly(
                  {
                    path: 'tasks/:list/:taskId?',
                    element: deferred(<TasksView />, loadingTasks),
                    handle: page('tasks'),
                  },
                  loadTasks,
                ),
                {
                  path: 'tags',
                  element: deferred(<TagsView />),
                  handle: page('tags'),
                },
                {
                  path: 'search',
                  element: deferred(<SearchView />),
                  handle: page('search'),
                },
                {
                  path: 'trash',
                  element: deferred(<TrashView />),
                  handle: page('trash'),
                },
                {
                  path: 'published',
                  element: deferred(<PublishedLinksView />),
                  handle: page('published'),
                },
                {
                  path: 'accounts',
                  element: deferred(<AccountsView />),
                  handle: page('accounts'),
                },
                {
                  path: 'app-changes/:grantId',
                  element: deferred(<AppChangesView />),
                  handle: page('app-changes'),
                },
                {
                  path: 'attention',
                  element: deferred(<AttentionRoute />),
                  handle: page('attention'),
                },
                {
                  path: 'share',
                  element: deferred(<SharePage />),
                  handle: page('share'),
                },
                {
                  // Settings is a modal over any page. The old addresses
                  // open it over the last page of the workspace.
                  path: 'settings/:settingsPage?',
                  element: deferred(<LegacySettingsRedirect />),
                  handle: page('settings'),
                },
                {
                  path: '*',
                  element: deferred(<NotFoundView />),
                  handle: page('not-found'),
                },
              ],
            },
          ],
        },
        loadShell,
      ),
      // The installed application opens Tasks Today in the chosen workspace.
      startsEarly({ path: '/', element: workspaceHome }, () =>
        Promise.all([loadWorkspaceHome(), loadShell(), loadTasks()]),
      ),
      // Older addresses without a workspace still open under the chosen one.
      startsEarly({ path: '*', element: workspaceHome }, () =>
        Promise.all([loadWorkspaceHome(), loadShell()]),
      ),
    ],
  },
];

// The first address starts the modules of the routes that it matches.
early.start(routes, window.location.pathname);

function AppRoutes(): ReactNode {
  const { pathname } = useLocation();
  const page = useMemo(
    () =>
      framePageOf(
        matchRoutes(routes, pathname)?.map(({ route }) => route.handle) ?? [],
      ),
    [pathname],
  );
  const content = useRoutes(routes);
  return <RoutePageContext value={page}>{content}</RoutePageContext>;
}

/** The routed application. */
export function AppRouter(): ReactNode {
  return (
    <BrowserRouter>
      <AppRoutes />
    </BrowserRouter>
  );
}
