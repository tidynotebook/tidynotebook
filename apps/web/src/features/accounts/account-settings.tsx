import { WorkspaceMembers } from './workspace-members.tsx';
import { HostedPlanSettings } from './hosted-plan-settings.tsx';
import {
  Form,
  SettingEditRow,
  NavigationHeading,
  SectionHeading,
  IconButton,
  Pill,
  Stack,
  Card,
  Divider,
  Inset,
  ContentHeader,
  FixedDialogLayout,
  HeaderSlot,
  HeaderTitle,
  Inline,
  avatarClassName,
  Button,
  SettingsSurface,
  settingsContentClassName,
  Region,
  ScrollCueRegion,
  CalendarIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ComputerIcon,
  BellIcon,
  TaskListIcon,
  Dialog,
  DialogBody,
  DialogClose,
  DialogFooter,
  DialogHeaderActionsContext,
  DownloadIcon,
  ExternalLinkIcon,
  FileTextIcon,
  KeyIcon,
  MailIcon,
  FlagIcon,
  PaletteIcon,
  PersonIcon,
  ListRow,
  LoadingState,
  Meter,
  MetaFacts,
  Notice,
  rowClassName,
  SignOutIcon,
  Switch,
  TemplateIcon,
  TextField,
  UploadIcon,
  UsersIcon,
  type PageSection,
} from '@notesapp/ui';

import {
  SettingsActionContext,
  type SettingsActionRegistration,
} from './settings-action-context.ts';
import { SettingsDialog } from './settings-dialog.tsx';
import { ConnectedAppSettings } from './connected-apps.tsx';
/**
 * The Settings modal (issue 517, items 5, 7, 8 and 10).
 *
 * Settings opens over the current page and never replaces it. The frame
 * mounts this body through `shell/settings-modal.tsx`, which reads the open
 * section from the `settings` search parameter of the address. From the
 * large width the modal is a panel with a sidebar of three groups: General
 * for this account and device, Workspace with the name of the workspace, and
 * Account. On a phone it is a full-screen sheet: the section list first, then
 * the section with Back and Close.
 *
 * Each section is compact: a title, one short scope line, then rows with the
 * label and one line of help on the left and the control on the right. Sign
 * out is not a section; the account menu holds it. When the installation
 * names an account portal, Plan and billing opens it for any standing
 * (record 0211). Theme changes apply locally first and sync in the
 * background through the provider in `app.tsx`.
 *
 * The body loads when the modal first opens, so the first screen of the
 * frame reads none of it (record 0177).
 */
import {
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useId,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import {
  listSessions,
  revokeOtherSessions,
  revokeSession,
  updatePreferences,
  updateProfile,
  type AccountSession,
} from '@notesapp/api-client';

import {
  problemMessage,
  useLocalStore,
  useRequestSync,
  useSession,
  useSpellCheck,
  useWorkspace,
} from '../../app.tsx';
import { profileNameProblem, storageLine } from '../../lib/accounts.ts';
import { monthNotices, transferUsage } from '../../lib/monthly-limits.ts';
import { LegalLinks, useLegalDocuments } from './legal-links.tsx';
import {
  deviceName,
  otherSessionsEndedText,
  sessionFacts,
} from '../../lib/sessions.ts';
import {
  downloadAll,
  ImportCancellationPendingError,
  importAll,
  ReplacementImportError,
  ResumableImportError,
  resumeImport,
  transferFailureMessage,
} from '../export/export.ts';
import { DailyNoteSettingsFields } from '../daily-notes/daily-note-settings.tsx';
import { TemplateSettingsFields } from '../templates/template-settings.tsx';
import {
  settingsPageGroups,
  settingsPageOf,
  visibleSettingsPages,
  type SettingsPagePath,
} from '../../lib/settings-routes.ts';
import { useSettingsListFocus } from './settings-list-focus.ts';
import {
  SettingRow,
  SettingActionRow,
  SettingChoiceRow,
  usePhoneSettings,
  SettingsSection,
  SettingsTopicContext,
} from './settings-section.tsx';
import { ApiKeySettings } from './api-keys.tsx';
import {
  NotificationSettings,
  NotificationPrivacy,
} from './notification-settings.tsx';
import { TaskSettings } from './task-settings.tsx';
import { ThemeSettings } from './theme-settings.tsx';
import {
  sectionOf,
  settingsSections,
  type SettingsSectionKey,
} from '../../lib/page-sections.ts';
import { useNow } from '../../shell/now.ts';
import { OfflineSettingsSection } from './offline-settings.tsx';
import { importResultSentence } from '../../lib/import-result.ts';
import { settingsTitle } from '../../lib/settings-address.ts';
import { RemoveOwnAccountDialog } from './remove-account-dialog.tsx';
import { useOpenPortal } from './open-portal.ts';
import { portalHome } from '../../lib/portal.ts';

const AdministrationSettings = lazy(async () => ({
  default: (await import('./administration.tsx')).AdministrationSettings,
}));

/** One section of Settings, by its name in the list of the page. */
function settingsSection(key: SettingsSectionKey): PageSection {
  return sectionOf(settingsSections, key);
}

/** The icon of each page in the modal sidebar. */
const pageIcons: Readonly<Record<SettingsPagePath, ReactNode>> = {
  appearance: <PaletteIcon />,
  tasks: <TaskListIcon />,
  notifications: <BellIcon />,
  offline: <DownloadIcon />,
  members: <UsersIcon />,
  'daily-notes': <CalendarIcon />,
  templates: <TemplateIcon />,
  'export-import': <UploadIcon />,
  account: <PersonIcon />,
  billing: <FileTextIcon />,
  devices: <ComputerIcon />,
  'api-keys-apps': <KeyIcon />,
  accounts: <UsersIcon />,
  mail: <MailIcon />,
  legal: <FileTextIcon />,
  reports: <FlagIcon />,
};

/**
 * The spell check of the editor (record 0103), in the Editor group of
 * Appearance and editor (issue 517, item 7).
 *
 * The switch shows the choice at once and the account stores it in the
 * background. The editor reads the stored value, so a write that fails puts
 * the switch back and says so, and the two never disagree. Only the answer to
 * the last change counts, so two quick changes end on the second one.
 */
function SpellCheckSettings(): ReactNode {
  const session = useSession();
  const stored = useSpellCheck();
  const [pending, setPending] = useState<boolean | null>(null);
  const [problem, setProblem] = useState('');
  const lastChange = useRef(0);

  /** Show the chosen spelling value while its latest account write completes. */
  function change(next: boolean): void {
    lastChange.current += 1;
    const current = lastChange.current;
    setPending(next);
    setProblem('');
    /** Ignore stale replies so a slow write cannot undo a later selection. */
    async function write(): Promise<void> {
      try {
        const result = await updatePreferences({ body: { spellCheck: next } });
        if (current !== lastChange.current) return;
        if (result.data === undefined)
          setProblem('The spell check did not change. Try again.');
        else session.adoptPreferences(result.data);
      } catch {
        if (current === lastChange.current)
          setProblem('The spell check did not change. Try again.');
      }
      if (current === lastChange.current) setPending(null);
    }
    void write();
  }

  return (
    <SettingsSection
      section={settingsSection('spelling')}
      heading="Editor"
      description="Your browser marks the words that it does not know in a note. It does not check code or addresses. The settings of your browser choose the languages."
    >
      <Switch
        label="Check spelling"
        hint="Underline words that the browser does not know."
        checked={pending ?? stored}
        onChange={change}
      />
      {problem === '' ? null : <Notice tone="problem" message={problem} />}
    </SettingsSection>
  );
}

/** How far the list of sessions got. */
type SessionsState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'failed'; readonly message: string }
  | { readonly kind: 'ready'; readonly sessions: readonly AccountSession[] };

/**
 * The devices that are signed in to this account (record 0122).
 *
 * The current device is first and has no action here, because the account
 * menu signs it out (issue 517). Each other device has its own Sign out, for a lost phone,
 * and one action ends every other device, for a password that somebody else
 * may know. Only the identifier of a session leaves the server, never its
 * token.
 */
function SessionsSettings(): ReactNode {
  const now = useNow();
  const phone = usePhoneSettings();
  const [endingOthers, setEndingOthers] = useState(false);
  const [state, setState] = useState<SessionsState>({ kind: 'loading' });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{
    readonly tone: 'info' | 'problem';
    readonly message: string;
  } | null>(null);
  const [generation, setGeneration] = useState(0);

  useEffect(() => {
    let cancelled = false;
    void listSessions().then((result) => {
      if (cancelled) return;
      if (result.error !== undefined || result.data === undefined) {
        setState({ kind: 'failed', message: problemMessage(result.error) });
        return;
      }
      setState({ kind: 'ready', sessions: result.data.sessions });
    });
    return () => {
      cancelled = true;
    };
  }, [generation]);

  /** Runs one change, states its result, and reads the list again. */
  function change(
    run: () => Promise<{ readonly error?: unknown; readonly done: string }>,
  ): void {
    setBusy(true);
    setNotice(null);
    void run()
      .then((result) => {
        setNotice(
          result.error === undefined
            ? { tone: 'info', message: result.done }
            : { tone: 'problem', message: problemMessage(result.error) },
        );
      })
      .finally(() => {
        setBusy(false);
        setGeneration((value) => value + 1);
      });
  }

  const current =
    state.kind === 'ready'
      ? state.sessions.find((session) => session.current)
      : undefined;
  const others =
    state.kind === 'ready'
      ? state.sessions.filter((session) => !session.current)
      : [];

  return (
    <SettingsSection
      section={settingsSection('sessions')}
      grouped
      description="These devices are signed in to your account. Sign out a device that you do not use or do not know."
    >
      {notice === null ? null : (
        <Notice tone={notice.tone} message={notice.message} />
      )}
      {state.kind === 'failed' ? (
        <Notice tone="problem" message={state.message} />
      ) : state.kind === 'loading' ? (
        <LoadingState shape="list" rows={2} label="Loading signed in devices" />
      ) : (
        <Stack gap={{ fine: 6, coarse: 4 }}>
          {current === undefined ? null : (
            <Stack gap={2}>
              <SectionHeading label={<>This device</>} divider />
              <Card as="ul" responsive aria-label="This device">
                <ListRow
                  leading={<ComputerIcon />}
                  label={deviceName(current.userAgent)}
                  help="To sign out of this device, use the account menu."
                />
              </Card>
            </Stack>
          )}
          <Stack gap={2}>
            <SectionHeading
              label={<>Other devices</>}
              divider
              action={
                <>
                  {others.length === 0 || phone ? null : (
                    <Button
                      size="compact"
                      variant="secondary"
                      className="max-lg:w-full"
                      icon={<SignOutIcon />}
                      disabled={busy}
                      onClick={() => setEndingOthers(true)}
                    >
                      Sign out every other device
                    </Button>
                  )}
                </>
              }
            />
            <Card as="ul" responsive>
              {others.length === 0 ? (
                <ListRow>
                  <p className="m-0 text-secondary text-muted">
                    No other devices.
                  </p>
                </ListRow>
              ) : null}
              {others.map((session) => {
                const name = deviceName(session.userAgent);
                return (
                  <ListRow
                    key={session.sessionId}
                    leading={<ComputerIcon />}
                    label={name}
                    help={
                      <MetaFacts as="span" facts={sessionFacts(session, now)} />
                    }
                    control={
                      <Button
                        variant="secondary"
                        size="compact"
                        disabled={busy}
                        label={`Sign out ${name}`}
                        onClick={() => {
                          change(async () => ({
                            error: (
                              await revokeSession({
                                path: { sessionId: session.sessionId },
                              })
                            ).error,
                            done: `${name} is signed out.`,
                          }));
                        }}
                      >
                        Sign out
                      </Button>
                    }
                  />
                );
              })}
              {phone && others.length > 0 ? (
                <li>
                  <SettingActionRow
                    label="Sign out every other device…"
                    actionLabel="Sign out every other device"
                    danger
                    onClick={() => setEndingOthers(true)}
                  />
                </li>
              ) : null}
            </Card>
          </Stack>
          <Dialog
            open={endingOthers}
            title="Sign out every other device?"
            titleId="end-devices-title"
            onClose={() => setEndingOthers(false)}
          >
            <DialogBody>
              <p className="m-0 text-body text-strong">
                Every other device must sign in again.
              </p>
            </DialogBody>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setEndingOthers(false)}>
                Cancel
              </Button>
              <Button
                variant="danger"
                onClick={() => {
                  setEndingOthers(false);
                  change(async () => {
                    const ended = await revokeOtherSessions();
                    return {
                      error: ended.error,
                      done: otherSessionsEndedText(ended.data?.revoked ?? 0),
                    };
                  });
                }}
              >
                Sign out
              </Button>
            </DialogFooter>
          </Dialog>
        </Stack>
      )}
    </SettingsSection>
  );
}

/**
 * The name a person can change and the sign-in address they can read, as
 * two rows. Edit opens the name field in place.
 */
function ProfileSettings({
  name,
  email,
}: {
  readonly name: string | null | undefined;
  readonly email: string | null | undefined;
}): ReactNode {
  const session = useSession();
  const phone = usePhoneSettings();
  const [editing, setEditing] = useState(false);
  const nameButton = useRef<HTMLButtonElement | null>(null);
  const [draft, setDraft] = useState(name ?? '');
  const [attempted, setAttempted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setDraft(name ?? '');
  }, [name]);

  /** Save the profile name, then update the current account and avatar together. */
  async function save(): Promise<void> {
    setAttempted(true);
    setSaved(false);
    setProblem('');
    const fieldProblem = profileNameProblem(draft);
    if (fieldProblem !== null) return;
    const nextName = draft.trim();
    if (nextName === name) {
      setEditing(false);
      return;
    }
    setBusy(true);
    const result = await updateProfile({ body: { name: nextName } });
    setBusy(false);
    if (result.error !== undefined || result.data === undefined) {
      setProblem(problemMessage(result.error));
      return;
    }
    session.adoptProfileName(nextName);
    setSaved(true);
    setEditing(false);
    window.requestAnimationFrame(() => nameButton.current?.focus());
  }

  const cancelName = (): void => {
    setEditing(false);
    setAttempted(false);
    setProblem('');
    setDraft(name ?? '');
    window.requestAnimationFrame(() => nameButton.current?.focus());
  };
  const profileForm = (
    <Form
      regions

      className="ui-settings-profile-form flex-1 overflow-hidden"
      onSubmit={(event): void => {
        event.preventDefault();
        void save();
      }}
    >
      <DialogBody>
        <TextField
          id="profile-name"
          label="Name"
          value={draft}
          autoComplete="name"
          hint="Use no more than 256 characters."
          error={attempted ? (profileNameProblem(draft) ?? '') : ''}
          onChange={(value) => {
            setDraft(value);
            setSaved(false);
            setProblem('');
          }}
        />
        {problem === '' ? null : <Notice tone="problem" message={problem} />}
      </DialogBody>
      <DialogFooter>
        <Button
          className={phone ? 'w-full' : undefined}
          type="submit"
          variant={phone ? 'primary' : 'secondary'}
          disabled={
            busy ||
            profileNameProblem(draft) !== null ||
            draft.trim() === (name ?? '').trim()
          }
        >
          {busy ? 'Saving' : phone ? 'Save' : 'Save name'}
        </Button>
        {phone ? null : (
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => {
              setEditing(false);
              setAttempted(false);
              setProblem('');
              setDraft(name ?? '');
            }}
          >
            Cancel
          </Button>
        )}
      </DialogFooter>
    </Form>
  );

  return (
    <SettingsSection
      section={settingsSection('profile')}
      description="Your name appears with your account. Use your email address to sign in."
    >
      {editing ? (
        phone ? (
          <SettingsDialog
            open
            title="Edit name"
            titleId="profile-edit-title"
            returnFocus={() => nameButton.current?.focus()}
            onClose={() => {
              setEditing(false);
              setDraft(name ?? '');
            }}
          >
            {profileForm}
          </SettingsDialog>
        ) : (
          <SettingEditRow
            label="Edit name"
            onCancel={cancelName}
            busy={busy}
            disabled={
              profileNameProblem(draft) !== null ||
              draft.trim() === (name ?? '').trim()
            }
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            <TextField
              id="profile-name"
              label="Name"
              value={draft}
              autoComplete="name"
              autoFocus
              hint="Use no more than 256 characters."
              error={attempted ? (profileNameProblem(draft) ?? '') : ''}
              onChange={(value) => {
                setDraft(value);
                setSaved(false);
                setProblem('');
              }}
            />
            {problem === '' ? null : (
              <Notice tone="problem" message={problem} />
            )}
          </SettingEditRow>
        )
      ) : phone ? (
        <SettingChoiceRow
          buttonRef={nameButton}
          label="Name"
          help=""
          value={name ?? ''}
          stackValueOnPhone
          onClick={() => {
            setEditing(true);
            setSaved(false);
          }}
        />
      ) : (
        <SettingRow label="Name" value={name ?? ''}>
          <Button
            variant="secondary"
            size="compact"
            label="Edit name"
            buttonRef={nameButton}
            onClick={() => {
              setEditing(true);
              setSaved(false);
            }}
          >
            Edit
          </Button>
        </SettingRow>
      )}
      {saved ? (
        <Notice tone="info" message="Your new name appears in your account." />
      ) : null}
      <SettingRow
        label="Email"
        help="Use this address to sign in."
        value={email ?? 'No address linked'}
        stackValueOnPhone
      />
    </SettingsSection>
  );
}

/**
 * The page that the value of the `settings` parameter opens, among the pages
 * that this account shows. An old page reads as its new page, and a value
 * that names none, or a page this account does not show, as the first page.
 */
function chosenPage<T extends { readonly path: string }>(
  pages: readonly T[],
  value: string,
): T | undefined {
  const path = settingsPageOf(value);
  return (
    pages.find((page) => page.path === path) ??
    pages.find((page) => page.path === 'appearance') ??
    pages[0]
  );
}

const wideSettingsQuery = '(min-width: 64rem)';

/** Observe the width that shows the Settings detail beside its list. */
function subscribeSettingsWidth(change: () => void): () => void {
  const query = window.matchMedia(wideSettingsQuery);
  query.addEventListener('change', change);
  return () => query.removeEventListener('change', change);
}

function settingsWide(): boolean {
  return window.matchMedia(wideSettingsQuery).matches;
}

function serverSettingsWide(): boolean {
  return false;
}

/** A rendered Settings box, including a box outside the scroll viewport. */
function settingsFocusShown(element: HTMLElement): boolean {
  return (
    typeof element.checkVisibility === 'function' &&
    element.checkVisibility({ visibilityProperty: true }) &&
    Array.from(element.getClientRects()).some(
      (box) => box.width > 0 && box.height > 0,
    )
  );
}

/** The Settings modal over the current page. */
export type SettingsImportOutcome = {
  readonly retry:
    | {
        readonly kind: 'import';
        readonly run: () => ReturnType<typeof importAll>;
      }
    | { readonly kind: 'cancel'; readonly run: () => Promise<void> }
    | null;
  readonly notice: string;
  readonly error: string;
};

export function SettingsModal({
  workspaceId,
  initial,
  value,
  onChoose,
  onClose,
  returnFocus,
  importing,
  importOutcome,
  onImport,
}: {
  readonly workspaceId: string;
  /** The first letter of the account, as the avatar of the header shows it. */
  readonly initial: string;
  /** The open section, or an empty string for the section list. */
  readonly value: string;
  /** Opens one section, or the section list for an empty string. */
  readonly onChoose: (page: string) => void;
  readonly onClose: () => void;
  readonly returnFocus: (() => void) | undefined;
  readonly importing: boolean;
  readonly importOutcome: SettingsImportOutcome | null;
  readonly onImport: (run: () => Promise<SettingsImportOutcome>) => void;
}): ReactNode {
  const phoneLayout = usePhoneSettings();
  const wideLayout = useSyncExternalStore(
    subscribeSettingsWidth,
    settingsWide,
    serverSettingsWide,
  );
  const session = useSession();
  const store = useLocalStore();
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const [exportPart, setExportPart] = useState<{
    workspaceId: string;
    current: string;
    next: string | null;
  } | null>(null);
  const workspaceExport =
    exportPart?.workspaceId === workspaceId ? exportPart : null;
  const nextExportPart = workspaceExport?.next ?? null;
  const {
    retry = null,
    notice: importNotice = '',
    error: importError = '',
  } = importOutcome ?? {};
  const [removing, setRemoving] = useState(false);
  const [actionHeaderTarget, setActionHeaderTarget] =
    useState<HTMLDivElement | null>(null);
  const [actionTarget, setActionTarget] = useState<HTMLDivElement | null>(null);
  const [membersFooter, setMembersFooter] = useState<HTMLDivElement | null>(
    null,
  );
  const [activeAction, setActiveAction] =
    useState<SettingsActionRegistration | null>(null);
  const actionHost = useMemo(
    () => ({ target: actionTarget, setActive: setActiveAction }),
    [actionTarget],
  );
  const importInput = useRef<HTMLInputElement | null>(null);
  const requestSync = useRequestSync();
  function runImport(
    run: () => Promise<Awaited<ReturnType<typeof importAll>> | void>,
    previousRetry: SettingsImportOutcome['retry'] = null,
  ): void {
    onImport(async () => {
      try {
        const result = await run();
        if (result !== undefined) requestSync();
        return {
          retry: null,
          notice:
            result === undefined
              ? 'The ZIP upload was cancelled.'
              : importResultSentence(result),
          error: '',
        };
      } catch (failure) {
        return {
          retry:
            failure instanceof ImportCancellationPendingError
              ? { kind: 'cancel', run: failure.retryCancellation }
              : failure instanceof ResumableImportError
                ? {
                    kind: 'import',
                    run:
                      failure.retry ??
                      (() => resumeImport(workspaceId, failure.importId)),
                  }
                : failure instanceof ReplacementImportError
                  ? previousRetry
                  : null,
          notice: '',
          error: transferFailureMessage(failure),
        };
      }
    });
  }
  const titleId = useId();
  const pageTitleId = useId();
  const sectionTitle = useRef<HTMLHeadingElement | null>(null);
  const listTitle = useRef<HTMLDivElement | null>(null);
  const focusOwner = useRef<HTMLDivElement | null>(null);
  const lastFocus = useRef<{
    element: HTMLElement;
    scope: object;
    wide: boolean;
  } | null>(null);
  const previousLayout = useRef<{ scope: object; wide: boolean } | null>(null);
  const account = session.account;
  const accountId = account?.accountId ?? null;
  const documents = useLegalDocuments();
  const workspace = useWorkspace();
  const currentWorkspace =
    workspace.state.status === 'ready'
      ? workspace.state.workspaces.find(
          (item) => item.workspaceId === workspaceId,
        )
      : undefined;
  const workspaceName = currentWorkspace?.name ?? '';
  const portal = useOpenPortal();
  // The limits of the month change with no notice to this device, so the
  // modal reads the account again when it opens (record 0193).
  const recheckAccount = session.recheck;
  useEffect(() => {
    recheckAccount();
  }, [recheckAccount]);

  const pages = visibleSettingsPages(account ?? { accountPortal: false });
  const activePage = chosenPage(pages, value);
  const listLevel = value === '';
  const isCurrentPage = (path: string): boolean =>
    activePage?.path === path && (!listLevel || wideLayout);
  // An account refresh keeps focus ownership. A different account, available
  // Settings pages, route or action starts a new scope in the same mounted DOM.
  const focusScope = useMemo(
    () => ({}),
    [
      accountId,
      account?.accountPortal,
      account?.hostedPlan !== undefined,
      account?.mcpAuthorization,
      account?.installationRole,
      workspaceId,
      value,
      activeAction,
      onChoose,
      onClose,
    ],
  );
  useLayoutEffect(() => {
    const owner = focusOwner.current;
    if (owner === null) return;
    const document = owner.ownerDocument;
    const window = document.defaultView;
    const dialog = owner.closest('[data-notes-dialog-root]');
    const record = (target: EventTarget | null): void => {
      lastFocus.current =
        target instanceof HTMLElement &&
        owner.contains(target) &&
        target.closest('[data-notes-dialog-root]') === dialog
          ? { element: target, scope: focusScope, wide: settingsWide() }
          : null;
    };
    const focus = (event: FocusEvent): void => record(event.target);
    const invalidate = (): void => {
      lastFocus.current = null;
    };
    document.addEventListener('focusin', focus, true);
    document.addEventListener('pointerdown', invalidate, true);
    window?.addEventListener('blur', invalidate);
    // Strict Mode can repeat setup with the same actually focused node.
    record(document.activeElement);
    return () => {
      document.removeEventListener('focusin', focus, true);
      document.removeEventListener('pointerdown', invalidate, true);
      window?.removeEventListener('blur', invalidate);
      lastFocus.current = null;
      previousLayout.current = null;
    };
  }, [focusScope]);
  useLayoutEffect(() => {
    const title =
      listLevel && !settingsWide() ? listTitle.current : sectionTitle.current;
    title?.focus({ preventScroll: true });
  }, [listLevel, activePage?.path]);
  useLayoutEffect(() => {
    const previous = previousLayout.current;
    previousLayout.current = { scope: focusScope, wide: wideLayout };
    const saved = lastFocus.current;
    const owner = focusOwner.current;
    if (
      previous === null ||
      previous.scope !== focusScope ||
      previous.wide === wideLayout ||
      saved === null ||
      saved.scope !== focusScope ||
      saved.wide !== previous.wide ||
      owner === null
    )
      return;
    // Consume before any focus call. BODY alone does not establish loss.
    lastFocus.current = null;
    const document = owner.ownerDocument;
    const source = saved.element;
    const active = document.activeElement;
    const dialog = owner.closest('[data-notes-dialog-root]');
    if (
      !document.hasFocus() ||
      !source.isConnected ||
      !owner.contains(source) ||
      owner.closest('[inert]') !== null ||
      source.closest('[data-notes-dialog-root]') !== dialog ||
      settingsFocusShown(source) ||
      (active !== source &&
        active !== document.body &&
        active !== document.documentElement)
    )
      return;
    const title =
      listLevel && !wideLayout ? listTitle.current : sectionTitle.current;
    if (
      title?.isConnected &&
      owner.contains(title) &&
      title.closest('[data-notes-dialog-root]') === dialog &&
      title.closest('[inert]') === null &&
      settingsFocusShown(title)
    )
      title.focus({ preventScroll: true });
  }, [focusScope, wideLayout, listLevel]);
  async function startExport(part?: string): Promise<void> {
    setExportError('');
    setExporting(true);
    try {
      const next = await downloadAll(workspaceId, part);
      if (part !== undefined)
        setExportPart({ workspaceId, current: part, next });
    } catch (failure: unknown) {
      setExportError(transferFailureMessage(failure));
    } finally {
      setExporting(false);
    }
  }
  const closeSettings = (): void => {
    lastFocus.current = null;
    onClose();
  };
  const settingsList = useSettingsListFocus(
    workspaceId,
    listLevel ? undefined : activePage?.path,
  );
  // An old or unknown value becomes the address of the page it opens.
  useEffect(() => {
    if (value !== '' && activePage !== undefined && value !== activePage.path)
      onChoose(activePage.path);
  }, [value, activePage, onChoose]);
  if (account === null) return null;
  const profileName =
    account.name && account.name !== account.email ? account.name : null;

  // Each section renders in the order of the page, and the type holds one
  // body for each name of the list (decision 0137).
  const sectionBodies: Record<SettingsSectionKey, ReactNode> = {
    appearance: <ThemeSettings />,
    'task-lists': <TaskSettings />,
    'task-reminders': null,
    'task-time-zone': null,
    'notification-channels': <NotificationSettings />,
    'notification-privacy': <NotificationPrivacy />,
    spelling: <SpellCheckSettings />,
    members:
      currentWorkspace === undefined ? null : (
        <WorkspaceMembers
          key={workspaceId}
          workspaceId={workspaceId}
          workspaceName={workspaceName}
          role={currentWorkspace.role}
          phoneFooter={membersFooter}
        />
      ),
    'daily-notes': (
      <SettingsSection
        section={settingsSection('daily-notes')}
        description="Each day has one note, and the calendar in the sidebar opens it."
      >
        <DailyNoteSettingsFields />
      </SettingsSection>
    ),
    templates: (
      <SettingsSection
        section={settingsSection('templates')}
        description="Notes in this folder show in New note from template."
      >
        <TemplateSettingsFields />
      </SettingsSection>
    ),
    offline: (
      <OfflineSettingsSection
        store={store.store}
        accountId={accountId}
        workspaceId={workspaceId}
      />
    ),
    export: (
      <SettingsSection
        section={settingsSection('export')}
        grouped
        rows
        description="Download a zip file of this workspace."
      >
        <SettingActionRow
          label="Export this workspace"
          actionLabel={
            workspaceExport === null ? 'Export' : 'Download this part again'
          }
          help={
            workspaceExport === null
              ? 'Includes your notes, images, tasks, reminders and completion history.'
              : 'If the download fails, download this part again.'
          }
          disabled={exporting}
          onClick={() => {
            const useParts = session.account?.controls.planLimits !== undefined;
            void startExport(
              useParts ? (workspaceExport?.current ?? 'start') : undefined,
            );
          }}
        />
        {nextExportPart !== null ? (
          <SettingActionRow
            label="Next part"
            actionLabel="Download next part"
            help="Download the next part after the current file saves."
            disabled={exporting}
            onClick={() => void startExport(nextExportPart)}
          />
        ) : workspaceExport !== null && workspaceExport.current !== 'start' ? (
          <SettingActionRow
            label="New export"
            actionLabel="Start a new export"
            disabled={exporting}
            onClick={() => void startExport('start')}
          />
        ) : null}
        {exportError === '' ? null : (
          <Notice tone="problem" message={exportError} />
        )}
      </SettingsSection>
    ),
    import: (
      <SettingsSection
        section={settingsSection('import')}
        grouped
        rows
        description="A zip of Markdown files and images. Paths and links are kept."
      >
        <input
          ref={importInput}
          className="sr-only"
          type="file"
          accept=".zip,application/zip"
          aria-label="Choose a workspace zip archive"
          disabled={importing}
          onChange={(event): void => {
            const file = event.target.files?.[0];
            if (file === undefined) return;
            event.target.value = '';
            runImport(() => importAll(workspaceId, file), retry);
          }}
        />
        {retry ? (
          <SettingActionRow
            label="Replace the current upload"
            actionLabel="Choose a different ZIP"
            disabled={importing}
            onClick={() => importInput.current?.click()}
          />
        ) : null}
        <SettingActionRow
          label={
            retry?.kind === 'cancel' ? 'Cancel ZIP upload' : 'Import workspace…'
          }
          actionLabel={
            retry?.kind === 'cancel'
              ? 'Retry cancellation'
              : retry
                ? 'Retry import'
                : 'Import'
          }
          help={
            retry?.kind === 'cancel'
              ? 'Remove the saved parts of the refused upload.'
              : retry
                ? 'Continue the current upload.'
                : 'A zip of Markdown files and images. Paths and links are kept.'
          }
          disabled={importing}
          onClick={() => {
            if (retry) runImport(retry.run);
            else importInput.current?.click();
          }}
        />
        {importNotice === '' ? null : (
          <Notice tone="info" message={importNotice} />
        )}
        {importError === '' ? null : (
          <Notice tone="problem" message={importError} />
        )}
      </SettingsSection>
    ),
    profile: (
      <>
        <ProfileSettings name={account.name} email={account.email} />
        {documents === null ? null : (
          <Inset padX={{ fine: 0, coarse: 4 }}>
            <LegalLinks documents={documents} />
          </Inset>
        )}
      </>
    ),
    account:
      account.hostedPlan !== undefined &&
      account.hostedPlan.id !== 'unavailable' ? null : (
        <SettingsSection
          section={settingsSection('account')}
          heading="Usage"
          description="Your account owns every note in your workspaces. No other account can read them."
        >
          {monthNotices(account.month).map((notice) => (
            <Notice key={notice} tone="info" message={notice} />
          ))}
          {storageLine(account.storage) === '' ? null : (
            <Meter
              label="Storage"
              value={account.storage.usedBytes}
              max={account.storage.limitBytes}
              text={storageLine(account.storage)}
            />
          )}
          {transferUsage(account.month, account.controls).map((usage) => (
            <Meter key={usage.label} {...usage} />
          ))}
        </SettingsSection>
      ),
    'remove-account': (
      <SettingsSection
        section={settingsSection('remove-account')}
        heading="Danger zone"
        danger
      >
        <SettingActionRow
          label="Delete account…"
          actionLabel="Delete account"
          help="Deletes every workspace and note for good. Export your notes first."
          danger
          onClick={() => {
            setRemoving(true);
          }}
        />
      </SettingsSection>
    ),
    billing:
      account.hostedPlan !== undefined ? (
        <HostedPlanSettings key={account.accountId} />
      ) : (
        // The account portal of the operator, for any standing (records 0190
        // and 0211). `visibleSettingsPages` shows the page only when the
        // installation names a portal.
        <SettingsSection
          section={settingsSection('billing')}
          description="See and change your plan, your payment method and your invoices."
        >
          <SettingActionRow
            label="Open billing"
            desktopLabel="Payment method, invoices, plan changes"
            actionLabel="Open billing"
            help="Opens the billing portal."
            icon={<ExternalLinkIcon />}
            disabled={portal.busy}
            onClick={() => {
              void portal.open(portalHome, true);
            }}
          />
          {portal.error === '' ? null : (
            <Notice tone="problem" message={portal.error} />
          )}
        </SettingsSection>
      ),
    'api-keys': <ApiKeySettings />,
    'connected-apps': <ConnectedAppSettings />,
    sessions: <SessionsSettings />,
    'admin-accounts': (
      <Suspense fallback={<LoadingState label="Loading accounts" />}>
        <AdministrationSettings page="accounts" />
      </Suspense>
    ),
    'admin-mail': (
      <Suspense fallback={<LoadingState label="Loading mail settings" />}>
        <AdministrationSettings page="mail" />
      </Suspense>
    ),
    'admin-legal': (
      <Suspense fallback={<LoadingState label="Loading legal documents" />}>
        <AdministrationSettings page="legal" />
      </Suspense>
    ),
    'admin-reports': (
      <Suspense fallback={<LoadingState label="Loading reports" />}>
        <AdministrationSettings page="reports" />
      </Suspense>
    ),
  };

  // A page of one section, Export and import, and Account name their
  // sections by the page title and their rows.
  const hiddenTitles =
    activePage === undefined
      ? []
      : activePage.sections.length === 1 || activePage.path === 'export-import'
        ? activePage.sections.map((key) => settingsSection(key).id)
        : activePage.path === 'account'
          ? [settingsSection('profile').id]
          : activePage.path === 'appearance'
            ? [settingsSection('appearance').id]
            : [];
  const sectionForm = activePage?.path === 'mail';
  const scope =
    activePage?.group === 'Workspace'
      ? activePage.path === 'members'
        ? `People who can open ${workspaceName}. Their role sets what they can do.`
        : `${workspaceName === '' ? 'This' : workspaceName} ${activePage.scope}`
      : activePage?.scope;
  const subtitle = activeAction === null ? scope : activeAction.description;

  return (
    <Dialog
      open
      onClose={closeSettings}
      title={settingsTitle}
      titleId={titleId}
      hideTitle
      width="settings"
      align="center"
      returnFocus={returnFocus}
    >
      <SettingsSurface>
        <SettingsActionContext.Provider value={actionHost}>
          <div
            ref={focusOwner}
            onBlurCapture={(event) => {
              const saved = lastFocus.current;
              if (
                saved === null ||
                event.target !== saved.element ||
                event.relatedTarget !== null ||
                saved.wide === settingsWide() ||
                settingsFocusShown(saved.element)
              )
                lastFocus.current = null;
            }}
            className="flex flex-1 overflow-hidden flex-col lg:flex-row"
          >
            <div
              data-scroll-frame=""
              className={`${listLevel ? 'flex' : 'hidden'} ui-settings-navigation bg-card overflow-hidden flex-1 flex-col lg:flex lg:w-60 lg:flex-none lg:border-r lg:border-edge-subtle`}
            >
              <ContentHeader
                data-sheet-drag=""
                data-scroll-edge="above"
                padX={4}
                className="ui-settings-root-heading fine:h-8 touch-pan-x touch-pinch-zoom lg:hidden"
              >
                <HeaderTitle
                  ref={listTitle}
                  tabIndex={-1}
                  className="text-title-header text-strong outline-none"
                >
                  {settingsTitle}
                </HeaderTitle>
                <HeaderSlot side="trailing" targetWidth>
                  <DialogClose label="Close Settings" onClose={closeSettings} />
                </HeaderSlot>
              </ContentHeader>
              <Region
                pad={{ fine: 2, coarse: 4 }}
                gap={{ fine: 2, coarse: 4 }}
                className="ui-settings-list flex-1"
                elementRef={settingsList}
              >
                <Card responsive>
                  <Inline
                    as="button"
                    type="button"
                    data-settings-page="account"
                    aria-label={`Profile, ${profileName ? `${profileName}, ` : ''}${account.email ?? ''}`}
                    aria-current={isCurrentPage('account') ? 'page' : undefined}
                    onClick={() => onChoose('account')}
                    gap={3}
                    pad={2}
                    className={`${rowClassName({ layout: false, current: activePage?.path === 'account' })} ui-account-card w-full text-left rounded-md`}
                  >
                    <span className={avatarClassName()} aria-hidden="true">
                      {initial}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-title-header text-strong">
                        {profileName ?? account.email ?? ''}
                      </span>
                      {!profileName || !account.email ? null : (
                        <span className="block truncate text-secondary text-muted">
                          {account.email}
                        </span>
                      )}
                    </span>
                    <span className="lg:hidden">
                      <ChevronRightIcon />
                    </span>
                  </Inline>
                </Card>
                <Stack
                  aria-label="Settings sections"
                  gap={{ fine: 2, coarse: 4 }}
                  as="nav"
                >
                  {settingsPageGroups
                    .filter((group) =>
                      pages.some(
                        (page) =>
                          page.group === group && page.path !== 'account',
                      ),
                    )
                    .map((group) => (
                      <Stack
                        key={group}
                        aria-label={
                          group === 'Workspace' && workspaceName !== ''
                            ? `Workspace ${workspaceName}`
                            : group
                        }
                        gap={{ fine: 0.5, coarse: 2 }}
                        as="section"
                      >
                        <NavigationHeading>
                          {group}
                          {group === 'Workspace' && workspaceName !== '' ? (
                            <Pill shrink>
                              <span
                                className="truncate"
                                data-settings-workspace-name=""
                                data-tooltip={workspaceName}
                              >
                                {workspaceName}
                              </span>
                            </Pill>
                          ) : null}
                        </NavigationHeading>
                        <Card as="ul" responsive className="list-none">
                          {pages
                            .filter(
                              (page) =>
                                page.group === group && page.path !== 'account',
                            )
                            .map((page) => {
                              const current = isCurrentPage(page.path);
                              const desktopCurrent =
                                activePage?.path === page.path;
                              return (
                                <li key={page.path}>
                                  <ListRow
                                    as="button"
                                    density={phoneLayout ? 'setting' : 'tree'}
                                    data-settings-page={page.path}
                                    className={rowClassName({
                                      layout: false,
                                      current: desktopCurrent && !listLevel,
                                      className: `ui-settings-nav-row w-full text-left ${desktopCurrent && listLevel ? 'lg:bg-active' : ''}`,
                                    }).replace('ui-tree-row', '')}
                                    aria-current={current ? 'page' : undefined}
                                    onClick={() => {
                                      onChoose(page.path);
                                    }}
                                  >
                                    <span
                                      className="inline-flex shrink-0 items-center"
                                      aria-hidden="true"
                                    >
                                      {pageIcons[page.path]}
                                    </span>
                                    <span className="min-w-0 flex-1 truncate">
                                      {page.title}
                                    </span>
                                    <span
                                      className="inline-flex shrink-0 items-center text-muted lg:hidden"
                                      aria-hidden="true"
                                    >
                                      <ChevronRightIcon />
                                    </span>
                                  </ListRow>
                                </li>
                              );
                            })}
                        </Card>
                      </Stack>
                    ))}
                </Stack>
              </Region>
            </div>
            <Stack
              as="section"
              pad={0}
              gap={0}
              data-scroll-frame=""
              aria-labelledby={pageTitleId}
              data-dialog-escape={activeAction === null ? undefined : 'local'}
              onKeyDown={(event) => {
                if (activeAction !== null && event.key === 'Escape') {
                  event.preventDefault();
                  event.stopPropagation();
                  activeAction.close();
                }
              }}
              className={`${listLevel ? 'hidden' : 'flex'} ui-settings-column ${activeAction === null ? '' : 'ui-settings-column-form'} overflow-hidden min-w-0 flex-1 flex-col lg:flex`}
            >
              <ContentHeader
                data-sheet-drag=""
                data-scroll-edge="above"
                padX={{ fine: 6, coarse: 1 }}
                padY={{ fine: 6, coarse: 4 }}
                className="touch-pan-x touch-pinch-zoom"
              >
                <HeaderSlot
                  side="leading"
                  targetWidth
                  className={`self-start ${activeAction === null ? 'lg:hidden' : ''}`}
                >
                  <IconButton
                    size="header"
                    className={activeAction === null ? 'lg:hidden' : undefined}
                    glyph={<ChevronLeftIcon />}
                    label={
                      activeAction === null
                        ? 'Back to Settings'
                        : 'Back to section'
                    }
                    onClick={() => {
                      if (activeAction === null) onChoose('');
                      else activeAction.close();
                    }}
                  />
                </HeaderSlot>
                <Stack gap={1} className="min-w-0 flex-1">
                  <Inline gap={2} justify="between" className="min-w-0 w-full">
                    <HeaderTitle>
                      <h2
                        id={pageTitleId}
                        ref={sectionTitle}
                        tabIndex={-1}
                        className="ui-settings-header-title text-title-header text-strong outline-none"
                      >
                        {activeAction?.title ??
                          activePage?.title ??
                          settingsTitle}
                      </h2>
                    </HeaderTitle>
                  </Inline>
                  {subtitle === undefined ? null : (
                    <p className="text-secondary text-muted">{subtitle}</p>
                  )}
                </Stack>
                <Inline gap={8} justify="end" className="shrink-0 self-start">
                  <div
                    ref={setActionHeaderTarget}
                    className="flex shrink-0 items-center empty:hidden"
                  />
                  <HeaderSlot side="trailing" targetWidth>
                    <DialogClose
                      label="Close Settings"
                      onClose={closeSettings}
                    />
                  </HeaderSlot>
                </Inline>
              </ContentHeader>
              <div className="ui-settings-content overflow-hidden flex-1 flex flex-col">
                <DialogHeaderActionsContext.Provider value={actionHeaderTarget}>
                  <div
                    ref={setActionTarget}
                    hidden={activeAction === null}
                    className={
                      activeAction === null
                        ? undefined
                        : 'flex overflow-hidden flex-1 flex-col'
                    }
                  />
                  {sectionForm ? (
                    <FixedDialogLayout phone={phoneLayout}>
                      <Stack
                        fill
                        className={
                          activeAction === null ? 'overflow-hidden' : 'hidden'
                        }
                        hidden={activeAction !== null}
                        inert={activeAction !== null}
                      >
                        {sectionBodies['admin-mail']}
                      </Stack>
                    </FixedDialogLayout>
                  ) : (
                    <Stack fill hidden={activeAction !== null}>
                      <ScrollCueRegion data-settings-scroll="">
                        <Stack
                          gap={{ fine: 6, coarse: 4 }}
                          padX={{ fine: 6, coarse: 4 }}
                          className={`ui-settings-sections ${settingsContentClassName()}`}
                          hidden={activeAction !== null}
                          inert={activeAction !== null}
                        >
                          <SettingsTopicContext.Provider
                            value={{ hiddenTitles, helpSection: null }}
                          >
                            {activePage?.path === 'export-import' ? (
                              <Stack gap={2}>
                                <SectionHeading
                                  label={<>Workspace</>}
                                  divider
                                />
                                <Card responsive>
                                  {activePage.sections.map((key, index) => (
                                    <Stack key={key}>
                                      {index === 0 ? null : (
                                        <Inset padX={{ fine: 0, coarse: 4 }}>
                                          <Divider />
                                        </Inset>
                                      )}
                                      {sectionBodies[key]}
                                    </Stack>
                                  ))}
                                </Card>
                              </Stack>
                            ) : (
                              activePage?.sections.map((key) => (
                                <Stack key={key} gap={2}>
                                  {sectionBodies[key]}
                                </Stack>
                              ))
                            )}
                          </SettingsTopicContext.Provider>
                        </Stack>
                      </ScrollCueRegion>
                      {activePage?.path === 'members' &&
                      (currentWorkspace?.role === 'owner' ||
                        currentWorkspace?.role === 'admin') ? (
                        <div
                          ref={setMembersFooter}
                          className="shrink-0 lg:hidden"
                        />
                      ) : (
                        <div
                          aria-hidden="true"
                          className="h-0 shrink-0 coarse:h-safe"
                        />
                      )}
                    </Stack>
                  )}
                </DialogHeaderActionsContext.Provider>
              </div>
            </Stack>
          </div>
          {removing ? (
            <RemoveOwnAccountDialog
              store={store.store}
              accountId={account.accountId}
              onClose={() => {
                setRemoving(false);
              }}
              onRemoved={() => {
                session.refresh();
              }}
            />
          ) : null}
        </SettingsActionContext.Provider>
      </SettingsSurface>
    </Dialog>
  );
}
